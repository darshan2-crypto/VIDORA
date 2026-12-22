"""VerilogTutor FastAPI Application Entrypoint."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import inspect

from app.api import access, auth, circuits, learning, projects, simulations
from app.config import get_settings
from app.database.session import Base, SessionLocal, engine
from app.sandbox.runner import detect_simulator_capabilities
from app.services.access_control import check_connection_gate
from app.services.auth_service import get_or_create_local_dev_user
from app.services.seed_data import seed_learning_and_challenges


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Initialize schema tables in local/SQLite dev when Alembic migrations have not run yet
    if not inspect(engine).has_table("alembic_version"):
        Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_learning_and_challenges(db)
        if settings.allow_local_dev_mode:
            get_or_create_local_dev_user(db)
    finally:
        db.close()
    yield


settings = get_settings()

app = FastAPI(
    title="VIDORA API",
    version="1.0.0",
    description=(
        "Backend API for VIDORA — Web-Based VLSI Engineering, RTL Design, "
        "Icarus Verilog Simulation, Visual Digital Circuit Evaluation, Waveform Parsing, and Learning Studio."
    ),
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_GATE_EXEMPT_PATHS = {
    "/api/health",
    "/api/access/status",
    "/api/access/request",
    "/api/access/unlock",
    "/docs",
    "/redoc",
    "/openapi.json",
}


@app.middleware("http")
async def remote_access_gate_middleware(request: Request, call_next):
    path = request.url.path
    if request.method != "OPTIONS" and path.startswith("/api/") and path not in _GATE_EXEMPT_PATHS:
        allowed, status_code, access_code, msg = check_connection_gate(request)
        if not allowed:
            return JSONResponse(
                status_code=status_code,
                content={"detail": msg, "accessCode": access_code},
            )
    return await call_next(request)


app.include_router(access.router)
app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(simulations.router)
app.include_router(circuits.router)
app.include_router(learning.router)


@app.get("/api/health", tags=["System"])
def health_check():
    sim_caps = detect_simulator_capabilities()
    return {
        "status": "ok",
        "service": "verilogtutor-api",
        "environment": settings.app_env,
        "localDevMode": settings.allow_local_dev_mode,
        "simulatorAvailable": sim_caps["available"],
        "simulatorMode": sim_caps["selectedMode"] or "unavailable",
        "simulatorVersion": sim_caps["version"],
    }


def _resolve_frontend_dist_dir() -> Path | None:
    cfg = get_settings()
    if not cfg.serve_frontend_dist:
        return None
    raw = (cfg.frontend_dist_dir or "").strip()
    dist_dir = Path(raw) if raw else (cfg.repo_root / "frontend" / "dist")
    resolved = dist_dir.resolve()
    if resolved.is_dir() and (resolved / "index.html").is_file():
        return resolved
    return None


def _serve_spa_path(full_path: str):
    dist_dir = _resolve_frontend_dist_dir()
    if dist_dir is None:
        raise HTTPException(status_code=404, detail="Not Found")

    norm = full_path.lstrip("/")
    if norm in ("api", "ws", "docs", "redoc", "openapi.json") or norm.startswith(("api/", "ws/", "docs/", "redoc/")):
        raise HTTPException(status_code=404, detail="Not Found")

    if norm:
        candidate = (dist_dir / norm).resolve()
        if candidate.is_relative_to(dist_dir) and candidate.is_file():
            headers = {"Cache-Control": "public, max-age=31536000, immutable"} if norm.startswith("assets/") else {}
            return FileResponse(candidate, headers=headers)
        if norm.startswith("assets/"):
            raise HTTPException(status_code=404, detail="Asset not found")

    return FileResponse(dist_dir / "index.html")


@app.get("/", include_in_schema=False)
def serve_spa_root():
    return _serve_spa_path("")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa_fallback(full_path: str):
    return _serve_spa_path(full_path)
