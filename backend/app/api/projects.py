"""Project management, file CRUD, duplication, ZIP/JSON export and import."""

import io
import json
import re
import zipfile
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session, joinedload

from app.database.session import get_db
from app.models.entities import Project, ProjectFile, Simulation, User
from app.schemas.api_schemas import (
    ProjectCreate,
    ProjectFilePayload,
    ProjectFileUpdate,
    ProjectUpdate,
)
from app.services.auth_service import get_current_user
from app.services.storage_service import read_artifact
from app.services.templates_data import TEMPLATES

router = APIRouter(tags=["Projects & Files"])


_SAFE_REL_PATH_RE = re.compile(r"^[a-zA-Z0-9_][a-zA-Z0-9_ ./-]*$")


def _safe_rel_path(path: str) -> str:
    clean = path.replace("\\", "/").strip().lstrip("/")
    if not clean or len(clean) > 255 or ".." in clean.split("/") or not _SAFE_REL_PATH_RE.match(clean):
        raise HTTPException(status_code=400, detail=f"Invalid file path: '{path}'")
    return clean


def _serialize_file(f: ProjectFile) -> dict:
    return {
        "id": f.id,
        "projectId": f.project_id,
        "path": f.path,
        "content": f.content,
        "language": f.language,
        "isEntrypoint": f.is_entrypoint,
        "createdAt": f.created_at.isoformat(),
        "updatedAt": f.updated_at.isoformat(),
    }


def _serialize_project(p: Project, include_files: bool = False) -> dict:
    data = {
        "id": p.id,
        "userId": p.user_id,
        "name": p.name,
        "description": p.description,
        "projectType": p.project_type,
        "topModule": p.top_module,
        "languageStandard": p.language_standard,
        "metadataJson": p.metadata_json,
        "isArchived": p.is_archived,
        "fileCount": len(p.files),
        "createdAt": p.created_at.isoformat(),
        "updatedAt": p.updated_at.isoformat(),
    }
    if include_files:
        data["files"] = [_serialize_file(f) for f in sorted(p.files, key=lambda x: x.path)]
    return data


def _get_owned_project(db: Session, project_id: str, user_id: str) -> Project:
    proj = db.query(Project).filter(Project.id == project_id, Project.user_id == user_id).first()
    if not proj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found or access denied.")
    return proj


@router.get("/api/templates")
def list_templates():
    blank_entry = {
        "id": "blank",
        "name": "Blank Project",
        "description": "Empty project with zero starter code so you can start working from scratch.",
        "topModule": "",
        "files": [],
    }
    return {
        "templates": [
            blank_entry,
            *[
                {
                    "id": k,
                    "name": v["name"],
                    "description": v["description"],
                    "topModule": v["top_module"],
                    "files": [
                        {
                            "path": f["path"],
                            "language": f["language"],
                            "isEntrypoint": f["is_entrypoint"],
                            "content": f["content"],
                        }
                        for f in v["files"]
                    ],
                }
                for k, v in TEMPLATES.items()
            ],
        ]
    }


