# VIDORA

**Learn. Code. Design. Simulate. Visualize. Debug.**

[![License: MIT](https://img.shields.io/badge/License-MIT-cyan.svg)](LICENSE)

VIDORA is a unified, open-source, browser-based VLSI engineering IDE, digital circuit simulator, waveform visualizer, and interactive Verilog/SystemVerilog learning platform.

---

## Key Features

- **Monaco RTL Playground**: Blank-first multi-file VS Code-inspired workspace with custom Verilog/SystemVerilog highlighting, code formatting, folding, multiple tabs, unsaved indicators, autosave, explicit `Reset` (Clear Editor) vs `Revert to Saved`, and 8 optional built-in design templates (`basic_module`, `testbench`, `half_adder`, `full_adder`, `multiplexer`, `counter`, `shift_register`, `fsm`).
- **Real Icarus Verilog & VVP Execution**: Compiles and executes multi-module RTL and testbenches using `iverilog` and `vvp` inside isolated ephemeral workspaces with configurable CPU, memory, PID, output-size, and timeout limits and disabled network access.
- **Visual Digital Circuit Designer**: Interactive React Flow schematic editor with Input (`INPUT_SWITCH`, `CLOCK`, `CONST_ZERO`, `CONST_ONE`), Logic (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`), Output (`LED`, `OUTPUT_DISPLAY`), Sequential (`DFF`, `REGISTER`), and Advanced (`MUX`, `DECODER`, `ENCODER`) components, live 4-state (`0`, `1`, `X`, `Z`) evaluation, validation (combinational cycle & multi-driver checks), automatic combinational truth tables, and structural Verilog export.
- **Common Waveform Viewer**: Shared interactive SVG waveform renderer consuming both IEEE 1364 VCD files (from Icarus Verilog) and Visual Circuit event traces—supporting timescale rulers, zoom/pan, cursor inspection, multi-bit bus expansion, Hex/Bin/Dec radix toggling, and CSV/JSON/VCD export.
- **Interactive Learning Hub**: 16 structured curriculum modules covering digital logic foundations, Verilog syntax, combinational & sequential RTL, registers, counters, shift registers, FSMs, memories, synchronous FIFOs, testbenches, verification, and SystemVerilog (`-g2012`), each with runnable examples, interactive concept checks, multi-turn AI Doubt-Clearing Tutor (supporting **Offline AI**, **Gemini**, **DeepSeek**, **ChatGPT**, custom **Train AI** rules, typo normalization, digital math/Fmax calculator, and truth-table generator), dedicated **Study Notes** (`+ Add Note`, **PDF upload/preview/download/export**, and AI-to-Note saving), and an embedded LeetCode RTL Lab.
- **Automated LeetCode-Style Challenge Hub**: 12 coding challenges evaluated server-side against hidden testbenches using real Icarus Verilog execution—featuring Problemset filtering/sorting, Daily Challenge, Pick One random selector, coding stopwatch timer, code formatter, draft auto-save, bookmarks/stars, persistent structured & PDF-attached personal notes, interactive Sample Case tabs (`Case 1`, `Case 2`, `+ Case`, `Verilog TB`), structural RTL metrics (`rtlMetrics`), submission code diffs, and saved submission waveforms.
- **AI Debugging Assistant & Multi-Provider Engine**: Runs live `iverilog` checks and static `wire`/`reg`/sensitivity/latch repairs, generates self-checking testbenches, explains modules line-by-line, optimizes RTL, and seamlessly supports local **Ollama** (auto-detected) as well as **Google Gemini**, **Groq**, **OpenAI**, **OpenRouter**, **DeepSeek**, or custom OpenAI-compatible endpoints alongside the zero-key built-in offline engine.
- **Interactive FSM Visualizer**: Graphical Moore and Mealy state machine designer with live input stream stepping, synchronized state transition tables, and accurate Verilog RTL generation.
- **Project Persistence & Auth**: SQLite (zero-config local dev) or PostgreSQL + Alembic migrations, JWT authentication, ownership isolation, password recovery flow, ZIP/JSON export & import, and optional Supabase configuration.

---

## Architecture Overview

```text
+-------------------------------------------------------------------------+
|                        React + TypeScript Frontend                      |
|  Landing | Dashboard | Projects | RTL Playground | Circuit | FSM | Learn|
+------------------------------------+------------------------------------+
                                     | REST API / WebSocket
                                     v
+-------------------------------------------------------------------------+
|                            FastAPI Backend                              |
|  Auth & Users | Projects & Files | Curriculum | Debug Assistant         |
+--------------------+-----------------------------------+----------------+
                     |                                   |
                     v                                   v
      +------------------------------+    +------------------------------+
      |   Visual Circuit Simulator   |    |    HDL Simulation Sandbox    |
      |   (Independent Graph Eval)   |    | (Icarus Verilog + VVP Worker)|
      +--------------+---------------+    +--------------+---------------+
                     |                                   |
                     +-----------------+-----------------+
                                       |
                                       v
                     +-----------------------------------+
                     |     Common Waveform Engine        |
                     | (Unified Signal Model + VCD Parse)|
                     +-----------------------------------+
```

> **Note on Engine Separation**: The Visual Circuit Designer runs an independent 4-state gate/register evaluator for rapid schematic exploration. Full HDL timing, Verilog language semantics, and testbench assertions run strictly through Icarus Verilog (`iverilog` + `vvp`).

---

## Technology Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, React Router, Zustand, Lucide React, `@monaco-editor/react`, `@xyflow/react`, JSZip
- **Backend**: Python, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, Uvicorn
- **HDL Simulator**: Icarus Verilog (`iverilog`, `vvp`) with VCD output (`-g2005` / `-g2012`)
- **Database & Storage**: SQLite (local default) or PostgreSQL + local artifact storage (or optional Supabase)
- **Testing**: `pytest`, FastAPI `TestClient`, Vitest, React Testing Library, Playwright
- **Deployment**: Docker, Docker Compose, Nginx

---

## Prerequisites

- **Node.js** 18+ and **npm**
- **Python** 3.11+
- **Icarus Verilog** (`iverilog` and `vvp`):
  - **Linux / WSL2 Ubuntu**: `sudo apt-get update && sudo apt-get install -y iverilog`
  - **Windows**: Install native Icarus Verilog for Windows OR install `iverilog` inside WSL2 Ubuntu (automatically supported via `SIMULATOR_MODE=auto` or `SIMULATOR_MODE=wsl`).
  - **Docker**: Supported via `simulator/docker/Dockerfile.worker` and `docker-compose.yml`.

---

## Installation & Configuration

1. **Copy environment template**:
   ```bash
   cp .env.example .env
   ```
2. **Backend setup**:
   ```bash
   cd backend
   python -m venv .venv
   # Windows PowerShell: .\.venv\Scripts\Activate.ps1
   # Linux/WSL2: source .venv/bin/activate
   pip install -r requirements.txt
   ```
3. **Frontend setup**:
   ```bash
   cd frontend
   npm install
   ```
4. **Verify environment**:
   - Windows PowerShell: `.\scripts\check_env.ps1`
   - Linux/WSL2: `bash ./scripts/check_env.sh`

---

## Running Locally

### Option 1: Single Startup Script
- **Windows PowerShell**:
  ```powershell
  .\scripts\start_dev.ps1
  ```
- **Linux / WSL2**:
  ```bash
  bash ./scripts/start_dev.sh
  ```
Open `http://localhost:5173` (API docs at `http://127.0.0.1:8000/docs`).

### Option 2: Docker Compose
```bash
docker compose up --build
```
Open `http://localhost:8080`.

To build the optional isolated Docker simulation worker image:
```bash
docker compose --profile worker-image build sim-worker
```

### Option 3: All-in-One Open-Source Container (`Dockerfile` / Public Cloud)
Deploy the entire frontend + FastAPI backend + Icarus Verilog stack in a single port-`7860` container (ready for **Hugging Face Spaces**, **Render Blueprint**, **Coolify**, **Dokploy**, **Caddy Auto-HTTPS**, or standalone Docker):
```bash
docker run -d -p 7860:7860 -v vidora_data:/app/data ghcr.io/darshan2-crypto/vidora:latest
```
Or build directly from source:
```bash
docker build -t vidora-allinone .
docker run --rm -p 7860:7860 vidora-allinone
```
- **1-Click Render Blueprint**: Open `https://render.com/deploy?repo=https://github.com/darshan2-crypto/VIDORA` ([render.yaml](render.yaml))
- **Self-Hosted Auto-HTTPS (Open-Source Caddy)**: See `deploy/docker-compose.prod.yml` and [Open-Source Hosting Guide](docs/opensource_hosting.md).

### Option 4: Private Team Access via Tailscale VPN (Windows Host)
```bat
start-vidora.bat
```
Starts FastAPI cleanly on `127.0.0.1:8001` (loopback-only) and Vite on `0.0.0.0:5174`, printing your private `http://<tailscale-ip>:5174` team URL. Stop cleanly with `stop-vidora.bat`. See [Private Team Access Guide (Tailscale)](docs/tailscale_team_setup.md).

### Option 5: Instant Public HTTPS URL (Cloudflare Tunnel)
```bat
start-vidora-public.bat
```
Starts hardened production preview (`APP_ENV=production`, `0.0.0.0:5174` -> loopback `127.0.0.1:8001`) and opens a Cloudflare Quick Tunnel printing a live `https://<random>.trycloudflare.com` link. See [Public HTTPS via Cloudflare Tunnel](docs/cloudflare_tunnel_guide.md).

---

## Testing

### Backend Tests (`pytest`)
```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
### Frontend Unit & Component Tests (`Vitest`)
```bash
cd frontend
npm test
```
### Production Type Check & Build
```bash
cd frontend
npm run build
```
### End-to-End Integration Tests (`Playwright`)
```bash
cd frontend
npx playwright test --reporter=list
```

---

## Using VIDORA

- **RTL Playground**: Opens into a blank Verilog/SystemVerilog editor so you can write, compile, and simulate custom RTL immediately without selecting a template—or open/create saved projects, add extra files, format code, insert optional templates, click **Compile** or **Run Simulation**, click **Reset** to clear the active editor and session (or **Revert to Saved** on a saved project), review **Debug Assistant** hints, and inspect signals in the **Waveform Viewer**.
- **Circuit Designer**: Drag or click components onto the React Flow canvas, wire pins together, toggle binary input switches directly on nodes, click **Step Tick** or **Simulate Waveform**, generate **Truth Tables**, and export structural Verilog into the RTL Playground.
- **Learning Hub & Challenges**: Follow the 16 lessons in `/learn` and solve the 12 server-graded coding challenges in `/challenges`.

---

## Known Limitations

1. **SystemVerilog Support**: Icarus Verilog 12 (`-g2012`) supports `logic`, `always_comb`, `always_ff`, and basic `enum` types, but does not support full UVM, constrained randomization (`rand`/`constraint`), or full SystemVerilog Assertions (SVA).
2. **Visual Circuit Simulator Scope**: The visual simulator models combinational gates, MUX/Decoder/Encoder, DFFs, and 4-bit registers using discrete tick cycles; it does not simulate sub-nanosecond propagation delays or arbitrary behavioral Verilog.
3. **WSL2 / Native Fallback vs Docker**: On hosts without a running Docker daemon, `SIMULATOR_MODE=auto` falls back to native `iverilog` or WSL2 `Ubuntu` with temporary `/tmp` job directories, `timeout`, `ulimit`, and static forbidden-task checks. For multi-tenant untrusted production deployments, use `SIMULATOR_MODE=docker` with the non-root `--network none` worker image.

---

## Documentation Index

- [Architecture](docs/architecture.md)
- [Complete Project Technical PDF](docs/VIDORA_Complete_Project_Documentation.pdf)
- [Team Onboarding & Architecture Guide (PDF)](docs/VIDORA_Team_Onboarding_Guide.pdf)
- [Complete Repository Files Catalog (PDF)](docs/VIDORA_All_Files_Catalog.pdf)
- [Installation Guide](docs/installation.md)
- [API Reference](docs/api.md)
- [Database Schema](docs/database_schema.md)
- [User Guide](docs/user_guide.md)
- [Developer Guide](docs/developer_guide.md)
- [Deployment Guide](docs/deployment.md)
- [Open-Source Hosting (Docker All-in-One, GitHub, HF Spaces, Coolify, Dokploy)](docs/opensource_hosting.md)
- [Private Team Access (Tailscale VPN)](docs/tailscale_team_setup.md)
- [Public HTTPS (Cloudflare Tunnel)](docs/cloudflare_tunnel_guide.md)
- [Troubleshooting](docs/troubleshooting.md)

---

## Contributing & License

Contributions, issues, and feature requests are welcome via GitHub Pull Requests.

Released under the [MIT License](LICENSE).
