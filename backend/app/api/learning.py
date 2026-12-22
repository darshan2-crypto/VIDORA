"""Learning Hub and Practice Challenges API with server-side private testbench evaluation."""

import json
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.session import get_db
from app.models.entities import (
    Challenge,
    ChallengeSubmission,
    LearningProgress,
    Lesson,
    User,
    UserSettings,
)
from app.sandbox.runner import _strip_verilog_comments, run_hdl_simulation
from app.schemas.api_schemas import (
    ChallengeNoteUpdate,
    ChallengeRunRequest,
    ChallengeSubmitRequest,
    LessonAssistRequest,
    LessonProgressUpdate,
    NotesPdfExportRequest,
)
from app.services.ai_training_store import load_user_ai_training
from app.services.auth_service import get_current_user, get_optional_user
from app.services.curriculum_extras import CHALLENGE_EXTRAS
from app.services.debug_assistant import (
    _extract_module_signature,
    analyze_compile_and_rtl,
    answer_lesson_doubt,
    compute_rtl_metrics,
)
from app.services.pdf_utils import (
    MAX_NOTE_PDF_BYTES,
    extract_pdf_metadata_and_text,
    generate_notes_pdf,
)
from app.services.storage_service import (
    delete_artifact,
    read_artifact,
    read_binary_artifact,
    save_artifact,
    save_binary_artifact,
)
from app.services.vcd_parser import parse_vcd

router = APIRouter(tags=["Learning Hub & Challenges"])

VT_CASE_RE = re.compile(r"^VT_CASE\|([^|]+)\|([^|]+)\|(PASS|FAIL)\s*$")
VT_SAMPLE_RE = re.compile(r"^VT_SAMPLE\|(\d+)\|([^|]*)\|([^|]*)\|(PASS|FAIL|INFO)\s*$")


def _load_leetcode_meta(user: Optional[User]) -> dict:
    if not user or not user.settings or not user.settings.panel_layout_json:
        return {"bookmarks": [], "notes": {}}
    try:
        raw = json.loads(user.settings.panel_layout_json)
        if isinstance(raw, dict):
            meta = raw.get("leetcodeMeta")
            if isinstance(meta, dict):
                return {
                    "bookmarks": [str(x) for x in meta.get("bookmarks", []) if isinstance(x, str)],
                    "notes": {str(k): str(v) for k, v in (meta.get("notes") or {}).items() if isinstance(k, str)},
                }
    except Exception:
        pass
    return {"bookmarks": [], "notes": {}}


def _save_leetcode_meta(db: Session, user: User, meta: dict) -> None:
    if not user.settings:
        st = UserSettings(user_id=user.id)
        db.add(st)
        db.flush()
        user.settings = st
    try:
        full = json.loads(user.settings.panel_layout_json or "{}")
        if not isinstance(full, dict):
            full = {}
    except Exception:
        full = {}
    full["leetcodeMeta"] = {
        "bookmarks": list(dict.fromkeys(meta.get("bookmarks", []))),
        "notes": meta.get("notes", {}),
    }
    user.settings.panel_layout_json = json.dumps(full)
    db.commit()


def _compute_streak_days(db: Session, user_id: str) -> int:
    rows = (
        db.query(ChallengeSubmission.created_at)
        .filter(ChallengeSubmission.user_id == user_id)
        .order_by(ChallengeSubmission.created_at.desc())
        .limit(120)
        .all()
    )
    active_days = {r[0].date() for r in rows if r[0] is not None}
    if not active_days:
        return 0
    today = datetime.now(timezone.utc).date()
    cur = today if today in active_days else (today - timedelta(days=1) if (today - timedelta(days=1)) in active_days else None)
    if cur is None:
        return 0
    streak = 0
    while cur in active_days:
        streak += 1
        cur -= timedelta(days=1)
    return streak


