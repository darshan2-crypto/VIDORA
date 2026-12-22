"""HDL Compilation, Simulation, Waveform Retrieval, Cancellation, and Debug Assistant API."""

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session, joinedload

from app.database.session import get_db
from app.models.entities import Project, Simulation, SimulationResult, User
from app.sandbox.runner import (
    cancel_active_simulation,
    clear_simulation_cancelled,
    detect_simulator_capabilities,
    run_hdl_simulation,
    update_runtime_simulator_config,
)
from app.schemas.api_schemas import (
    AiConnectionTestRequest,
    AiTrainingEntryCreate,
    DebugAnalyzeRequest,
    DebugAssistRequest,
    SimulationRequest,
    SimulatorConfigUpdate,
)
from app.services.ai_training_store import (
    add_user_ai_training,
    delete_user_ai_training,
    load_user_ai_training,
)
from app.services.access_control import check_connection_gate
from app.services.auth_service import authenticate_ws_token, get_current_user
from app.services.debug_assistant import (
    analyze_compile_and_rtl,
    generate_scoped_ai_assist,
    get_ai_provider_status,
    test_ai_connection,
)
from app.services.storage_service import read_artifact, save_artifact
from app.services.vcd_parser import parse_vcd

router = APIRouter(tags=["HDL Simulation & Debugging"])


