# Installation Guide (Windows, Linux, WSL2 Ubuntu)

## 1. Windows (Native + WSL2 Ubuntu for Icarus Verilog)

1. Install **Node.js 18+** and **Python 3.11+**.
2. Install **Icarus Verilog**:
   - **Recommended on Windows 10/11**: Enable WSL2 Ubuntu and install `iverilog`:
     ```powershell
     wsl -- bash -lc "sudo apt-get update && sudo apt-get install -y iverilog"
     ```
   - Or install native Icarus Verilog for Windows and set `IVERILOG_PATH` / `VVP_PATH` in `.env`.
3. Install dependencies:
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   cd ..\frontend
   npm install
   ```
4. Check environment:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\check_env.ps1
   ```

## 2. Linux / WSL2 Ubuntu

```bash
sudo apt-get update
sudo apt-get install -y iverilog python3 python3-venv nodejs npm
cd backend && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
cd ../frontend && npm install
bash ../scripts/check_env.sh
```

## 3. Environment Variables (`.env`)

Copy `.env.example` to `.env`. For local development, the defaults use SQLite (`sqlite:///./verilogtutor.db`), local storage (`./storage`), `ALLOW_LOCAL_DEV_MODE=true`, and `SIMULATOR_MODE=auto`.
