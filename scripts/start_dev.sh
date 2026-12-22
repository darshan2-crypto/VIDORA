#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"
FRONTEND_DIR="$REPO_ROOT/frontend"

PYTHON_BIN="$BACKEND_DIR/.venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="$(command -v python3)"
fi

pick_free_port() {
  "$PYTHON_BIN" - "$1" "$2" <<'PY'
import socket, sys
start, end = int(sys.argv[1]), int(sys.argv[2])
for port in range(start, end + 1):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
            print(port)
            sys.exit(0)
        except OSError:
            continue
print(start)
PY
}

BACK_PORT="$(pick_free_port 8000 8020)"
FRONT_PORT="$(pick_free_port 5173 5190)"

echo "Starting FastAPI backend on http://127.0.0.1:$BACK_PORT ..."
(cd "$BACKEND_DIR" && "$PYTHON_BIN" -m uvicorn app.main:app --host 127.0.0.1 --port "$BACK_PORT") &
BACK_PID=$!

cleanup() {
  kill "$BACK_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "Starting Vite frontend on http://localhost:$FRONT_PORT ..."
export VITE_API_BASE_URL="http://127.0.0.1:$BACK_PORT"
export VITE_PORT="$FRONT_PORT"
cd "$FRONTEND_DIR"
npm run dev
