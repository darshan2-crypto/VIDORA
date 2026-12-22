"""Per-user custom AI training knowledge persistence stored in UserSettings."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.entities import User, UserSettings


def _read_panel_layout(user: Optional[User]) -> Dict[str, Any]:
    if not user or not user.settings or not user.settings.panel_layout_json:
        return {}
    try:
        parsed = json.loads(user.settings.panel_layout_json)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def _write_panel_layout(db: Session, user: User, layout: Dict[str, Any]) -> None:
    if not user.settings:
        st = UserSettings(user_id=user.id)
        db.add(st)
        db.flush()
        user.settings = st
    user.settings.panel_layout_json = json.dumps(layout)
    db.commit()


def load_user_ai_training(user: Optional[User]) -> List[Dict[str, str]]:
    """Load user-taught Q&A/RTL rules used to personalize both Offline AI and cloud LLMs."""
    raw = _read_panel_layout(user).get("customAiKnowledge")
    if not isinstance(raw, list):
        return []
    out: List[Dict[str, str]] = []
    for item in raw:
        if isinstance(item, dict) and item.get("topic") and item.get("answer"):
            out.append(
                {
                    "id": str(item.get("id") or ""),
                    "topic": str(item.get("topic", "")).strip(),
                    "answer": str(item.get("answer", "")).strip(),
                    "codeSnippet": str(item.get("codeSnippet", "") or "").strip(),
                    "createdAt": str(item.get("createdAt", "") or ""),
                }
            )
    return out


def add_user_ai_training(
    db: Session, user: User, topic: str, answer: str, code_snippet: str = ""
) -> tuple[Dict[str, str], List[Dict[str, str]]]:
    layout = _read_panel_layout(user)
    items = load_user_ai_training(user)
    entry = {
        "id": f"train_{uuid.uuid4().hex[:10]}",
        "topic": topic.strip(),
        "answer": answer.strip(),
        "codeSnippet": (code_snippet or "").strip(),
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    # Put newest training rule first and cap at 100 entries
    updated = [entry] + items[:99]
    layout["customAiKnowledge"] = updated
    _write_panel_layout(db, user, layout)
    return entry, updated


def delete_user_ai_training(db: Session, user: User, item_id: str) -> List[Dict[str, str]]:
    layout = _read_panel_layout(user)
    items = [it for it in load_user_ai_training(user) if it.get("id") != item_id]
    layout["customAiKnowledge"] = items
    _write_panel_layout(db, user, layout)
    return items
