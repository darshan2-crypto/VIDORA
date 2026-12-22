#!/usr/bin/env bash
set -euo pipefail
echo "=== VerilogTutor Environment Check (Linux/WSL2) ==="
for tool in node npm python3 iverilog vvp docker; do
  if command -v "$tool" >/dev/null 2>&1; then
    echo "[OK] $tool -> $(command -v "$tool")"
  else
    echo "[INFO] $tool not found"
  fi
done
if command -v iverilog >/dev/null 2>&1; then
  iverilog -V | head -n 1
fi
