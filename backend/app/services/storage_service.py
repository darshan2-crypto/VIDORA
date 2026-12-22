"""Local object/artifact storage abstraction for waveforms, simulation logs, and note PDFs."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from app.config import get_settings


def _resolve_safe_target(key: str) -> Path:
    settings = get_settings()
    safe_key = key.replace("..", "").lstrip("/")
    root = settings.storage_path.resolve()
    target = (root / safe_key).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Invalid storage key")
    return target


def save_artifact(key: str, content: str) -> str:
    safe_key = key.replace("..", "").lstrip("/")
    target = _resolve_safe_target(safe_key)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return safe_key


def read_artifact(key: str) -> Optional[str]:
    if not key:
        return None
    target = _resolve_safe_target(key)
    if not target.exists():
        return None
    return target.read_text(encoding="utf-8", errors="replace")


def save_binary_artifact(key: str, data: bytes) -> str:
    safe_key = key.replace("..", "").lstrip("/")
    target = _resolve_safe_target(safe_key)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return safe_key


def read_binary_artifact(key: str) -> Optional[bytes]:
    if not key:
        return None
    target = _resolve_safe_target(key)
    if not target.exists():
        return None
    return target.read_bytes()


def delete_artifact(key: str) -> bool:
    if not key:
        return False
    target = _resolve_safe_target(key)
    if target.exists() and target.is_file():
        target.unlink()
        return True
    return False