def _build_structured_sample_tb(dut_template: str, cases: list[dict]) -> Optional[tuple[str, str]]:
    """Build a runnable Verilog sample testbench from user-edited combinational vector cases."""
    sig = _extract_module_signature(dut_template)
    if not sig or not sig.get("ports"):
        return None
    in_ports = [p for p in sig["ports"] if p["dir"] == "input"]
    out_ports = [p for p in sig["ports"] if p["dir"] != "input"]
    if not in_ports or not out_ports or any(p["name"].lower() in ("clk", "clock") for p in in_ports):
        return None

    decls = []
    conns = []
    for p in sig["ports"]:
        w = f"{p['width']} " if p["width"] else ""
        if p["dir"] == "input":
            decls.append(f"  reg {w}{p['name']} = 0;")
        else:
            decls.append(f"  wire {w}{p['name']};")
        conns.append(f".{p['name']}({p['name']})")

    tb_lines = [
        "`timescale 1ns/1ps",
        "module tb_custom_sample;",
        *decls,
        f"  {sig['name']} dut ({', '.join(conns)});",
        "  initial begin",
        '    $dumpfile("dump.vcd");',
        "    $dumpvars(0, tb_custom_sample);",
    ]
    out_fmt = ", ".join(f"{p['name']}=%0b" for p in out_ports)
    out_args = ", ".join(p["name"] for p in out_ports)
    valid_names = {p["name"] for p in sig["ports"]}

    for idx, c in enumerate(cases[:8], start=1):
        ins = c.get("inputs") if isinstance(c.get("inputs"), dict) else {}
        exps = c.get("expected") if isinstance(c.get("expected"), dict) else {}
        assigns = []
        summary_in = []
        for p in in_ports:
            raw_val = str(ins.get(p["name"], "0")).strip()
            if not re.match(r"^(?:\d+'[bdhoBDHO][0-9a-fA-FxXzZ_]+|\d+)$", raw_val):
                raw_val = "0"
            assigns.append(f"{p['name']} = {raw_val};")
            summary_in.append(f"{p['name']}={raw_val}")
        cond_parts = []
        for k, v in exps.items():
            if k in valid_names and re.match(r"^(?:\d+'[bdhoBDHO][0-9a-fA-FxXzZ_]+|\d+)$", str(v).strip()):
                cond_parts.append(f"({k} === {str(v).strip()})")
        cond = " && ".join(cond_parts)
        tb_lines.append("    " + " ".join(assigns) + " #5;")
        in_str = ", ".join(summary_in).replace('"', "'")
        if cond:
            tb_lines.append(
                f'    if ({cond}) $display("VT_SAMPLE|{idx}|{in_str}|{out_fmt}|PASS", {out_args}); '
                f'else $display("VT_SAMPLE|{idx}|{in_str}|{out_fmt}|FAIL", {out_args});'
            )
        else:
            tb_lines.append(f'    $display("VT_SAMPLE|{idx}|{in_str}|{out_fmt}|INFO", {out_args});')

    tb_lines.extend(["    #5 $finish;", "  end", "endmodule", ""])
    return "\n".join(tb_lines), "tb_custom_sample"


@router.get("/api/lessons")
def list_lessons(db: Session = Depends(get_db), current_user: Optional[User] = Depends(get_optional_user)):
    lessons = db.query(Lesson).order_by(Lesson.order_index.asc()).all()
    progress_map = {}
    if current_user:
        rows = db.query(LearningProgress).filter(LearningProgress.user_id == current_user.id).all()
        progress_map = {r.lesson_id: r for r in rows}

    return {
        "lessons": [
            {
                "id": l.id,
                "slug": l.slug,
                "title": l.title,
                "orderIndex": l.order_index,
                "category": l.category,
                "difficulty": l.difficulty,
                "estimatedMinutes": l.estimated_minutes,
                "summary": l.summary,
                "progress": {
                    "status": progress_map[l.id].status if l.id in progress_map else "not_started",
                    "quizScore": progress_map[l.id].quiz_score if l.id in progress_map else None,
                },
            }
            for l in lessons
        ]
    }


