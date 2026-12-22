# Database Schema & Migrations

VerilogTutor uses SQLAlchemy 2.0 ORM (`backend/app/models/entities.py`) and Alembic migrations (`database/migrations/`).

## Tables
- `users`: Account identity, hashed passwords (PBKDF2-HMAC-SHA256 + per-user salt), `is_local_dev` flag
- `profiles`: Display name, bio, institution, skill level (`1:1` with `users`)
- `user_settings`: Monaco theme, font size, autosave toggle/interval, tab size, default HDL standard
- `projects`: Owned RTL, visual circuit, or learning projects (`user_id` FK + index)
- `project_files`: Source code / circuit JSON files (`project_id` FK, unique `(project_id, path)`)
- `simulations`: Simulation execution metadata and status
- `simulation_results`: Compiler/sim stdout/stderr, diagnostics JSON, VCD storage key, duration
- `lessons`: 16 seeded Verilog/SystemVerilog curriculum modules
- `learning_progress`: Per-user lesson status, quiz score, and notes (`unique(user_id, lesson_id)`)
- `challenges`: 12 coding challenges with server-side `private_testbench_path`
- `challenge_submissions`: Evaluated submission code, pass/fail breakdown, score, and VCD artifact key
- `password_reset_tokens`: Expiring hashed password recovery tokens

## Running Migrations (PostgreSQL or SQLite)
```bash
cd backend
python -m alembic upgrade head
```
