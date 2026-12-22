# Troubleshooting

## 1. "Icarus Verilog (iverilog/vvp) was not found"
- **Windows**: Verify `wsl -d Ubuntu -- which iverilog vvp` works, or install native Icarus Verilog and set `IVERILOG_PATH` / `VVP_PATH` in `.env`.
- **Linux**: Run `sudo apt-get install -y iverilog`.

## 2. Simulation Hits Timeout
- Ensure your testbench includes `$finish;` so free-running `always #5 clk = ~clk;` oscillators terminate.
- Adjust `SIM_TIMEOUT_SECONDS` in `.env` if simulating long testbenches.

## 3. Waveform Viewer Shows "No Waveform Data Loaded"
- Ensure your testbench includes:
  ```verilog
  initial begin
      $dumpfile("dump.vcd");
      $dumpvars(0, tb_top);
  end
  ```
- Confirm `Top Module` in the left explorer matches your testbench module name.

## 4. PowerShell Script Execution Policy on Windows
If `npm` fails due to `npm.ps1` execution policy, invoke `npm.cmd` (or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`).