@router.post("/api/projects", status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Project name cannot be blank.")

    top_module = (payload.top_module or "").strip()
    initial_files: List[dict] = []

    if payload.files:
        seen_paths: set[str] = set()
        for f in payload.files:
            sp = _safe_rel_path(f.path)
            if sp in seen_paths:
                raise HTTPException(status_code=409, detail=f"Duplicate file path '{sp}'.")
            seen_paths.add(sp)
            initial_files.append(
                {
                    "path": sp,
                    "content": f.content,
                    "language": f.language,
                    "is_entrypoint": f.is_entrypoint,
                }
            )
        if not top_module:
            top_module = "tb_top"
    elif payload.template:
        if payload.template == "blank":
            initial_files = [
                {
                    "path": "main.v",
                    "content": "",
                    "language": "verilog",
                    "is_entrypoint": True,
                }
            ]
        else:
            if payload.template not in TEMPLATES:
                raise HTTPException(status_code=400, detail=f"Unknown project template: '{payload.template}'.")
            tpl = TEMPLATES[payload.template]
            top_module = top_module or tpl["top_module"]
            initial_files = tpl["files"]
    elif payload.project_type == "circuit":
        top_module = top_module or "visual_circuit"
        default_circuit = {
            "nodes": [
                {"id": "in_a", "type": "circuitNode", "position": {"x": 80, "y": 80}, "data": {"label": "A", "componentType": "INPUT_SWITCH", "value": "1"}},
                {"id": "in_b", "type": "circuitNode", "position": {"x": 80, "y": 200}, "data": {"label": "B", "componentType": "INPUT_SWITCH", "value": "1"}},
                {"id": "gate_and", "type": "circuitNode", "position": {"x": 300, "y": 130}, "data": {"label": "AND1", "componentType": "AND"}},
                {"id": "led_y", "type": "circuitNode", "position": {"x": 520, "y": 140}, "data": {"label": "Y", "componentType": "LED"}},
            ],
            "edges": [
                {"id": "e1", "source": "in_a", "sourceHandle": "out", "target": "gate_and", "targetHandle": "a"},
                {"id": "e2", "source": "in_b", "sourceHandle": "out", "target": "gate_and", "targetHandle": "b"},
                {"id": "e3", "source": "gate_and", "sourceHandle": "out", "target": "led_y", "targetHandle": "in"},
            ],
        }
        initial_files = [
            {
                "path": "circuit.vtcircuit.json",
                "content": json.dumps(default_circuit, indent=2),
                "language": "json",
                "is_entrypoint": True,
            }
        ]
    else:
        initial_files = [
            {
                "path": "main.v",
                "content": "",
                "language": "verilog",
                "is_entrypoint": True,
            }
        ]

    proj = Project(
        user_id=current_user.id,
        name=clean_name,
        description=payload.description,
        project_type=payload.project_type,
        top_module=top_module,
        language_standard=payload.language_standard,
    )
    db.add(proj)
    db.flush()

    for f in initial_files:
        db.add(
            ProjectFile(
                project_id=proj.id,
                path=_safe_rel_path(f["path"]),
                content=f["content"],
                language=f.get("language", "verilog"),
                is_entrypoint=bool(f.get("is_entrypoint", False)),
            )
        )

    db.commit()
    db.refresh(proj)
    return _serialize_project(proj, include_files=True)


@router.get("/api/projects")
def list_projects(
    include_archived: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Project).options(joinedload(Project.files)).filter(Project.user_id == current_user.id)
    if not include_archived:
        q = q.filter(Project.is_archived == False)  # noqa: E712
    projects = q.order_by(Project.updated_at.desc()).all()
    return {"projects": [_serialize_project(p, include_files=False) for p in projects]}


@router.get("/api/projects/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    proj = _get_owned_project(db, project_id, current_user.id)
    return _serialize_project(proj, include_files=True)


@router.put("/api/projects/{project_id}")
def update_project(
    project_id: str,
    payload: ProjectUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    proj = _get_owned_project(db, project_id, current_user.id)
    if payload.name is not None:
        cleaned = payload.name.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Project name cannot be blank.")
        proj.name = cleaned
    if payload.description is not None:
        proj.description = payload.description
    if payload.top_module is not None:
        proj.top_module = payload.top_module
    if payload.language_standard is not None:
        proj.language_standard = payload.language_standard
    if payload.metadata_json is not None:
        proj.metadata_json = payload.metadata_json
    if payload.is_archived is not None:
        proj.is_archived = payload.is_archived
    db.commit()
    db.refresh(proj)
    return _serialize_project(proj, include_files=True)


@router.delete("/api/projects/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    proj = _get_owned_project(db, project_id, current_user.id)
    db.delete(proj)
    db.commit()
    return {"ok": True, "deletedId": project_id}


@router.post("/api/projects/{project_id}/duplicate", status_code=status.HTTP_201_CREATED)
def duplicate_project(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    src = _get_owned_project(db, project_id, current_user.id)
    copy = Project(
        user_id=current_user.id,
        name=f"{src.name} (Copy)",
        description=src.description,
        project_type=src.project_type,
        top_module=src.top_module,
        language_standard=src.language_standard,
        metadata_json=src.metadata_json,
    )
    db.add(copy)
    db.flush()
    for f in src.files:
        db.add(
            ProjectFile(
                project_id=copy.id,
                path=f.path,
                content=f.content,
                language=f.language,
                is_entrypoint=f.is_entrypoint,
            )
        )
    db.commit()
    db.refresh(copy)
    return _serialize_project(copy, include_files=True)


@router.get("/api/projects/{project_id}/export")
def export_project_zip(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    proj = _get_owned_project(db, project_id, current_user.id)
    buf = io.BytesIO()
    try:
        parsed_metadata = json.loads(proj.metadata_json) if proj.metadata_json else {}
    except Exception:
        parsed_metadata = {}

    sorted_files = sorted(proj.files, key=lambda x: x.path)
    manifest = {
        "format": "vidora-project-v1",
        "app": "VIDORA",
        "id": proj.id,
        "name": proj.name,
        "description": proj.description,
        "projectType": proj.project_type,
        "topModule": proj.top_module,
        "languageStandard": proj.language_standard,
        "metadata": parsed_metadata,
        "createdAt": proj.created_at.isoformat(),
        "updatedAt": proj.updated_at.isoformat(),
        "files": [
            {"path": f.path, "language": f.language, "isEntrypoint": f.is_entrypoint}
            for f in sorted_files
        ],
    }

    settings_config = {
        "app": "VIDORA",
        "projectName": proj.name,
        "projectType": proj.project_type,
        "topModule": proj.top_module,
        "languageStandard": proj.language_standard,
        "metadata": parsed_metadata,
    }

    latest_sim = (
        db.query(Simulation)
        .options(joinedload(Simulation.result))
        .filter(Simulation.project_id == proj.id)
        .order_by(Simulation.created_at.desc())
        .first()
    )

    reserved_paths = {
        "vidora.project.json",
        "verilogtutor.project.json",
        "config/project.settings.json",
    }

    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        added_dirs: set[str] = set()

        def ensure_parent_dirs(rel_path: str) -> None:
            parts = rel_path.split("/")[:-1]
            acc = ""
            for part in parts:
                acc = f"{acc}/{part}" if acc else part
                dir_entry = f"{acc}/"
                if dir_entry not in added_dirs:
                    added_dirs.add(dir_entry)
                    zf.writestr(dir_entry, "")

        zf.writestr("vidora.project.json", json.dumps(manifest, indent=2))
        ensure_parent_dirs("config/project.settings.json")
        zf.writestr("config/project.settings.json", json.dumps(settings_config, indent=2))

        for f in sorted_files:
            if f.path in reserved_paths or f.path.startswith("resources/"):
                continue
            ensure_parent_dirs(f.path)
            zf.writestr(f.path, f.content)

        if latest_sim and latest_sim.result:
            r = latest_sim.result
            sim_report = {
                "simulationId": latest_sim.id,
                "status": latest_sim.status,
                "engine": latest_sim.engine,
                "topModule": latest_sim.top_module,
                "standard": latest_sim.standard,
                "success": r.success,
                "exitCode": r.exit_code,
                "durationMs": r.duration_ms,
                "compileStdout": r.compile_stdout,
                "compileStderr": r.compile_stderr,
                "simStdout": r.sim_stdout,
                "simStderr": r.sim_stderr,
                "waveformSummary": json.loads(r.waveform_summary_json) if r.waveform_summary_json else {},
                "createdAt": latest_sim.created_at.isoformat(),
            }
            ensure_parent_dirs("resources/latest_simulation.json")
            zf.writestr("resources/latest_simulation.json", json.dumps(sim_report, indent=2))
            if r.vcd_storage_key:
                vcd_bytes = read_artifact(r.vcd_storage_key)
                if vcd_bytes:
                    zf.writestr("resources/dump.vcd", vcd_bytes)

    safe_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in proj.name) or "project"
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}.zip"',
            "Access-Control-Expose-Headers": "Content-Disposition",
        },
    )


@router.post("/api/projects/import", status_code=status.HTTP_201_CREATED)
async def import_project_archive(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Archive exceeds 5 MB limit.")

    files_to_create: List[dict] = []
    name = (file.filename or "Imported Project").rsplit(".", 1)[0]
    description = "Imported project archive"
    project_type = "rtl"
    top_module = "tb_top"
    language_standard = "2005"
    has_manifest = False

    if (file.filename or "").lower().endswith(".json"):
        try:
            doc = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON archive: {exc}") from exc
        if not isinstance(doc, dict):
            raise HTTPException(status_code=400, detail="Imported JSON must be a project object.")
        if "nodes" in doc and "edges" in doc:
            project_type = "circuit"
            files_to_create.append(
                {
                    "path": "circuit.vtcircuit.json",
                    "content": json.dumps(doc, indent=2),
                    "language": "json",
                    "is_entrypoint": True,
                }
            )
        else:
            name = str(doc.get("name") or name).strip()[:140] or "Imported Project"
            description = str(doc.get("description") or description)[:4000]
            project_type = str(doc.get("projectType") or "rtl")
            top_module = str(doc.get("topModule") or "tb_top")[:120]
            language_standard = str(doc.get("languageStandard") or "2005")
            raw_files = doc.get("files", [])
            if not isinstance(raw_files, list):
                raise HTTPException(status_code=400, detail="Manifest 'files' must be a list.")
            seen_imp_paths: set[str] = set()
            for f in raw_files[:64]:
                if not isinstance(f, dict) or not isinstance(f.get("path"), str):
                    raise HTTPException(status_code=400, detail="Each imported file entry requires a string 'path'.")
                sp = _safe_rel_path(f["path"])
                if sp in seen_imp_paths:
                    raise HTTPException(status_code=400, detail=f"Duplicate file path '{sp}' in import.")
                seen_imp_paths.add(sp)
                files_to_create.append(
                    {
                        "path": sp,
                        "content": str(f.get("content", ""))[:500000],
                        "language": str(f.get("language", "verilog"))[:32],
                        "is_entrypoint": bool(f.get("isEntrypoint", False)),
                    }
                )
    else:
        try:
            with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
                infos = zf.infolist()
                if len(infos) > 64:
                    raise HTTPException(status_code=400, detail="ZIP archive contains too many entries (max 64).")
                total_uncompressed = sum(info.file_size for info in infos)
                if total_uncompressed > 20 * 1024 * 1024:
                    raise HTTPException(status_code=400, detail="Uncompressed archive size exceeds 20 MB safety limit.")

                names = [info.filename for info in infos]
                meta_map = {}
                has_manifest = False
                manifest_name = next((m for m in ("vidora.project.json", "verilogtutor.project.json") if m in names), None)
                if manifest_name:
                    has_manifest = True
                    manifest = json.loads(zf.read(manifest_name).decode("utf-8"))
                    if not isinstance(manifest, dict):
                        raise HTTPException(status_code=400, detail="Invalid project manifest format.")
                    name = str(manifest.get("name") or name).strip()[:140] or "Imported Project"
                    description = str(manifest.get("description") or description)[:4000]
                    project_type = str(manifest.get("projectType") or "rtl")
                    top_module = str(manifest.get("topModule") or "")[:120]
                    language_standard = str(manifest.get("languageStandard") or "2005")
                    for mf in manifest.get("files", []):
                        if isinstance(mf, dict) and isinstance(mf.get("path"), str):
                            meta_map[_safe_rel_path(mf["path"])] = mf

                seen_imp_paths = set()
                for info in infos:
                    member = info.filename
                    if (
                        member.endswith("/")
                        or member in ("vidora.project.json", "verilogtutor.project.json", "config/project.settings.json")
                        or member.startswith("resources/")
                    ):
                        continue
                    safe_p = _safe_rel_path(member)
                    if safe_p in seen_imp_paths:
                        raise HTTPException(status_code=400, detail=f"Duplicate file path '{safe_p}' in ZIP archive.")
                    seen_imp_paths.add(safe_p)
                    content = zf.read(info).decode("utf-8", errors="replace")
                    m = meta_map.get(safe_p, {})
                    lang = str(
                        m.get("language") or ("json" if safe_p.endswith(".json") else ("systemverilog" if safe_p.endswith(".sv") else "verilog"))
                    )[:32]
                    files_to_create.append(
                        {
                            "path": safe_p,
                            "content": content,
                            "language": lang,
                            "is_entrypoint": bool(m.get("isEntrypoint", False)),
                        }
                    )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid ZIP archive: {exc}") from exc

    if project_type not in ("rtl", "circuit", "learning"):
        project_type = "rtl"
    if language_standard not in ("2001", "2005", "2012"):
        language_standard = "2005"

    if not files_to_create and not has_manifest:
        raise HTTPException(status_code=400, detail="Imported archive contains no valid files.")

    proj = Project(
        user_id=current_user.id,
        name=name,
        description=description,
        project_type=project_type,
        top_module=top_module,
        language_standard=language_standard,
    )
    db.add(proj)
    db.flush()
    for f in files_to_create:
        db.add(ProjectFile(project_id=proj.id, **f))
    db.commit()
    db.refresh(proj)
    return _serialize_project(proj, include_files=True)


@router.get("/api/projects/{project_id}/files")
def list_project_files(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    proj = _get_owned_project(db, project_id, current_user.id)
    return {"files": [_serialize_file(f) for f in sorted(proj.files, key=lambda x: x.path)]}


@router.post("/api/projects/{project_id}/files", status_code=status.HTTP_201_CREATED)
def create_project_file(
    project_id: str,
    payload: ProjectFilePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    proj = _get_owned_project(db, project_id, current_user.id)
    clean_path = _safe_rel_path(payload.path)
    exists = db.query(ProjectFile).filter(ProjectFile.project_id == proj.id, ProjectFile.path == clean_path).first()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"File '{clean_path}' already exists.")

    pf = ProjectFile(
        project_id=proj.id,
        path=clean_path,
        content=payload.content,
        language=payload.language,
        is_entrypoint=payload.is_entrypoint,
    )
    db.add(pf)
    db.commit()
    db.refresh(pf)
    return _serialize_file(pf)


@router.put("/api/projects/{project_id}/files/{file_id}")
def update_project_file(
    project_id: str,
    file_id: str,
    payload: ProjectFileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    proj = _get_owned_project(db, project_id, current_user.id)
    pf = db.query(ProjectFile).filter(ProjectFile.id == file_id, ProjectFile.project_id == proj.id).first()
    if not pf:
        raise HTTPException(status_code=404, detail="File not found.")
    if payload.path is not None:
        clean_path = _safe_rel_path(payload.path)
        dup = (
            db.query(ProjectFile)
            .filter(ProjectFile.project_id == proj.id, ProjectFile.path == clean_path, ProjectFile.id != file_id)
            .first()
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"File '{clean_path}' already exists.")
        pf.path = clean_path
    if payload.content is not None:
        pf.content = payload.content
    if payload.language is not None:
        pf.language = payload.language
    if payload.is_entrypoint is not None:
        pf.is_entrypoint = payload.is_entrypoint
    db.commit()
    db.refresh(pf)
    return _serialize_file(pf)


@router.delete("/api/projects/{project_id}/files/{file_id}")
def delete_project_file(
    project_id: str,
    file_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    proj = _get_owned_project(db, project_id, current_user.id)
    pf = db.query(ProjectFile).filter(ProjectFile.id == file_id, ProjectFile.project_id == proj.id).first()
    if not pf:
        raise HTTPException(status_code=404, detail="File not found.")
    db.delete(pf)
    db.commit()
    return {"ok": True, "deletedFileId": file_id}
