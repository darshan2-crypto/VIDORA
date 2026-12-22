# VerilogTutor Architecture

## System Layers

1. **Frontend SPA (`frontend/`)**
   - Built with React, TypeScript, Vite, Tailwind CSS, Zustand, Monaco Editor, and React Flow.
   - Communicates exclusively over REST (`/api/*`) and WebSocket (`/ws/*`).

2. **Backend API (`backend/app/`)**
   - FastAPI modular routers: `auth.py`, `projects.py`, `simulations.py`, `circuits.py`, `learning.py`.
   - Enforces ownership checks (`project.user_id == current_user.id`) on every project and file route.
   - Automatically seeds the 16 curriculum lessons and 12 coding challenges on startup.

3. **HDL Simulation Sandbox (`backend/app/sandbox/runner.py`)**
   - Validates relative file paths, file counts, total size, and forbids path-escape system tasks (`$fopen("/etc/...")`, `$system(...)`).
   - Supports three execution backends via `SIMULATOR_MODE`:
     - `docker`: Non-root (`65534:65534`), `--network none`, `--read-only`, `--cap-drop ALL`, `--pids-limit 64`, `--memory 256m`, `--cpus 0.5`.
     - `native`: Direct `iverilog` / `vvp` subprocess argument arrays (`shell=False`) inside ephemeral `TemporaryDirectory`.
     - `wsl`: Isolated `/tmp/vt_job_*` container inside WSL2 Ubuntu staged via stdin `tar`, guarded by `ulimit` and `timeout`, cleaned up in `finally`.

4. **Visual Circuit Engine (`frontend/src/engines/visual/` & `backend/app/services/circuit_service.py`)**
   - Independent 4-state (`0`, `1`, `x`, `z`) graph evaluator.
   - Validates multi-driver conflicts, invalid pin directions, missing inputs, and combinational feedback cycles (Kahn's topological sort excluding sequential DFF/Register boundaries).

5. **Common Waveform Engine (`frontend/src/engines/waveform/` & `backend/app/services/vcd_parser.py`)**
   - Unified `WaveformData` JSON representation (`timescale`, `startTime`, `endTime`, `signals[]`).
   - Consumed identically by `WaveformViewer.tsx` regardless of whether signals originated from Icarus Verilog VCD dumps or Visual Circuit tick traces.
