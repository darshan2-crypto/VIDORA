#!/usr/bin/env sh
set -eu

if [ -d "/data" ] && [ -w "/data" ]; then
  DATA_DIR="/data"
else
  DATA_DIR="/app/data"
fi
mkdir -p "${DATA_DIR}/storage"

if [ -z "${LOCAL_STORAGE_DIR:-}" ]; then
  export LOCAL_STORAGE_DIR="${DATA_DIR}/storage"
fi

if [ -z "${SECRET_KEY:-}" ] || [ "${SECRET_KEY}" = "change-me-in-production-use-a-long-random-hex-string" ]; then
  SECRET_FILE="${DATA_DIR}/.vidora.secret"
  if [ -s "${SECRET_FILE}" ]; then
    SECRET_KEY="$(cat "${SECRET_FILE}")"
  else
    SECRET_KEY="$(python -c 'import secrets; print(secrets.token_hex(32))')"
    printf '%s' "${SECRET_KEY}" > "${SECRET_FILE}"
    chmod 600 "${SECRET_FILE}" || true
  fi
  export SECRET_KEY
fi

if [ -z "${DATABASE_URL:-}" ]; then
  export DATABASE_URL="sqlite:///${DATA_DIR}/verilogtutor.db"
fi

cd /app/backend

SHOULD_MIGRATE="$(python -c '
import os
from sqlalchemy import inspect
from app.database.session import engine, normalize_database_url
url = normalize_database_url(os.environ.get("DATABASE_URL", ""))
tables = set(inspect(engine).get_table_names())
print("1" if ("alembic_version" in tables or len(tables) == 0 or not url.startswith("sqlite")) else "0")
')"
if [ "${SHOULD_MIGRATE}" = "1" ]; then
  alembic upgrade head
fi

PORT_TO_USE="${PORT:-7860}"
exec python -m uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT_TO_USE}" \
  --proxy-headers \
  --forwarded-allow-ips "*"
