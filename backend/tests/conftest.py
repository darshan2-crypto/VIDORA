"""Pytest fixtures for isolated backend API and simulator tests."""

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_path = tmp_path / "test_vt.db"
    storage_dir = tmp_path / "storage"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(storage_dir))
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-for-pytest-only")
    monkeypatch.setenv("ALLOW_LOCAL_DEV_MODE", "true")

    from app.config import get_settings
    get_settings.cache_clear()

    from app.database.session import Base, _build_engine
    import app.database.session as session_mod
    from sqlalchemy.orm import sessionmaker

    test_engine = _build_engine(f"sqlite:///{db_path}")
    session_mod.engine = test_engine
    session_mod.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)

    import app.main as main_mod
    main_mod.engine = test_engine
    main_mod.SessionLocal = session_mod.SessionLocal

    with TestClient(main_mod.app) as c:
        yield c