def _execute_and_persist(
    payload: SimulationRequest,
    compile_only: bool,
    db: Session,
    current_user: User,
) -> dict:
    files = [{"path": f.path, "content": f.content} for f in payload.files]

    project_id = payload.project_id
    if project_id:
        proj = db.query(Project).filter(Project.id == project_id, Project.user_id == current_user.id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found or access denied.")

    sim_id_kwargs = {}
    if payload.client_sim_id and re.match(r"^[0-9a-fA-F-]{16,64}$", payload.client_sim_id):
        if not db.query(Simulation.id).filter(Simulation.id == payload.client_sim_id).first():
            sim_id_kwargs["id"] = payload.client_sim_id

    snapshot_items = [{"path": f["path"], "content": f["content"][:4000]} for f in files[:24]]
    sim = Simulation(
        **sim_id_kwargs,
        user_id=current_user.id,
        project_id=project_id,
        engine="iverilog",
        status="compiling" if compile_only else "running",
        top_module=payload.top_module,
        standard=payload.standard,
        source_snapshot_json=json.dumps(snapshot_items)[:65536],
    )
    db.add(sim)
    db.commit()
    db.refresh(sim)

    try:
        out = run_hdl_simulation(
            files=files,
            top_module=payload.top_module,
            standard=payload.standard,
            compile_only=compile_only,
            simulation_id=sim.id,
        )
    except ValueError as exc:
        clear_simulation_cancelled(sim.id)
        sim.status = "compile_error"
        sim.finished_at = datetime.now(timezone.utc)
        res = SimulationResult(
            simulation_id=sim.id,
            success=False,
            exit_code=-1,
            compile_stderr=str(exc),
            diagnostics_json=json.dumps([]),
        )
        db.add(res)
        db.commit()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        clear_simulation_cancelled(sim.id)

    diagnostics = analyze_compile_and_rtl(files, out.compile_stderr, out.sim_stderr)

    vcd_key = ""
    waveform_data = None
    waveform_summary = {}
    if out.vcd_content:
        waveform_data = parse_vcd(out.vcd_content)
        if waveform_data.get("signals"):
            vcd_key = save_artifact(f"simulations/{sim.id}/dump.vcd", out.vcd_content)
        waveform_summary = {
            "timescale": waveform_data["timescale"],
            "endTime": waveform_data["endTime"],
            "signalCount": len(waveform_data["signals"]),
        }

    sim.status = out.status
    sim.finished_at = datetime.now(timezone.utc)
    res = SimulationResult(
        simulation_id=sim.id,
        success=out.success,
        exit_code=out.exit_code,
        compile_stdout=out.compile_stdout,
        compile_stderr=out.compile_stderr,
        sim_stdout=out.sim_stdout,
        sim_stderr=out.sim_stderr,
        diagnostics_json=json.dumps(diagnostics),
        vcd_storage_key=vcd_key,
        waveform_summary_json=json.dumps(waveform_summary),
        duration_ms=out.duration_ms,
    )
    db.add(res)
    db.commit()
    db.refresh(sim)

    return _serialize_simulation(sim, waveform_data=waveform_data)


def _serialize_simulation(sim: Simulation, waveform_data: dict | None = None) -> dict:
    r = sim.result
    wf_summary = json.loads(r.waveform_summary_json) if r and r.waveform_summary_json else {}
    sig_count = wf_summary.get("signalCount")
    has_wf = bool(r and r.vcd_storage_key and (sig_count is None or sig_count > 0))
    return {
        "id": sim.id,
        "projectId": sim.project_id,
        "engine": sim.engine,
        "status": sim.status,
        "topModule": sim.top_module,
        "standard": sim.standard,
        "createdAt": sim.created_at.isoformat(),
        "finishedAt": sim.finished_at.isoformat() if sim.finished_at else None,
        "result": {
            "success": r.success if r else False,
            "exitCode": r.exit_code if r else -1,
            "compileStdout": r.compile_stdout if r else "",
            "compileStderr": r.compile_stderr if r else "",
            "simStdout": r.sim_stdout if r else "",
            "simStderr": r.sim_stderr if r else "",
            "diagnostics": json.loads(r.diagnostics_json) if r and r.diagnostics_json else [],
            "hasWaveform": has_wf,
            "waveformSummary": wf_summary,
            "durationMs": r.duration_ms if r else 0,
        },
        "waveform": waveform_data,
    }


@router.get("/api/simulator/status")
def get_simulator_status(current_user: User = Depends(get_current_user)):
    return detect_simulator_capabilities(include_all=True)


@router.put("/api/simulator/config")
def update_simulator_config(
    payload: SimulatorConfigUpdate,
    current_user: User = Depends(get_current_user),
):
    try:
        return update_runtime_simulator_config(
            simulator_mode=payload.simulator_mode,
            wsl_distro=payload.wsl_distro,
            iverilog_path=payload.iverilog_path,
            vvp_path=payload.vvp_path,
            docker_sim_image=payload.docker_sim_image,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/api/simulations/compile")
def compile_hdl(
    payload: SimulationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _execute_and_persist(payload, compile_only=True, db=db, current_user=current_user)


@router.post("/api/simulations/run")
def run_hdl(
    payload: SimulationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _execute_and_persist(payload, compile_only=False, db=db, current_user=current_user)


@router.get("/api/simulations")
def list_simulations(
    project_id: Optional[str] = None,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Simulation).options(joinedload(Simulation.result)).filter(Simulation.user_id == current_user.id)
    if project_id:
        q = q.filter(Simulation.project_id == project_id)
    sims = q.order_by(Simulation.created_at.desc()).offset(offset).limit(limit).all()
    return {"simulations": [_serialize_simulation(s) for s in sims]}


@router.get("/api/simulations/{sim_id}")
def get_simulation(sim_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    sim = db.query(Simulation).filter(Simulation.id == sim_id, Simulation.user_id == current_user.id).first()
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found.")
    waveform_data = None
    if sim.result and sim.result.vcd_storage_key:
        raw_vcd = read_artifact(sim.result.vcd_storage_key)
        if raw_vcd:
            waveform_data = parse_vcd(raw_vcd)
    return _serialize_simulation(sim, waveform_data=waveform_data)


@router.get("/api/simulations/{sim_id}/waveform")
def get_simulation_waveform(
    sim_id: str,
    raw: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sim = db.query(Simulation).filter(Simulation.id == sim_id, Simulation.user_id == current_user.id).first()
    if not sim or not sim.result or not sim.result.vcd_storage_key:
        raise HTTPException(status_code=404, detail="Waveform VCD not available for this simulation.")
    raw_vcd = read_artifact(sim.result.vcd_storage_key)
    if raw_vcd is None:
        raise HTTPException(status_code=404, detail="Waveform artifact missing from storage.")
    if raw:
        return Response(
            content=raw_vcd,
            media_type="text/plain",
            headers={"Content-Disposition": f'attachment; filename="sim_{sim_id[:8]}.vcd"'},
        )
    return {"simulationId": sim.id, "waveform": parse_vcd(raw_vcd)}


@router.post("/api/simulations/{sim_id}/cancel")
def cancel_simulation(sim_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    sim = db.query(Simulation).filter(Simulation.id == sim_id, Simulation.user_id == current_user.id).first()
    killed = cancel_active_simulation(sim_id)
    if sim and (killed or sim.status in ("queued", "compiling", "running")):
        sim.status = "cancelled"
        sim.finished_at = datetime.now(timezone.utc)
        db.commit()
    elif not sim and not killed:
        raise HTTPException(status_code=404, detail="Simulation not found.")
    return {"ok": True, "simulationId": sim_id, "cancelled": bool(killed), "status": sim.status if sim else "cancelled"}


@router.post("/api/debug/analyze")
def analyze_debug(payload: DebugAnalyzeRequest, current_user: User = Depends(get_current_user)):
    files = [{"path": f.path, "content": f.content} for f in payload.files]
    diagnostics = analyze_compile_and_rtl(files, payload.compile_stderr, payload.sim_stderr)
    return {"diagnostics": diagnostics}


@router.get("/api/ai/status")
def get_ai_status(current_user: User = Depends(get_current_user)):
    return get_ai_provider_status()


@router.get("/api/ai/training")
def list_ai_training(current_user: User = Depends(get_current_user)):
    return {"items": load_user_ai_training(current_user)}


@router.post("/api/ai/training")
def create_ai_training(
    payload: AiTrainingEntryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry, items = add_user_ai_training(
        db=db,
        user=current_user,
        topic=payload.topic,
        answer=payload.answer,
        code_snippet=payload.code_snippet,
    )
    return {"item": entry, "items": items}


@router.delete("/api/ai/training/{item_id}")
def remove_ai_training(
    item_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    items = delete_user_ai_training(db=db, user=current_user, item_id=item_id)
    return {"items": items}


@router.post("/api/ai/test")
def test_ai_provider(payload: AiConnectionTestRequest, current_user: User = Depends(get_current_user)):
    try:
        return test_ai_connection(
            provider=payload.provider,
            model=payload.model or "",
            base_url=payload.base_url or "",
            api_key=payload.api_key or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"AI connection check failed: {exc}") from exc


@router.post("/api/debug/assist")
def assist_debug(payload: DebugAssistRequest, current_user: User = Depends(get_current_user)):
    context_files = [{"path": f.path, "content": f.content} for f in payload.context_files]
    history = [{"role": m.role, "content": m.content} for m in payload.history]
    try:
        return generate_scoped_ai_assist(
            target_file_path=payload.target_file_path,
            target_file_content=payload.target_file_content,
            context_files=context_files,
            compile_stderr=payload.compile_stderr,
            sim_stderr=payload.sim_stderr,
            sim_stdout=payload.sim_stdout,
            user_question=payload.user_question,
            assist_mode=payload.assist_mode,
            waveform_summary=payload.waveform_summary,
            challenge_context=payload.challenge_context,
            history=history,
            provider_override=payload.provider,
            model_override=payload.model,
            base_url_override=payload.base_url,
            api_key_override=payload.api_key,
            custom_knowledge=load_user_ai_training(current_user),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.websocket("/ws/simulations/{sim_id}")
async def simulation_status_ws(
    websocket: WebSocket,
    sim_id: str,
    token: Optional[str] = None,
    db: Session = Depends(get_db),
):
    allowed, _code_num, _access_code, _msg = check_connection_gate(websocket)
    if not allowed:
        await websocket.close(code=1008)
        return
    auth_token = token
    if not auth_token:
        auth_hdr = websocket.headers.get("authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            auth_token = auth_hdr.split(" ", 1)[1].strip()
    user = authenticate_ws_token(auth_token, db)
    if not user:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    try:
        for _ in range(120):
            sim = db.query(Simulation).options(joinedload(Simulation.result)).filter(
                Simulation.id == sim_id,
                Simulation.user_id == user.id,
            ).first()
            if not sim:
                await websocket.send_json({"error": "Simulation not found"})
                break
            payload = {"simulationId": sim.id, "status": sim.status}
            if sim.result:
                payload["durationMs"] = sim.result.duration_ms
                payload["success"] = sim.result.success
            await websocket.send_json(payload)
            if sim.status in ("completed", "compile_error", "runtime_error", "timeout", "cancelled", "tool_unavailable"):
                break
            await asyncio.sleep(0.5)
            db.expire_all()
    except WebSocketDisconnect:
        pass
    finally:
        try:
            await websocket.close()
        except Exception:
            pass
