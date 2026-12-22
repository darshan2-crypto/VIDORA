"""Authentication, profile, settings, and authenticated dashboard endpoints."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.config import get_settings
from app.database.session import get_db
from app.models.entities import (
    Challenge,
    ChallengeSubmission,
    LearningProgress,
    Lesson,
    PasswordResetToken,
    Profile,
    Project,
    Simulation,
    SimulationResult,
    User,
    UserSettings,
)
from app.schemas.api_schemas import (
    LoginRequest,
    ProfileUpdate,
    RecoverRequest,
    RecoverResetRequest,
    RegisterRequest,
    SettingsUpdate,
)
from app.services.auth_service import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)

router = APIRouter(tags=["Authentication & Users"])


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "isLocalDev": user.is_local_dev,
        "createdAt": user.created_at.isoformat(),
        "profile": {
            "displayName": user.profile.display_name if user.profile else user.username,
            "bio": user.profile.bio if user.profile else "",
            "institution": user.profile.institution if user.profile else "",
            "skillLevel": user.profile.skill_level if user.profile else "beginner",
            "avatarUrl": user.profile.avatar_url if user.profile else "",
        },
        "settings": {
            "theme": user.settings.theme if user.settings else "verilogtutor-dark",
            "editorFontSize": user.settings.editor_font_size if user.settings else 14,
            "autosaveEnabled": user.settings.autosave_enabled if user.settings else True,
            "autosaveIntervalMs": user.settings.autosave_interval_ms if user.settings else 2000,
            "tabSize": user.settings.tab_size if user.settings else 2,
            "verilogStandard": user.settings.verilog_standard if user.settings else "2005",
            "showMinimap": user.settings.show_minimap if user.settings else False,
            "panelLayoutJson": user.settings.panel_layout_json if user.settings else "{}",
        },
    }


@router.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    username = payload.username.strip()
    if db.query(User).filter((User.email == email) | (User.username == username)).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email or username is already registered.")

    user = User(
        email=email,
        username=username,
        password_hash=hash_password(payload.password),
        is_active=True,
        is_local_dev=False,
    )
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id, display_name=payload.display_name or username))
    db.add(UserSettings(user_id=user.id))
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.username, user.email)
    return {"accessToken": token, "tokenType": "bearer", "user": _serialize_user(user)}


@router.post("/api/auth/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    ident = payload.identifier.strip()
    user = db.query(User).filter((User.email == ident.lower()) | (User.username == ident)).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    token = create_access_token(user.id, user.username, user.email)
    return {"accessToken": token, "tokenType": "bearer", "user": _serialize_user(user)}


@router.post("/api/auth/logout")
def logout():
    # Stateless JWT client logout acknowledgment
    return {"ok": True, "message": "Signed out cleanly."}


@router.post("/api/auth/recover-request")
def request_password_recovery(payload: RecoverRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    settings = get_settings()
    if not user:
        return {"ok": True, "message": "If an account with that email exists, a recovery token was generated."}

    # Revoke older unused recovery tokens before issuing a fresh one
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used == False,  # noqa: E712
    ).update({"used": True})
    raw_token = secrets.token_urlsafe(24)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        )
    )
    db.commit()

    resp = {"ok": True, "message": "Recovery token created."}
    # In local development mode without email server, expose dev token clearly for testing
    if settings.app_env == "development":
        resp["devResetToken"] = raw_token
    return resp


@router.post("/api/auth/recover-reset")
def reset_password(payload: RecoverResetRequest, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    rec = (
        db.query(PasswordResetToken)
        .filter(PasswordResetToken.token_hash == token_hash, PasswordResetToken.used == False)  # noqa: E712
        .first()
    )
    now = datetime.now(timezone.utc)
    if not rec:
        raise HTTPException(status_code=400, detail="Invalid or already used recovery token.")
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        raise HTTPException(status_code=400, detail="Recovery token has expired.")

    user = db.query(User).filter(User.id == rec.user_id, User.is_active == True).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found or inactive.")

    user.password_hash = hash_password(payload.new_password)
    rec.used = True
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used == False,  # noqa: E712
    ).update({"used": True})
    db.commit()
    return {"ok": True, "message": "Password updated successfully."}


@router.get("/api/auth/me")
def get_me(current_user: User = Depends(get_current_user)):
    return {"user": _serialize_user(current_user)}


@router.get("/api/users/profile")
def get_profile(current_user: User = Depends(get_current_user)):
    return _serialize_user(current_user)["profile"]


@router.put("/api/users/profile")
def update_profile(payload: ProfileUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    prof = current_user.profile
    if not prof:
        prof = Profile(user_id=current_user.id, display_name=current_user.username)
        db.add(prof)
    if payload.display_name is not None:
        prof.display_name = payload.display_name
    if payload.bio is not None:
        prof.bio = payload.bio
    if payload.institution is not None:
        prof.institution = payload.institution
    if payload.skill_level is not None:
        prof.skill_level = payload.skill_level
    if payload.avatar_url is not None:
        prof.avatar_url = payload.avatar_url
    db.commit()
    db.refresh(current_user)
    return _serialize_user(current_user)


@router.get("/api/users/settings")
def get_user_settings(current_user: User = Depends(get_current_user)):
    return _serialize_user(current_user)["settings"]


@router.put("/api/users/settings")
def update_user_settings(payload: SettingsUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    us = current_user.settings
    if not us:
        us = UserSettings(user_id=current_user.id)
        db.add(us)
    if payload.theme is not None:
        us.theme = payload.theme
    if payload.editor_font_size is not None:
        us.editor_font_size = payload.editor_font_size
    if payload.autosave_enabled is not None:
        us.autosave_enabled = payload.autosave_enabled
    if payload.autosave_interval_ms is not None:
        us.autosave_interval_ms = payload.autosave_interval_ms
    if payload.tab_size is not None:
        us.tab_size = payload.tab_size
    if payload.verilog_standard is not None:
        us.verilog_standard = payload.verilog_standard
    if payload.show_minimap is not None:
        us.show_minimap = payload.show_minimap
    if payload.panel_layout_json is not None:
        us.panel_layout_json = payload.panel_layout_json
    db.commit()
    db.refresh(current_user)
    return _serialize_user(current_user)["settings"]


@router.get("/api/users/dashboard")
def get_dashboard(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Return strictly real saved data for the dashboard; never fabricated metrics."""
    projects = (
        db.query(Project)
        .options(joinedload(Project.files))
        .filter(Project.user_id == current_user.id, Project.is_archived == False)  # noqa: E712
        .order_by(Project.updated_at.desc())
        .limit(8)
        .all()
    )
    sims = (
        db.query(Simulation)
        .options(joinedload(Simulation.result))
        .filter(Simulation.user_id == current_user.id)
        .order_by(Simulation.created_at.desc())
        .limit(8)
        .all()
    )
    total_lessons = db.query(Lesson).count()
    completed_lessons = (
        db.query(LearningProgress)
        .filter(LearningProgress.user_id == current_user.id, LearningProgress.status == "completed")
        .count()
    )
    total_challenges = db.query(Challenge).count()
    challenge_rows = db.query(Challenge).order_by(Challenge.order_index.asc()).limit(4).all()
    passed_set = {
        r[0]
        for r in db.query(ChallengeSubmission.challenge_id)
        .filter(ChallengeSubmission.user_id == current_user.id, ChallengeSubmission.status == "passed")
        .distinct()
        .all()
    }
    passed_challenge_ids = len(passed_set)
    recent_submissions = (
        db.query(ChallengeSubmission)
        .filter(ChallengeSubmission.user_id == current_user.id)
        .order_by(ChallengeSubmission.created_at.desc())
        .limit(6)
        .all()
    )

    activity = []
    for p in projects[:4]:
        activity.append(
            {
                "type": "project",
                "id": p.id,
                "title": f"Updated {p.name}",
                "meta": p.project_type.upper(),
                "timestamp": p.updated_at.isoformat(),
            }
        )
    for s in sims[:4]:
        activity.append(
            {
                "type": "simulation",
                "id": s.id,
                "title": f"{s.engine} simulation ({s.status})",
                "meta": s.top_module or "auto-top",
                "timestamp": s.created_at.isoformat(),
            }
        )
    for sub in recent_submissions[:4]:
        activity.append(
            {
                "type": "challenge",
                "id": sub.challenge_id,
                "title": f"Challenge submission: {sub.status}",
                "meta": f"{sub.passed_cases}/{sub.total_cases} cases",
                "timestamp": sub.created_at.isoformat(),
            }
        )
    activity.sort(key=lambda x: x["timestamp"], reverse=True)

    return {
        "user": _serialize_user(current_user),
        "recentProjects": [
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "projectType": p.project_type,
                "topModule": p.top_module,
                "languageStandard": p.language_standard,
                "fileCount": len(p.files),
                "updatedAt": p.updated_at.isoformat(),
            }
            for p in projects
        ],
        "recentSimulations": [
            {
                "id": s.id,
                "projectId": s.project_id,
                "engine": s.engine,
                "status": s.status,
                "topModule": s.top_module,
                "durationMs": s.result.duration_ms if s.result else 0,
                "createdAt": s.created_at.isoformat(),
            }
            for s in sims
        ],
        "learningProgress": {
            "completedLessons": completed_lessons,
            "totalLessons": total_lessons,
        },
        "challengeProgress": {
            "passedChallenges": passed_challenge_ids,
            "totalChallenges": total_challenges,
        },
        "challengesPreview": [
            {
                "id": c.id,
                "slug": c.slug,
                "title": c.title,
                "difficulty": c.difficulty,
                "passed": c.id in passed_set,
            }
            for c in challenge_rows
        ],
        "recentActivity": activity[:8],
    }
