# VIDORA User Guide

1. **Dashboard & Projects**: Start on `/dashboard` or `/projects` to create a blank RTL project, pick one of the 8 optional Verilog templates, or create a Visual Circuit project. You can rename, duplicate, export as `.zip`, or import archives anytime.
2. **RTL Playground (`/playground`)**:
   - Opens into a clean blank RTL workspace (`main.v`) so you can immediately write, format, compile, and simulate custom Verilog without choosing a template—or open any saved project from the selector.
   - Use the left File Explorer to add blank `.v` / `.sv` files, rename or delete files, or insert optional template files.
   - Edit code in the Monaco editor (`Ctrl+S` saves saved projects or prompts to save a blank workspace as a project; autosave runs only on saved non-reset buffers).
   - Click **Reset** to clear the active editor content, console, diagnostics, and waveform session (`"Editor cleared successfully."`); use **Revert to Saved** on a saved project to explicitly reload the saved code, or **Reset Sim** to clear simulation outputs only.
   - Choose `Verilog-2005` or `SystemVerilog (-g2012)` and verify `Top Module`.
   - Click **Compile** to check syntax/elaboration, or **Run Simulation** to execute your testbench and load `dump.vcd` into the Waveform Viewer.
   - Open the **Debug Assistant** tab to read explanations of compiler errors and RTL lint tips (click `file:line` to jump straight to that line).
3. **Visual Circuit Designer (`/circuit`)**:
   - Add gates, inputs, clocks, LEDs, D Flip-Flops, 4-bit Registers, MUX, Decoder, or Encoder nodes from the left palette.
   - Click binary switches directly on the canvas to toggle `0`/`1`.
   - Inspect live wire states, step clock ticks, generate combinational **Truth Tables**, view **Waveforms**, and export structural Verilog into the RTL Playground.
4. **FSM Visualizer (`/fsm`)**:
   - Add/edit states, configure reset state, define transitions and Moore/Mealy outputs, step a binary input stream, and open the generated RTL directly in the playground.
5. **Learning Hub & Challenges (`/learn`, `/challenges`)**:
   - Study all 16 lessons, answer concept checks, and submit RTL solutions to the 12 automated challenges evaluated by real Icarus Verilog testbenches.
   - Ask the docked **AI Doubt-Clearing Tutor** using **Offline AI**, **Gemini**, **DeepSeek**, or **ChatGPT**, use **Train AI** to teach custom Q&A rules, and click **+ Save to Notes** to capture explanations.
   - Manage personal revision notes under **Study Notes** and Challenge **Notes** (`+ Add Note`, **`+ Add PDF`** upload/text extraction/in-app preview/download, and **Export PDF**).