@router.get("/api/lessons/{lesson_id}")
def get_lesson(lesson_id: str, db: Session = Depends(get_db), current_user: Optional[User] = Depends(get_optional_user)):
    lesson = db.query(Lesson).filter((Lesson.id == lesson_id) | (Lesson.slug == lesson_id)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Lesson not found.")
    prog = None
    if current_user:
        prog = (
            db.query(LearningProgress)
            .filter(LearningProgress.user_id == current_user.id, LearningProgress.lesson_id == lesson.id)
            .first()
        )
    return {
        "id": lesson.id,
        "slug": lesson.slug,
        "title": lesson.title,
        "orderIndex": lesson.order_index,
        "category": lesson.category,
        "difficulty": lesson.difficulty,
        "estimatedMinutes": lesson.estimated_minutes,
        "summary": lesson.summary,
        "content": json.loads(lesson.content_json),
        "progress": {
            "status": prog.status if prog else "not_started",
            "quizScore": prog.quiz_score if prog else None,
            "notes": prog.notes if prog else "",
        },
    }


@router.post("/api/lessons/{lesson_id}/progress")
def update_lesson_progress(
    lesson_id: str,
    payload: LessonProgressUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lesson = db.query(Lesson).filter((Lesson.id == lesson_id) | (Lesson.slug == lesson_id)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Lesson not found.")
    prog = (
        db.query(LearningProgress)
        .filter(LearningProgress.user_id == current_user.id, LearningProgress.lesson_id == lesson.id)
        .first()
    )
    if not prog:
        prog = LearningProgress(user_id=current_user.id, lesson_id=lesson.id)
        db.add(prog)
    prog.status = payload.status
    if payload.quiz_score is not None:
        prog.quiz_score = payload.quiz_score
    if payload.notes is not None:
        prog.notes = payload.notes
    if payload.status == "completed":
        prog.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(prog)
    return {
        "lessonId": lesson.id,
        "status": prog.status,
        "quizScore": prog.quiz_score,
        "notes": prog.notes,
        "completedAt": prog.completed_at.isoformat() if prog.completed_at else None,
    }


@router.post("/api/lessons/{lesson_id}/assist")
def assist_lesson_doubt(
    lesson_id: str,
    payload: LessonAssistRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lesson = db.query(Lesson).filter((Lesson.id == lesson_id) | (Lesson.slug == lesson_id)).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Lesson not found.")
    content = json.loads(lesson.content_json)
    all_lessons_ctx = []
    for l_row in db.query(Lesson).order_by(Lesson.order_index.asc()).all():
        lc = json.loads(l_row.content_json)
        all_lessons_ctx.append(
            {
                "orderIndex": l_row.order_index,
                "title": l_row.title,
                "summary": l_row.summary,
                "explanation": lc.get("explanation", []),
                "code_example": lc.get("code_example", ""),
            }
        )
    history = [{"role": m.role, "content": m.content} for m in payload.history]
    # Enrich lab context with exact challenge specification from DB if active
    enriched_content = dict(content)
    if payload.lab_challenge_title:
        ch_match = db.query(Challenge).filter(Challenge.title == payload.lab_challenge_title).first()
        if ch_match:
            enriched_content["expected_behavior"] = (
                f"{content.get('expected_behavior', '')} | Lab Spec ({ch_match.title}): "
                f"Inputs: {ch_match.input_spec}; Outputs: {ch_match.output_spec}; Behavior: {ch_match.expected_behavior}"
            )
    return answer_lesson_doubt(
        lesson_title=lesson.title,
        lesson_slug=lesson.slug,
        lesson_summary=lesson.summary,
        lesson_content=enriched_content,
        question=payload.question,
        history=history,
        all_lessons=all_lessons_ctx,
        lab_code=payload.lab_code,
        lab_challenge_title=payload.lab_challenge_title,
        lab_compile_error=payload.lab_compile_error,
        lab_sim_output=payload.lab_sim_output,
        lab_failed_cases=payload.lab_failed_cases,
        provider_override=payload.provider,
        model_override=payload.model,
        base_url_override=payload.base_url,
        api_key_override=payload.api_key,
        custom_knowledge=load_user_ai_training(current_user),
    )


@router.get("/api/challenges")
def list_challenges(db: Session = Depends(get_db), current_user: Optional[User] = Depends(get_optional_user)):
    challenges = db.query(Challenge).order_by(Challenge.order_index.asc()).all()
    stat_rows = (
        db.query(
            ChallengeSubmission.challenge_id,
            func.count(ChallengeSubmission.id),
            func.sum(case((ChallengeSubmission.status == "passed", 1), else_=0)),
        )
        .group_by(ChallengeSubmission.challenge_id)
        .all()
    )
    counts_by_ch: dict[str, list[int]] = {cid: [int(tot or 0), int(pas or 0)] for cid, tot, pas in stat_rows}

    best_by_challenge = {}
    if current_user:
        subs = (
            db.query(ChallengeSubmission)
            .filter(ChallengeSubmission.user_id == current_user.id)
            .order_by(ChallengeSubmission.created_at.desc())
            .all()
        )
        for s in subs:
            prev = best_by_challenge.get(s.challenge_id)
            if not prev or s.score > prev["score"] or (s.status == "passed" and prev["status"] != "passed"):
                best_by_challenge[s.challenge_id] = {
                    "status": s.status,
                    "score": s.score,
                    "passedCases": s.passed_cases,
                    "totalCases": s.total_cases,
                }

    meta = _load_leetcode_meta(current_user)
    bookmarks = set(meta.get("bookmarks", []))
    streak_days = _compute_streak_days(db, current_user.id) if current_user else 0
    daily_slug = challenges[date.today().toordinal() % len(challenges)].slug if challenges else ""

    out = []
    for idx, c in enumerate(challenges):
        extra = CHALLENGE_EXTRAS.get(c.slug, {})
        tot_subs, passed_subs = counts_by_ch.get(c.id, [0, 0])
        rel_slugs = [
            challenges[j].slug
            for j in range(len(challenges))
            if j != idx and (challenges[j].category == c.category or abs(j - idx) == 1)
        ][:3]
        out.append(
            {
                "id": c.id,
                "slug": c.slug,
                "title": c.title,
                "orderIndex": c.order_index,
                "difficulty": c.difficulty,
                "category": c.category,
                "tags": extra.get("tags", []),
                "bookmarked": c.slug in bookmarks,
                "relatedSlugs": rel_slugs,
                "totalSubmissions": tot_subs,
                "acceptanceRate": round((passed_subs / tot_subs) * 100.0, 1) if tot_subs > 0 else None,
                "userStatus": best_by_challenge.get(c.id, {"status": "unattempted", "score": 0, "passedCases": 0, "totalCases": 0}),
            }
        )
    solved_cnt = sum(1 for item in out if item["userStatus"].get("status") == "passed")
    return {
        "challenges": out,
        "dailyChallengeSlug": daily_slug,
        "streakDays": streak_days,
        "solvedCount": solved_cnt,
        "totalCount": len(out),
    }


@router.get("/api/challenges/submissions/me")
def list_my_challenge_submissions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    subs = (
        db.query(ChallengeSubmission)
        .filter(ChallengeSubmission.user_id == current_user.id)
        .order_by(ChallengeSubmission.created_at.desc())
        .limit(25)
        .all()
    )
    ch_map = {c.id: c for c in db.query(Challenge).all()}
    return {
        "submissions": [
            {
                "id": s.id,
                "challengeId": s.challenge_id,
                "challengeSlug": ch_map[s.challenge_id].slug if s.challenge_id in ch_map else "",
                "challengeTitle": ch_map[s.challenge_id].title if s.challenge_id in ch_map else "",
                "status": s.status,
                "passedCases": s.passed_cases,
                "totalCases": s.total_cases,
                "score": s.score,
                "hasWaveform": bool(s.vcd_storage_key),
                "createdAt": s.created_at.isoformat(),
            }
            for s in subs
        ]
    }


@router.get("/api/challenges/{challenge_id}")
def get_challenge(challenge_id: str, db: Session = Depends(get_db), current_user: Optional[User] = Depends(get_optional_user)):
    # NEVER return private_testbench_path or private testbench source to the client!
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")

    tot_all, passed_all = (
        db.query(
            func.count(ChallengeSubmission.id),
            func.sum(case((ChallengeSubmission.status == "passed", 1), else_=0)),
        )
        .filter(ChallengeSubmission.challenge_id == ch.id)
        .first()
    ) or (0, 0)
    tot_all = int(tot_all or 0)
    passed_all = int(passed_all or 0)

    history = []
    if current_user:
        subs = (
            db.query(ChallengeSubmission)
            .filter(ChallengeSubmission.user_id == current_user.id, ChallengeSubmission.challenge_id == ch.id)
            .order_by(ChallengeSubmission.created_at.desc())
            .limit(15)
            .all()
        )
        history = [
            {
                "id": s.id,
                "status": s.status,
                "passedCases": s.passed_cases,
                "totalCases": s.total_cases,
                "score": s.score,
                "submittedCode": s.submitted_code,
                "compileOutput": s.compile_output,
                "simOutput": s.sim_output,
                "hasWaveform": bool(s.vcd_storage_key),
                "rtlMetrics": compute_rtl_metrics(s.submitted_code),
                "testResults": json.loads(s.test_results_json) if s.test_results_json else [],
                "createdAt": s.created_at.isoformat(),
            }
            for s in subs
        ]

    meta = _load_leetcode_meta(current_user)
    all_ch = db.query(Challenge).order_by(Challenge.order_index.asc()).all()
    related_problems = [
        {"slug": item.slug, "title": item.title, "difficulty": item.difficulty}
        for item in all_ch
        if item.id != ch.id and (item.category == ch.category or abs(item.order_index - ch.order_index) <= 1)
    ][:3]

    extra = CHALLENGE_EXTRAS.get(ch.slug, {})
    return {
        "id": ch.id,
        "slug": ch.slug,
        "title": ch.title,
        "orderIndex": ch.order_index,
        "difficulty": ch.difficulty,
        "category": ch.category,
        "problemStatement": ch.problem_statement,
        "inputSpec": ch.input_spec,
        "outputSpec": ch.output_spec,
        "expectedBehavior": ch.expected_behavior,
        "starterCode": ch.starter_code,
        "evaluationCriteria": ch.evaluation_criteria,
        "tags": extra.get("tags", []),
        "examples": extra.get("examples", []),
        "constraints": extra.get("constraints", []),
        "hints": extra.get("hints", []),
        "editorial": extra.get("editorial"),
        "sampleTestbench": extra.get("sample_testbench", ""),
        "relatedLessonSlug": extra.get("related_lesson_slug", ""),
        "bookmarked": ch.slug in meta.get("bookmarks", []),
        "userNote": meta.get("notes", {}).get(ch.slug, ""),
        "relatedProblems": related_problems,
        "totalSubmissions": tot_all,
        "acceptanceRate": round((passed_all / tot_all) * 100.0, 1) if tot_all > 0 else None,
        "submissions": history,
    }


@router.post("/api/challenges/{challenge_id}/bookmark")
def toggle_challenge_bookmark(
    challenge_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")
    meta = _load_leetcode_meta(current_user)
    bms = list(meta.get("bookmarks", []))
    if ch.slug in bms:
        bms.remove(ch.slug)
        bookmarked = False
    else:
        bms.append(ch.slug)
        bookmarked = True
    meta["bookmarks"] = bms
    _save_leetcode_meta(db, current_user, meta)
    return {"challengeId": ch.id, "slug": ch.slug, "bookmarked": bookmarked}


@router.put("/api/challenges/{challenge_id}/note")
def save_challenge_note(
    challenge_id: str,
    payload: ChallengeNoteUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")
    meta = _load_leetcode_meta(current_user)
    notes = dict(meta.get("notes", {}))
    notes[ch.slug] = payload.note
    meta["notes"] = notes
    _save_leetcode_meta(db, current_user, meta)
    return {"challengeId": ch.id, "slug": ch.slug, "note": payload.note}


@router.get("/api/challenges/submissions/{submission_id}/waveform")
def get_challenge_submission_waveform(
    submission_id: str,
    raw: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sub = (
        db.query(ChallengeSubmission)
        .filter(ChallengeSubmission.id == submission_id, ChallengeSubmission.user_id == current_user.id)
        .first()
    )
    if not sub or not sub.vcd_storage_key:
        raise HTTPException(status_code=404, detail="Waveform VCD not available for this submission.")
    raw_vcd = read_artifact(sub.vcd_storage_key)
    if not raw_vcd:
        raise HTTPException(status_code=404, detail="Waveform artifact missing from storage.")
    if raw:
        return PlainTextResponse(raw_vcd, media_type="text/plain")
    return {"submissionId": sub.id, "waveform": parse_vcd(raw_vcd)}


@router.get("/api/challenges/{challenge_id}/submissions")
def list_challenge_submissions(
    challenge_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")
    subs = (
        db.query(ChallengeSubmission)
        .filter(ChallengeSubmission.user_id == current_user.id, ChallengeSubmission.challenge_id == ch.id)
        .order_by(ChallengeSubmission.created_at.desc())
        .limit(20)
        .all()
    )
    return {
        "submissions": [
            {
                "id": s.id,
                "status": s.status,
                "passedCases": s.passed_cases,
                "totalCases": s.total_cases,
                "score": s.score,
                "submittedCode": s.submitted_code,
                "compileOutput": s.compile_output,
                "simOutput": s.sim_output,
                "hasWaveform": bool(s.vcd_storage_key),
                "rtlMetrics": compute_rtl_metrics(s.submitted_code),
                "testResults": json.loads(s.test_results_json) if s.test_results_json else [],
                "createdAt": s.created_at.isoformat(),
            }
            for s in subs
        ]
    }


@router.post("/api/challenges/{challenge_id}/run")
def run_challenge_sample(
    challenge_id: str,
    payload: ChallengeRunRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Run user RTL against the public sample testbench or a custom testbench (LeetCode 'Run' mode)."""
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")

    extra = CHALLENGE_EXTRAS.get(ch.slug, {})
    using_custom = False
    tb_source = ""
    tb_top = "tb_sample"

    if payload.structured_cases:
        built = _build_structured_sample_tb(ch.starter_code or payload.code, payload.structured_cases)
        if built:
            tb_source, tb_top = built
            using_custom = True

    if not tb_source:
        using_custom = bool(payload.custom_testbench and payload.custom_testbench.strip())
        tb_source = payload.custom_testbench.strip() if using_custom else (extra.get("sample_testbench") or "").strip()
        if not tb_source:
            raise HTTPException(status_code=400, detail="No sample or custom testbench provided.")
        clean_tb = _strip_verilog_comments(tb_source)
        tb_mod_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\b", clean_tb)
        tb_top = tb_mod_m.group(1) if tb_mod_m else "tb_sample"

    files = [
        {"path": "submission.v", "content": payload.code},
        {"path": "tb_sample.v", "content": tb_source},
    ]
    try:
        run_out = run_hdl_simulation(
            files=files,
            top_module=tb_top,
            standard=payload.standard,
            compile_only=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    diagnostics = analyze_compile_and_rtl(
        [{"path": "submission.v", "content": payload.code}],
        run_out.compile_stderr,
        run_out.sim_stderr,
    )
    waveform_data = parse_vcd(run_out.vcd_content) if run_out.vcd_content else None

    case_results = []
    cleaned_stdout_lines = []
    for raw_ln in run_out.sim_stdout.splitlines():
        m = VT_SAMPLE_RE.match(raw_ln.strip())
        if m:
            cid, inp_s, act_s, status_s = int(m.group(1)), m.group(2), m.group(3), m.group(4)
            exp_obj = (payload.structured_cases[cid - 1].get("expected") if payload.structured_cases and cid - 1 < len(payload.structured_cases) else {}) or {}
            exp_str = ", ".join(f"{k}={v}" for k, v in exp_obj.items())
            case_results.append(
                {
                    "id": cid,
                    "input": inp_s,
                    "actual": act_s,
                    "expected": exp_str,
                    "status": status_s.lower(),
                }
            )
            cleaned_stdout_lines.append(f"Case #{cid} ({inp_s}) -> {act_s} [{status_s}]")
        else:
            cleaned_stdout_lines.append(raw_ln)

    return {
        "challengeId": ch.id,
        "status": run_out.status,
        "success": run_out.success,
        "usingCustomTestbench": using_custom,
        "compileOutput": (run_out.compile_stdout + "\n" + run_out.compile_stderr).strip(),
        "simOutput": "\n".join(cleaned_stdout_lines).strip(),
        "simStderr": run_out.sim_stderr.strip(),
        "caseResults": case_results,
        "diagnostics": diagnostics,
        "rtlMetrics": compute_rtl_metrics(payload.code, run_out.duration_ms),
        "waveform": waveform_data,
        "durationMs": run_out.duration_ms,
        "backendMode": run_out.backend_mode,
    }


@router.post("/api/challenges/{challenge_id}/submit")
def submit_challenge(
    challenge_id: str,
    payload: ChallengeSubmitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    settings = get_settings()
    ch = db.query(Challenge).filter((Challenge.id == challenge_id) | (Challenge.slug == challenge_id)).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found.")

    tb_file = settings.content_dir / ch.private_testbench_path
    if not tb_file.exists():
        raise HTTPException(status_code=500, detail="Server evaluation testbench missing.")
    tb_source = tb_file.read_text(encoding="utf-8")

    # Prevent user submission from redefining tb_challenge, faking VT_CASE output, or prematurely halting simulation
    clean_submission = _strip_verilog_comments(payload.code)
    if re.search(r"\bmodule\s+tb_challenge\b", clean_submission):
        raise HTTPException(status_code=400, detail="Submission must not define module 'tb_challenge'.")
    if "VT_CASE" in payload.code or re.search(r"\$(?:finish|stop)\b", clean_submission):
        raise HTTPException(
            status_code=400,
            detail="Synthesizable challenge DUT modules must not contain '$finish', '$stop', or grader tokens.",
        )

    eval_token = secrets.token_hex(8)
    eval_tag = f"VT_CASE_{eval_token}|"
    tokenized_tb = tb_source.replace("VT_CASE|", eval_tag)
    case_re = re.compile(rf"^{re.escape(eval_tag)}([^|]+)\|([^|]+)\|(PASS|FAIL)\s*$")

    files = [
        {"path": "submission.v", "content": payload.code},
        {"path": "tb_challenge.v", "content": tokenized_tb},
    ]

    try:
        run_out = run_hdl_simulation(
            files=files,
            top_module="tb_challenge",
            standard=payload.standard,
            compile_only=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    diagnostics = analyze_compile_and_rtl(
        [{"path": "submission.v", "content": payload.code}],
        run_out.compile_stderr,
        run_out.sim_stderr,
    )

    test_cases = []
    for line in run_out.sim_stdout.splitlines():
        m = case_re.match(line.strip())
        if m:
            test_cases.append(
                {
                    "id": m.group(1),
                    "name": m.group(2),
                    "passed": m.group(3) == "PASS",
                }
            )

    total_cases = len(test_cases)
    passed_cases = sum(1 for tc in test_cases if tc["passed"])

    if run_out.status == "tool_unavailable":
        eval_status = "runtime_error"
        score = 0.0
    elif run_out.status == "compile_error":
        eval_status = "compile_error"
        score = 0.0
    elif run_out.status == "timeout":
        eval_status = "timeout"
        score = 0.0
    elif not run_out.success or total_cases == 0:
        eval_status = "runtime_error"
        score = 0.0
    elif passed_cases == total_cases:
        eval_status = "passed"
        score = 100.0
    else:
        eval_status = "failed"
        score = round((passed_cases / total_cases) * 100.0, 1)

    vcd_key = ""
    waveform_data = None
    if run_out.vcd_content:
        waveform_data = parse_vcd(run_out.vcd_content)

    sub = ChallengeSubmission(
        user_id=current_user.id,
        challenge_id=ch.id,
        submitted_code=payload.code,
        status=eval_status,
        passed_cases=passed_cases,
        total_cases=total_cases,
        score=score,
        test_results_json=json.dumps(test_cases),
        compile_output=(run_out.compile_stdout + "\n" + run_out.compile_stderr).strip(),
        sim_output="\n".join(
            line for line in run_out.sim_stdout.splitlines() if not line.strip().startswith(eval_tag)
        ).strip(),
        vcd_storage_key=vcd_key,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)

    if run_out.vcd_content:
        vcd_key = save_artifact(f"challenges/{sub.id}/dump.vcd", run_out.vcd_content)
        sub.vcd_storage_key = vcd_key
        db.commit()

    return {
        "submissionId": sub.id,
        "challengeId": ch.id,
        "status": eval_status,
        "passedCases": passed_cases,
        "totalCases": total_cases,
        "score": score,
        "testCases": test_cases,
        "compileOutput": sub.compile_output,
        "simOutput": sub.sim_output,
        "simStderr": run_out.sim_stderr,
        "diagnostics": diagnostics,
        "rtlMetrics": compute_rtl_metrics(payload.code, run_out.duration_ms),
        "waveform": waveform_data,
        "durationMs": run_out.duration_ms,
        "backendMode": run_out.backend_mode,
    }


_SAFE_PDF_ID_RE = re.compile(r"^pdf_[a-f0-9]{12}$")


@router.post("/api/notes/pdf")
async def upload_note_pdf(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    raw_name = Path(file.filename or "study_note.pdf").name
    clean_name = re.sub(r"[^a-zA-Z0-9._ -]+", "_", raw_name).strip("._ ") or "study_note.pdf"
    if not clean_name.lower().endswith(".pdf"):
        clean_name += ".pdf"

    # Read up to MAX + 1 bytes to reject oversized uploads safely before buffering huge files
    data = await file.read(MAX_NOTE_PDF_BYTES + 1)
    if len(data) > MAX_NOTE_PDF_BYTES:
        raise HTTPException(status_code=400, detail="PDF file exceeds the 10 MB upload limit.")

    try:
        info = extract_pdf_metadata_and_text(data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    att_id = f"pdf_{uuid.uuid4().hex[:12]}"
    created_at = datetime.now(timezone.utc).isoformat()
    save_binary_artifact(f"note_pdfs/{current_user.id}/{att_id}.pdf", data)
    save_artifact(
        f"note_pdfs/{current_user.id}/{att_id}.json",
        json.dumps(
            {
                "id": att_id,
                "filename": clean_name,
                "sizeBytes": len(data),
                "pageCount": info["pageCount"],
                "createdAt": created_at,
            }
        ),
    )
    return {
        "id": att_id,
        "filename": clean_name,
        "sizeBytes": len(data),
        "pageCount": info["pageCount"],
        "extractedText": info["extractedText"],
        "createdAt": created_at,
    }


@router.get("/api/notes/pdf/{att_id}")
def get_note_pdf(att_id: str, current_user: User = Depends(get_current_user)):
    if not _SAFE_PDF_ID_RE.fullmatch(att_id):
        raise HTTPException(status_code=400, detail="Invalid PDF attachment id.")
    data = read_binary_artifact(f"note_pdfs/{current_user.id}/{att_id}.pdf")
    if data is None:
        raise HTTPException(status_code=404, detail="Attached PDF not found.")
    meta_raw = read_artifact(f"note_pdfs/{current_user.id}/{att_id}.json")
    filename = f"{att_id}.pdf"
    if meta_raw:
        try:
            filename = json.loads(meta_raw).get("filename") or filename
        except Exception:
            pass
    safe_disp = re.sub(r"[^a-zA-Z0-9._ -]+", "_", filename) or f"{att_id}.pdf"
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{safe_disp}"'},
    )


@router.delete("/api/notes/pdf/{att_id}")
def delete_note_pdf(att_id: str, current_user: User = Depends(get_current_user)):
    if not _SAFE_PDF_ID_RE.fullmatch(att_id):
        raise HTTPException(status_code=400, detail="Invalid PDF attachment id.")
    deleted = delete_artifact(f"note_pdfs/{current_user.id}/{att_id}.pdf")
    delete_artifact(f"note_pdfs/{current_user.id}/{att_id}.json")
    return {"deleted": deleted, "id": att_id}


@router.post("/api/notes/export-pdf")
def export_notes_as_pdf(
    payload: NotesPdfExportRequest,
    current_user: User = Depends(get_current_user),
):
    pdf_bytes = generate_notes_pdf(
        title=payload.title,
        notes=payload.notes,
        scratchpad=payload.scratchpad,
    )
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", payload.title.lower()).strip("_") or "study_notes"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_slug}_notes.pdf"'},
    )
