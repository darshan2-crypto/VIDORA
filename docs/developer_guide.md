# Developer Guide

## Monorepo Layout
- `frontend/src/engines/visual/`: Pure TypeScript 4-state digital circuit simulator & truth-table generator
- `frontend/src/engines/waveform/`: Client-side IEEE 1364 VCD parser
- `frontend/src/components/waveform/`: Reusable SVG WaveformViewer
- `backend/app/sandbox/runner.py`: Isolated Icarus Verilog execution across `docker`, `native`, and `wsl` modes
- `backend/app/services/debug_assistant.py`: Compiler error & RTL lint rules
- `content/challenges/`: Private server-side Verilog testbenches (`tb_*.v`)

## Adding a New Coding Challenge
1. Create a private testbench `content/challenges/tb_XX_name.v` emitting `VT_CASE|<id>|<label>|PASS` or `FAIL` and dumping `dump.vcd`.
2. Add the challenge entry to `CHALLENGES_DATA` in `backend/app/services/seed_data.py`.
3. Add an integration test verifying both failing and passing submissions in `backend/tests/`.
