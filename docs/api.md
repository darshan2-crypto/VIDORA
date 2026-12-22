# VerilogTutor REST & WebSocket API Reference

Interactive OpenAPI documentation is served live at `http://127.0.0.1:8000/docs` (Swagger UI) and `http://127.0.0.1:8000/redoc`.

## System
- `GET /api/health` — Service health and detected simulator capabilities
- `GET /api/simulator/status` — Detailed `iverilog`/`vvp` mode, Host OS, available OS runtimes (`wsl`, `native`, `docker`), WSL distros, standards, and limitations
- `PUT /api/simulator/config` — Switch runtime simulator execution OS (`auto`, `wsl`, `native`, `docker`), WSL Linux distro, or binary paths

## Authentication & Users
- `POST /api/auth/register` — Register user, returns JWT bearer token
- `POST /api/auth/login` — Authenticate by username or email
- `POST /api/auth/logout` — Sign out acknowledgment
- `POST /api/auth/recover-request` — Generate password recovery token
- `POST /api/auth/recover-reset` — Reset password using recovery token
- `GET /api/auth/me` — Current authenticated (or local-dev) user
- `GET /api/users/profile`, `PUT /api/users/profile` — User profile CRUD
- `GET /api/users/settings`, `PUT /api/users/settings` — Editor & IDE preferences
- `GET /api/users/dashboard` — Real DB metrics, recent projects, simulations, activity

## Projects & Files
- `GET /api/templates` — Built-in Verilog templates
- `POST /api/projects`, `GET /api/projects`, `GET /api/projects/{id}`, `PUT /api/projects/{id}`, `DELETE /api/projects/{id}`
- `POST /api/projects/{id}/duplicate` — Clone project & files
- `GET /api/projects/{id}/export` — Download `.zip` project archive
- `POST /api/projects/import` — Import `.zip` or `.json` project archive
- `POST /api/projects/{id}/files`, `GET /api/projects/{id}/files`, `PUT /api/projects/{id}/files/{file_id}`, `DELETE /api/projects/{id}/files/{file_id}`

## HDL Simulation & Debugging
- `POST /api/simulations/compile` — Compile Verilog/SV files with `iverilog` (accepts optional `client_sim_id`)
- `POST /api/simulations/run` — Compile, execute `vvp`, extract & parse VCD waveform (accepts optional `client_sim_id`)
- `GET /api/simulations`, `GET /api/simulations/{id}` — Simulation history & details (supports `project_id`, `limit`, `offset`)
- `GET /api/simulations/{id}/waveform` — Parsed JSON waveform (`?raw=true` downloads `.vcd`)
- `POST /api/simulations/{id}/cancel` — Terminate running simulation process by numeric DB ID or `client_sim_id`
- `POST /api/debug/analyze` — Run compiler diagnostic & RTL lint analyzer
- `GET /api/ai/status` — Inspect local Ollama models, configured AI provider, and built-in RTL engine capabilities
- `GET /api/ai/training`, `POST /api/ai/training`, `DELETE /api/ai/training/{item_id}` — List, add, and delete user-trained custom AI Q&A / RTL rules
- `POST /api/ai/test` — Test connectivity against configured AI provider (`ollama`, `gemini`, `groq`, `openai`, `openrouter`, `deepseek`, custom URL, or `builtin`)
- `POST /api/debug/assist` — Scoped AI / offline RTL Debug Assistant (`assist_mode`: `debug`, `explain`, `testbench`, `waveform`, `socratic`, `optimize`, `general`; runs live compiler checks, reads project context/waveform/history, and restricts code edits strictly to `target_file_path`)
- `WS /ws/simulations/{id}` — Live simulation status stream (authenticate via `?token=<jwt>` when not in local-dev mode)

## Visual Circuits
- `POST /api/circuits/validate` — Validate connections, multi-drivers, and cycles
- `POST /api/circuits/simulate` — Multi-tick graph simulation emitting `WaveformData`
- `POST /api/circuits/export-verilog` — Export structural/behavioral Verilog RTL

## Learning & Challenges
- `GET /api/lessons`, `GET /api/lessons/{id}`, `POST /api/lessons/{id}/progress`
- `POST /api/lessons/{id}/assist` — AI / built-in offline RTL Tutor answering conceptual doubts in the active module
- `GET /api/challenges`, `GET /api/challenges/{id}` (private testbenches hidden; includes examples, constraints, hints, editorial, sample testbench, bookmarks, notes, related problems, daily pick & streak)
- `POST /api/challenges/{id}/bookmark` — Toggle problem bookmark/star
- `PUT /api/challenges/{id}/note` — Save persistent per-problem notes
- `POST /api/challenges/{id}/run` — Smoke/custom testbench or structured vector case execution producing case diffs, console output & VCD waveform without creating a graded submission
- `POST /api/challenges/{id}/submit` — Server-side Icarus Verilog evaluation against private testbench with structural RTL complexity metrics (`rtlMetrics`)
- `GET /api/challenges/submissions/me` — Authenticated user's challenge submissions across all challenges (includes `hasWaveform`)
- `POST /api/notes/pdf`, `GET /api/notes/pdf/{att_id}`, `DELETE /api/notes/pdf/{att_id}` — Upload (up to 10 MB, with automatic metadata & text extraction), retrieve, or delete owner-scoped PDF note attachments
- `POST /api/notes/export-pdf` — Export structured Study Notes, snippets, and revision scratchpads as a downloadable `.pdf`
- `GET /api/challenges/{id}/submissions` — Submission history for a challenge with saved submission snapshots and `hasWaveform`
- `GET /api/challenges/submissions/{submission_id}/waveform` — Parsed JSON waveform for a past challenge submission (`?raw=true` downloads `.vcd`)
