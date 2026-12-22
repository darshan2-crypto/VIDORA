"""Application configuration loaded from environment variables."""

from functools import lru_cache
import os
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


_BACKEND_ROOT = Path(__file__).resolve().parents[1]
_REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "VIDORA API"
    app_env: str = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    frontend_url: str = "http://localhost:5174"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:8080"
    cors_origin_regex: str = (
        r"^https?://(localhost|127\.0\.0\.1|"
        r"100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|"
        r"(?:[a-zA-Z0-9-]+\.)+ts\.net)(:\d+)?$|"
        r"^https://(?:[a-zA-Z0-9-]+\.)+(?:trycloudflare\.com|hf\.space|lhr\.life|pinggy(?:-free)?\.(?:link|net|io))$"
    )
    remote_access_gate_enabled: bool = True
    serve_frontend_dist: bool = False
    frontend_dist_dir: str = ""

    # Security & Auth
    secret_key: str = "verilogtutor-local-dev-secret-key-change-in-production"
    access_token_expire_minutes: int = 1440
    allow_local_dev_mode: bool = True

    # Database (SQLite local default; PostgreSQL supported via DATABASE_URL)
    database_url: str = "sqlite:///./verilogtutor.db"

    # Optional Supabase integration
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_jwt_secret: str = ""
    supabase_storage_bucket: str = "verilogtutor-artifacts"

    # Local artifact storage
    local_storage_dir: str = "./storage"

    # HDL Simulator configuration (never hardcoded to one OS path)
    simulator_mode: str = "auto"  # auto | docker | wsl | native
    iverilog_path: str = "iverilog"
    vvp_path: str = "vvp"
    wsl_distro: str = "Ubuntu"
    docker_sim_image: str = "verilogtutor-sim-worker:latest"
    sim_timeout_seconds: int = 10
    sim_max_memory_mb: int = 256
    sim_max_cpus: float = 0.5
    sim_max_pids: int = 64
    sim_max_output_bytes: int = 262144
    sim_max_vcd_bytes: int = 5242880
    sim_max_files: int = 32
    sim_max_source_bytes: int = 524288

    # Optional AI Debug Assistant extension (works offline with built-in RTL engine when 'none')
    ai_debug_provider: str = "none"  # none | openai | ollama | openai_compatible | gemini | deepseek
    ai_model: str = ""
    ai_base_url: str = ""
    openai_api_key: str = ""
    gemini_api_key: str = ""
    deepseek_api_key: str = ""

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_BACKEND_ROOT / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]
        if self.frontend_url:
            fu = self.frontend_url.strip().rstrip("/")
            if fu and fu not in origins:
                origins.append(fu)
        space_host = os.environ.get("SPACE_HOST", "").strip().rstrip("/")
        if space_host:
            space_origin = space_host if space_host.startswith("http") else f"https://{space_host}"
            if space_origin not in origins:
                origins.append(space_origin)
        return origins

    @property
    def storage_path(self) -> Path:
        p = Path(self.local_storage_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def repo_root(self) -> Path:
        # backend/app/config.py -> backend -> repo root
        return Path(__file__).resolve().parents[2]

    @property
    def content_dir(self) -> Path:
        return self.repo_root / "content"


@lru_cache
def get_settings() -> Settings:
    return Settings()
