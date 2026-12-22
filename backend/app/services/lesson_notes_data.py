"""Detailed structured engineering study notes for all 16 Learning Hub curriculum modules."""

from __future__ import annotations

from typing import Dict, Any

DETAILED_STUDY_NOTES: Dict[str, Dict[str, Any]] = {
    "intro-digital-design": {
        "title": "Digital Logic Foundations & 4-State Simulation Notes",
        "summary_bullets": [
            "4-State Values: '0' (logic low / GND), '1' (logic high / VDD), 'X' (unknown / uninitialized flop or driver contention), and 'Z' (high-impedance / disconnected tri-state buffer).",
            "Combinational vs Sequential: Combinational circuits have no memory—outputs depend purely on current inputs (MUX, adder, decoder). Sequential circuits hold state across clock edges (D flip-flop, register, counter, FSM).",
            "Synchronous Timing Constraint: T_clk >= T_clk_to_Q + T_comb_max + T_setup (setup requirement) and T_clk_to_Q_min + T_comb_min >= T_hold (hold requirement).",
            "Equality Operators: '==' propagates X if either side contains X/Z; use '===' / '!==' in testbenches to catch uninitialized signals loudly.",
        ],
        "table_headers": ["State / Comparison", "Simulation Meaning", "Common Hardware Cause", "Testbench Check"],
        "table_rows": [
            ["1'b0 / 1'b1", "Driven LOW / HIGH", "Valid gate or pull driver", "a == 1'b1 or a === 1'b1"],
            ["1'bx (Unknown)", "Undefined or contested", "FF before reset or 2 conflicting drivers", "if (out === 1'bx) $display(\"ERR\");"],
            ["1'bz (High-Z)", "Floating / open net", "Disabled tri-state or undriven wire", "assign bus = oe ? data : 8'bz;"],
        ],
        "design_checklist": [
            "Always drive reset cleanly before sampling sequential outputs.",
            "Keep purely combinational outputs free of feedback loops.",
            "Separate active datapath logic from clock distribution (no gated clocks in basic RTL).",
        ],
        "annotated_template": (
            "`timescale 1ns/1ps\n"
            "module sync_vs_comb (\n"
            "    input  wire clk,\n"
            "    input  wire rst_n,   // Active-low reset clears X state\n"
            "    input  wire a, b,\n"
            "    output wire comb_y,  // Immediate Boolean evaluation\n"
            "    output reg  seq_q    // Updates strictly on posedge clk\n"
            ");\n"
            "    assign comb_y = a ^ b;\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n) seq_q <= 1'b0;\n"
            "        else        seq_q <= comb_y;\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "intro-hdl": {
        "title": "Concurrency, RTL Abstraction & Simulation vs Synthesis Notes",
        "summary_bullets": [
            "Parallel Hardware Execution: Separate 'assign' statements, module instances, and 'always' blocks execute concurrently whenever sensitivity events trigger—line order between blocks does not matter.",
            "Procedural Sequential Order: Inside a single 'always' or 'initial' block, statements run top-to-bottom at that timestamp.",
            "Synthesizable RTL vs Testbench: Synthesis maps 'assign', 'always @(*)', and 'always @(posedge clk)' to silicon gates and flip-flops. Delays (#5), 'initial' stimulus, and '$display' are simulation-only.",
            "Event Queue Basics: Active region evaluates RHS & blocking '='; Non-blocking Update (NBA) region commits '<=' values after active evaluations finish.",
        ],
        "table_headers": ["Construct", "Synthesizable?", "Simulation Role", "Where Allowed"],
        "table_rows": [
            ["assign y = a & b;", "Yes (gates/LUTs)", "Continuous net driver", "Design RTL module"],
            ["always @(posedge clk)", "Yes (flip-flops)", "Clocked register update", "Design RTL module"],
            ["always @(*)", "Yes (comb gates)", "Combinational procedural logic", "Design RTL module"],
            ["initial / #10 / $finish", "No (ignored/rejected)", "Waveform stimulus & termination", "Testbench (tb_*.v) only"],
        ],
        "design_checklist": [
            "Never put '#delay' statements inside synthesizable DUT logic.",
            "Do not use 'initial begin' to model ASIC flip-flop resets—implement explicit 'rst'/'rst_n' logic.",
            "Think in terms of hardware multiplexers, comparators, and flip-flops—not CPU control loops.",
        ],
        "annotated_template": (
            "module concurrent_blocks (\n"
            "    input  wire a, b, sel,\n"
            "    output wire mux_out\n"
            ");\n"
            "    wire path0 = a & b;\n"
            "    wire path1 = a | b;\n"
            "    assign mux_out = sel ? path1 : path0;\n"
            "endmodule\n"
        ),
    },
    "verilog-syntax": {
        "title": "Module Headers, Number Literals & Named Instantiation Notes",
        "summary_bullets": [
            "ANSI-C Port Lists (Verilog-2001/2005): Separate ports with commas ',', NEVER semicolons ';', and omit trailing comma before the closing ');'.",
            "Literal Format: <width>'<radix><digits> (radices: 'b binary, 'o octal, 'd decimal, 'h hex; insert 's' like 8'shFF for signed literals; '_' allowed for readability).",
            "Parameters vs Localparams: Use 'parameter' for user-overridable widths/depths via '#(.WIDTH(16))', and 'localparam' for private constants such as FSM state codes.",
            "Named Port Association: Always instantiate submodules using '.port(wire_name)' so port reordering never silently miswires hardware.",
        ],
        "table_headers": ["Literal / Syntax", "Bit Width", "Numeric Value", "Rule / Caution"],
        "table_rows": [
            ["4'b1010", "4 bits", "10 (0xA)", "Strict 4-bit unsigned binary"],
            ["8'hA5", "8 bits", "165 (1010_0101)", "Each hex digit = 4 bits; oversized truncates MSBs"],
            ["8'shFE", "8 bits (signed)", "-2 (two's comp)", "Use 's' radix prefix for signed comparison"],
            ["-8'd5 vs -8'sd5", "Signedness differs!", "Depends on signed keyword", "Keep signs on explicit 'signed' signals"],
        ],
        "design_checklist": [
            "Keep `timescale 1ns/1ps consistent across every .v/.sv file in a project.",
            "Never place a comma after the last port inside 'module m(...);' or instantiation 'dut(...);'.",
            "End every module cleanly with 'endmodule' (with NO semicolon after 'endmodule').",
        ],
        "annotated_template": (
            "`timescale 1ns/1ps\n"
            "module adder_param #(\n"
            "    parameter integer WIDTH = 8\n"
            ") (\n"
            "    input  wire [WIDTH-1:0] a,\n"
            "    input  wire [WIDTH-1:0] b,\n"
            "    output wire [WIDTH:0]   sum  // Extra bit preserves carry-out\n"
            ");\n"
            "    localparam integer MAX_VAL = (1 << WIDTH) - 1;\n"
            "    assign sum = a + b;\n"
            "endmodule\n"
        ),
    },
    "data-types": {
        "title": "wire vs reg, Signed Vectors & Arrays Study Notes",
        "summary_bullets": [
            "Golden Rule: 'wire' is driven continuously ('assign', module instance output port, gate primitive). 'reg' is assigned procedurally inside 'always' or 'initial' blocks.",
            "Key Misconception: 'reg' inside 'always @(*)' synthesizes to COMBINATIONAL logic gates, NOT a flip-flop—only 'posedge'/'negedge' clocking infers flip-flops.",
            "Signed vs Unsigned Arithmetic: Vectors default to unsigned! Comparisons like 'if (temp < -5)' ALWAYS evaluate false unless 'temp' is declared 'signed' (e.g., 'input wire signed [7:0] temp').",
            "Mixed Sign Expression Trap: In Verilog, if ANY operand in a binary expression is unsigned, the ENTIRE operation becomes unsigned—declare all participants 'signed' or wrap with '$signed(...)'.",
        ],
        "table_headers": ["Type / Keyword", "Assigned Inside", "Hardware Inferred", "Negative Numbers"],
        "table_rows": [
            ["wire [7:0]", "assign / module output", "Physical wire / comb driver", "Unsigned unless 'wire signed'"],
            ["reg [7:0]", "always @(*) block", "Combinational gates (watch latches!)", "Unsigned unless 'reg signed'"],
            ["reg [7:0]", "always @(posedge clk)", "D Flip-Flops (8 bits)", "Use 'reg signed [7:0]' for <0 checks"],
            ["integer i", "for-loops / testbench", "32-bit signed loop counter", "Signed by default (safe for i >= 0 loops)"],
        ],
        "design_checklist": [
            "Never connect a DUT 'output' port to a testbench 'reg'—DUT outputs must connect to testbench 'wire'.",
            "Always declare signals compared against negative values (< 0, < -5) with 'signed'.",
            "Never use an unsigned 'reg [2:0] i' in 'for (i = 7; i >= 0; i = i - 1)' (i >= 0 is always true and loops forever!).",
        ],
        "annotated_template": (
            "module signed_threshold (\n"
            "    input  wire signed [7:0] temp_c,\n"
            "    output reg               freeze_alarm\n"
            ");\n"
            "    always @(*) begin\n"
            "        if (temp_c <= -8'sd5) freeze_alarm = 1'b1;\n"
            "        else                  freeze_alarm = 1'b0;\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "operators": {
        "title": "Verilog Operators, Precedence & Sign Trap Notes",
        "summary_bullets": [
            "Bitwise (&, |, ^, ~) vs Logical (&&, ||, !): Bitwise operates per-bit across N-bit vectors; logical treats nonzero vectors as 1-bit true (use &&, || inside 'if' conditions!).",
            "Reduction Operators (&v, |v, ^v): Unary operators collapsing an N-bit vector to 1 bit—e.g., '^data' computes even parity and '|err_bus' checks if any error bit is high.",
            "Shift Operators: Logical '<<' / '>>' always shift in zeros; Arithmetic '<<<' / '>>>' on a 'signed' operand replicates the MSB sign bit during right shifts!",
            "Operator Typos That Break Code: '=<' is invalid (use '<='), '=>' is invalid outside specify blocks (use '>='), '=!' is invalid (use '!='), and single '=' inside 'if (a = b)' assigns instead of comparing ('==').",
        ],
        "table_headers": ["Operator Pair", "Width Result", "Example", "Common Mistake"],
        "table_rows": [
            ["~x vs !x", "Width(x) vs 1 bit", "~4'b1010 == 4'b0101; !4'b1010 == 1'b0", "Using '!' to invert multi-bit bus"],
            ["a & b vs a && b", "Width(a,b) vs 1 bit", "4'b1100 & 4'b1010 = 4'b1000", "Using '&' on multi-bit scalars in 'if'"],
            ["{a, b} / {4{c}}", "Sum of widths", "{4'hA, 4'h5} == 8'hA5", "Forgetting unsized literals inside {} breaks width"],
            ["sel ? x : y", "Max(Width(x,y))", "assign out = en ? in : 8'b0;", "Unmatched branch widths truncate silently"],
        ],
        "design_checklist": [
            "Use '===' when testing against X or Z in testbenches.",
            "Wrap expressions with explicit parentheses whenever mixing &, |, ==, and shifts.",
            "Ensure operands to arithmetic right shift '>>>' are declared 'signed'.",
        ],
        "annotated_template": (
            "module alu_ops (\n"
            "    input  wire signed [7:0] a, b,\n"
            "    input  wire        [1:0] op,\n"
            "    output reg  signed [7:0] y,\n"
            "    output wire              parity\n"
            ");\n"
            "    assign parity = ^a; // Unary XOR reduction\n"
            "    always @(*) begin\n"
            "        case (op)\n"
            "            2'b00: y = a + b;\n"
            "            2'b01: y = a - b;\n"
            "            2'b10: y = a >>> 1; // Arithmetic sign-preserving shift\n"
            "            default: y = a & b;\n"
            "        endcase\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "combinational-logic": {
        "title": "Combinational RTL, Blocking '=' & Latch Prevention Notes",
        "summary_bullets": [
            "Blocking '=' Rule: Always use blocking '=' (never '<=') inside 'always @(*)' combinational blocks so downstream statements see updated intermediate values immediately.",
            "Complete Sensitivity List: Use 'always @(*)' (Verilog-2001/2005) or 'always_comb' (SystemVerilog) so every RHS signal is automatically monitored.",
            "Latch Inference Bug: If ANY branch of an 'if/else' or 'case' statement leaves an output variable unassigned, synthesis creates a transparent D-latch instead of pure gates!",
            "Clean Latch Prevention Pattern: Assign safe default values at the very top of 'always @(*)' (right before 'if'/'case') AND always include a 'default:' branch inside 'case'.",
        ],
        "table_headers": ["Pattern", "Synthesized Hardware", "Simulation Risk", "Best Fix"],
        "table_rows": [
            ["always @(*) y = 0; if(en) y = d;", "Pure 2:1 combinational mux", "None (all paths drive y)", "Recommended default-before-if"],
            ["always @(*) if(en) y = d;", "Transparent Level-Sensitive Latch", "Glitch sensitive; STA warnings", "Add 'else y = 1'b0;' or pre-assign y=0"],
            ["always @(sel) ... missing in0", "Latch or stale sim mismatch", "Sim ignores in0 changes", "Replace @(sel) with @(*)"],
            ["always @(*) q <= d;", "Simulation order race", "Lint warning / wrong order", "Change '<=' to '=' inside @(*)"],
        ],
        "design_checklist": [
            "Every variable assigned inside 'always @(*)' must be assigned on EVERY control path.",
            "Always put a 'default:' clause inside every combinational 'case'/'casez' statement.",
            "Prefer continuous 'assign' for single-line Boolean/ternary equations.",
        ],
        "annotated_template": (
            "module priority_enc_4to2 (\n"
            "    input  wire [3:0] req,\n"
            "    output reg  [1:0] code,\n"
            "    output reg        valid\n"
            ");\n"
            "    always @(*) begin\n"
            "        // Pre-assign defaults guarantee zero inferred latches\n"
            "        code  = 2'b00;\n"
            "        valid = 1'b0;\n"
            "        casez (req)\n"
            "            4'b1???: begin code = 2'd3; valid = 1'b1; end\n"
            "            4'b01??: begin code = 2'd2; valid = 1'b1; end\n"
            "            4'b001?: begin code = 2'd1; valid = 1'b1; end\n"
            "            4'b0001: begin code = 2'd0; valid = 1'b1; end\n"
            "            default: begin code = 2'd0; valid = 1'b0; end\n"
            "        endcase\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "sequential-logic": {
        "title": "Edge-Triggered Flip-Flops, Resets & Non-Blocking '<=' Notes",
        "summary_bullets": [
            "Non-Blocking '<=' Rule: Inside clocked 'always @(posedge clk)', always use '<='. Every flop samples its RHS inputs BEFORE updating Q outputs, eliminating simulation race conditions.",
            "Synchronous vs Asynchronous Reset: Synchronous ('always @(posedge clk)') checks reset only on clock edges (cleaner timing closure). Asynchronous ('always @(posedge clk or negedge rst_n)') resets immediately even if the clock is stopped.",
            "Incomplete Sensitivity Error: Never put non-reset data signals in a clocked sensitivity list (e.g., only clock + async reset allowed).",
            "Single-Driver Rule: Never assign the same 'reg' from two different 'always' blocks (creates multi-driver contention X!).",
        ],
        "table_headers": ["Reset Style", "Always Header", "Reset Timing", "Tradeoff"],
        "table_rows": [
            ["Synchronous Active-High", "always @(posedge clk)", "Active on next posedge clk", "No async recovery glitch; clock must toggle"],
            ["Asynchronous Active-Low", "always @(posedge clk or negedge rst_n)", "Immediate on rst_n falling edge", "Works without clock; deassertion must be synchronized"],
            ["Clock Enable DFF", "if (en) q <= d;", "Retains q cleanly via mux feedback", "Preferred over clock gating (no skew bugs)"],
        ],
        "design_checklist": [
            "Use '<=' exclusively inside edge-triggered always blocks (except local integer loop counters).",
            "Reset every control/state register cleanly inside 'if (!rst_n)' or 'if (rst)'.",
            "Never drive clock enables by ANDing 'clk & en' (clock gating hazard in RTL/FPGA); use 'if (en)' instead.",
        ],
        "annotated_template": (
            "module dff_sync_async_ref (\n"
            "    input  wire clk, rst_n, en, d,\n"
            "    output reg  q\n"
            ");\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n)  q <= 1'b0;\n"
            "        else if (en) q <= d;\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "registers": {
        "title": "Multi-Bit Registers, Load Enable & Edge Detection Notes",
        "summary_bullets": [
            "Register Retain Semantics: Because flip-flops naturally hold Q across clocks, omitting 'else q <= q;' inside 'always @(posedge clk)' does NOT infer a latch—it cleanly builds a D-FF with enable mux!",
            "Priority Hierarchy: Place Reset highest ('if (rst)'), followed by Synchronous Clear/Load ('else if (clr)', 'else if (load)'), and normal datapath update last.",
            "Edge Detector Pattern: Delay signal by 1 clock (`sig_d <= sig;`), then compute rising edge `posedge_pulse = sig & ~sig_d` or falling edge `negedge_pulse = ~sig & sig_d`.",
            "2-FF Synchronizer: Cross slow external inputs cleanly with `s1 <= async_in; s2 <= s1;` to reduce metastability risk.",
        ],
        "table_headers": ["Control Pattern", "Verilog Implementation", "Priority Order"],
        "table_rows": [
            ["Reset + Load + Hold", "if (rst) q<=0; else if (load) q<=d;", "rst > load > hold"],
            ["Rising Edge Detector", "d_prev <= sig; assign rise = sig & ~d_prev;", "1-cycle pulse output"],
            ["Byte-Enable Register", "if (be[0]) q[7:0] <= d[7:0];", "Per-byte independent clock enable"],
        ],
        "design_checklist": [
            "Match reset constant bit width (`q <= {WIDTH{1'b0}};` or `8'd0`).",
            "Keep pipeline/synchronizer flip-flops purely edge-triggered with `<='.",
            "Never generate combinational glitches inside edge-detector inputs without registering.",
        ],
        "annotated_template": (
            "module reg_with_edge_det #(\n"
            "    parameter WIDTH = 8\n"
            ") (\n"
            "    input  wire             clk, rst_n, load,\n"
            "    input  wire [WIDTH-1:0] din,\n"
            "    output reg  [WIDTH-1:0] q,\n"
            "    output wire             load_pulse\n"
            ");\n"
            "    reg load_d;\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n) begin\n"
            "            q      <= {WIDTH{1'b0}};\n"
            "            load_d <= 1'b0;\n"
            "        end else begin\n"
            "            load_d <= load;\n"
            "            if (load) q <= din;\n"
            "        end\n"
            "    end\n"
            "    assign load_pulse = load & ~load_d;\n"
            "endmodule\n"
        ),
    },
    "counters": {
        "title": "Binary, Up/Down, Modulo-N & Clock Divider Counters Notes",
        "summary_bullets": [
            "Binary Roll-Over: An N-bit unsigned register counts `0` to `2^N - 1` cleanly (`count <= count + 1'b1;` wraps automatically modulo `2^N`).",
            "Modulo-N Counters: For non-power-of-two limits (e.g., mod-10 BCD counter `0..9`), compare explicitly `if (count == MAX-1) count <= 0;` and avoid resetting via `clk` division!",
            "Width Sizing: `WIDTH = $clog2(MAX_COUNT)` guarantees enough flip-flops to represent `0 .. MAX_COUNT - 1` cleanly.",
            "Clock Enable Tick vs Divided Clock: In FPGAs/ASICs, NEVER feed a flip-flop counter bit directly into another flop's `clk` pin—output a 1-cycle synchronous `tick_en` strobe instead!",
        ],
        "table_headers": ["Counter Type", "Terminal Condition", "FPGA/ASIC Rule"],
        "table_rows": [
            ["Binary 4-bit", "Wraps 4'd15 -> 4'd0 automatically", "Match constant width (4'd1)"],
            ["Mod-10 (0..9)", "if (cnt == 4'd9) cnt <= 4'd0;", "Output tick = (en && cnt == 4'd9)"],
            ["Up/Down", "up ? cnt + 4'd1 : cnt - 4'd1", "Guard saturation vs wrap explicitly"],
        ],
        "design_checklist": [
            "Check wrap-around from max value back to 0 and underflow from 0 back to max in your testbench.",
            "Ensure synchronous `en` freezes `count` while enabled == 0.",
            "Generate baud/timer pulses as single-cycle enable flags (`tick`) rather than derived ripple clocks.",
        ],
        "annotated_template": (
            "module mod_counter #(\n"
            "    parameter MOD = 10\n"
            ") (\n"
            "    input  wire                   clk, rst_n, en,\n"
            "    output reg  [$clog2(MOD)-1:0] count,\n"
            "    output wire                   tc\n"
            ");\n"
            "    assign tc = en && (count == MOD - 1);\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n)    count <= 0;\n"
            "        else if (en)   count <= (count == MOD - 1) ? 0 : count + 1'b1;\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "shift-registers": {
        "title": "Shift Registers (SISO, SIPO, PISO) & Concatenation Notes",
        "summary_bullets": [
            "Concatenation Idiom: Left-shift `q <= {q[N-2:0], sin};` pushes `sin` into LSB (`q[0]`) and shifts MSB (`q[N-1]`) out; Right-shift `q <= {sin, q[N-1:1]};` shifts into MSB.",
            "Non-Blocking Advantage: Because every bit uses `<=` simultaneously inside `always @(posedge clk)`, no intermediate temporary wire is needed—each flip-flop captures its neighbor's pre-edge state!",
            "Parallel-Load Shift (PISO): Combine `load` (`q <= pdata;`) with `shift_en` (`q <= {q[N-2:0], 1'b0};`) for SPI/UART serializers.",
            "Linear Feedback Shift Register (LFSR): Feed XOR taps back into serial input (`{q[N-2:0], q[3] ^ q[2]}`) for pseudo-random sequence generators (seed != 0!).",
        ],
        "table_headers": ["Topology", "Inputs -> Outputs", "Concatenation Equation"],
        "table_rows": [
            ["SISO Left", "1-bit in -> 1-bit out", "q <= {q[N-2:0], sin}; assign sout = q[N-1];"],
            ["SIPO", "1-bit in -> N-bit parallel", "q <= {q[N-2:0], sin}; // parallel out = q"],
            ["PISO", "N-bit load -> 1-bit serial", "if (load) q <= d; else q <= {q[N-2:0], 1'b0};"],
            ["Barrel / Rotate", "Multi-bit shift in 1 cycle", "q <= {q[N-2:0], q[N-1]}; // circular"],
        ],
        "design_checklist": [
            "Verify bit endianness (MSB-first vs LSB-first) before connecting SPI/UART testbenches.",
            "Reset shift registers cleanly so stale bits don't corrupt the first serial frame.",
            "Never use blocking '=' when shifting bit-by-bit inside a `for` loop on flip-flops—use `<=` or vector concatenation.",
        ],
        "annotated_template": (
            "module piso_shift #(\n"
            "    parameter WIDTH = 8\n"
            ") (\n"
            "    input  wire             clk, rst_n, load, shift_en,\n"
            "    input  wire [WIDTH-1:0] pdata,\n"
            "    output wire             sout\n"
            ");\n"
            "    reg [WIDTH-1:0] shreg;\n"
            "    assign sout = shreg[WIDTH-1]; // MSB-first serial output\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n)        shreg <= {WIDTH{1'b0}};\n"
            "        else if (load)     shreg <= pdata;\n"
            "        else if (shift_en) shreg <= {shreg[WIDTH-2:0], 1'b0};\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "finite-state-machines": {
        "title": "Moore & Mealy FSM Design (2-Always / 3-Always) Study Notes",
        "summary_bullets": [
            "Moore vs Mealy: Moore outputs depend strictly on present 'state' (synchronous, glitch-free, 1-cycle latency). Mealy outputs depend on 'state' AND current inputs (reacts in same clock cycle, requires careful combinational timing).",
            "2-Always Clean Style: Block 1 (`always @(posedge clk)`) updates ONLY `state <= next_state`. Block 2 (`always @(*)`) pre-assigns defaults (`next_state = state; out = 0;`) and sets next transitions via `case (state)`.",
            "State Encodings: Binary (`localparam S0=2'd0`, compact), One-Hot (`4'b0001, 4'b0010, ...`, fast LUT decode on FPGAs), Gray (1-bit transitions across adjacent states).",
            "Always Include `default:` in FSM `case`: Forces illegal/X states cleanly back to `IDLE` so cosmic upsets or startup glitches recover cleanly!",
        ],
        "table_headers": ["Feature", "Moore Machine", "Mealy Machine"],
        "table_rows": [
            ["Output Dependency", "Current state only", "Current state + current inputs"],
            ["Latency to Input Change", "Appears next clock cycle", "Same cycle (combinational path)"],
            ["Glitch Immunity", "High (clean after state FF)", "Can glitch if async input changes mid-cycle"],
            ["State Count", "May need 1 extra state for detected output", "Often 1 fewer state than Moore"],
        ],
        "design_checklist": [
            "Always initialize `next_state = state;` and default outputs right at the top of combinational `always @(*)`.",
            "Keep `case (state)` exhaustive with `default: next_state = IDLE;`.",
            "Test overlapping vs non-overlapping sequences explicitly in FSM testbenches.",
        ],
        "annotated_template": (
            "module fsm_101_moore (\n"
            "    input  wire clk, rst_n, din,\n"
            "    output reg  detected\n"
            ");\n"
            "    localparam [1:0] IDLE = 2'd0, S1 = 2'd1, S10 = 2'd2, S101 = 2'd3;\n"
            "    reg [1:0] state, next_state;\n"
            "\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n) state <= IDLE;\n"
            "        else        state <= next_state;\n"
            "    end\n"
            "\n"
            "    always @(*) begin\n"
            "        next_state = state;\n"
            "        detected   = (state == S101);\n"
            "        case (state)\n"
            "            IDLE: next_state = din ? S1   : IDLE;\n"
            "            S1:   next_state = din ? S1   : S10;\n"
            "            S10:  next_state = din ? S101 : IDLE;\n"
            "            S101: next_state = din ? S1   : S10; // Overlapping reuse!\n"
            "            default: next_state = IDLE;\n"
            "        endcase\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "memories": {
        "title": "ROM, Single-Port & Dual-Port Block RAM Inference Notes",
        "summary_bullets": [
            "Memory Declaration: `reg [DATA_W-1:0] mem [0:DEPTH-1];` declares `DEPTH` addressable words of `DATA_W` bits each.",
            "Block RAM (BRAM) vs Distributed RAM: Synchronous registered reads (`always @(posedge clk) dout <= mem[raddr];`) infer dense FPGA Block RAM, whereas combinational async reads (`assign dout = mem[raddr];`) force LUT distributed RAM or FFs!",
            "Avoid Resetting Whole Memory Array: Putting `for (i=0; i<DEPTH; i=i+1) mem[i] <= 0;` inside `if (rst)` prevents BRAM inference and explodes into thousands of flip-flops.",
            "Read-During-Write Collision: Define write-first, read-first, or no-change ordering cleanly on same-address simultaneous access.",
        ],
        "table_headers": ["Memory Idiom", "Verilog Pattern", "Hardware Inferred"],
        "table_rows": [
            ["Sync Single-Port RAM", "always @(posedge clk) begin if(we) mem[addr]<=din; q<=mem[addr]; end", "Single-Port BRAM (read-first)"],
            ["Simple Dual-Port RAM", "Port A writes mem[waddr]; Port B reads dout <= mem[raddr]", "True Dual-Port / FIFO Memory"],
            ["ROM Initialization", "$readmemh(\"rom.hex\", mem); inside initial/case LUT", "Block ROM / Constant LUT"],
        ],
        "design_checklist": [
            "Do NOT reset `mem` word arrays in `always @(posedge clk)` if targeting BRAM.",
            "Register read outputs (`dout <= mem[raddr];`) for high Fmax Block RAM timing.",
            "Compute address width dynamically via `$clog2(DEPTH)`.",
        ],
        "annotated_template": (
            "module sync_dual_port_ram #(\n"
            "    parameter DATA_W = 8,\n"
            "    parameter DEPTH  = 16\n"
            ") (\n"
            "    input  wire                     clk, wr_en,\n"
            "    input  wire [$clog2(DEPTH)-1:0] waddr, raddr,\n"
            "    input  wire [DATA_W-1:0]        din,\n"
            "    output reg  [DATA_W-1:0]        dout\n"
            ");\n"
            "    reg [DATA_W-1:0] mem [0:DEPTH-1];\n"
            "    always @(posedge clk) begin\n"
            "        if (wr_en) mem[waddr] <= din;\n"
            "        dout <= mem[raddr]; // 1-cycle synchronous read\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "fifo-architecture": {
        "title": "Synchronous FIFO, Pointers, Full/Empty & Count Logic Notes",
        "summary_bullets": [
            "Circular Buffer Pointers: `wr_ptr` and `rd_ptr` advance modulo `DEPTH` on valid writes (`wr_en && !full`) and valid reads (`rd_en && !empty`).",
            "Full vs Empty Disambiguation: Both `full` and `empty` occur when `wr_ptr == rd_ptr`! Solve either by tracking `count` (`0..DEPTH`) OR using an extra MSB wrap bit on pointers (`[ADDR_W:0]`, empty when pointers equal, full when MSB differs and lower bits match).",
            "Simultaneous Write + Read (`do_write && do_read`): Memory updates BOTH pointers (`wr_ptr+1`, `rd_ptr+1`) while `count` remains unchanged!",
            "Overflow & Underflow Guards: Gate memory write on `!full` and read increment on `!empty` so invalid requests never corrupt stored data.",
        ],
        "table_headers": ["Condition", "Valid Actions", "Count Change", "Pointers"],
        "table_rows": [
            ["Reset (!rst_n)", "Clear state", "count <= 0", "wr_ptr <= 0, rd_ptr <= 0"],
            ["wr_en && !full && !(rd_en && !empty)", "Store mem[wr_ptr] <= din", "count <= count + 1", "wr_ptr <= wr_ptr + 1"],
            ["rd_en && !empty && !(wr_en && !full)", "Output dout <= mem[rd_ptr]", "count <= count - 1", "rd_ptr <= rd_ptr + 1"],
            ["wr_en && !full && rd_en && !empty", "Simultaneous Write + Read", "count <= count (unchanged)", "Both wr_ptr & rd_ptr + 1"],
        ],
        "design_checklist": [
            "Check `empty = (count == 0)` and `full = (count == DEPTH)` continuously via `assign`.",
            "Test writing `DEPTH+1` words (overflow ignored), reading until `empty`, and simultaneous write+read on the same cycle.",
            "In Power-of-2 depths, `wr_ptr + 1` wraps naturally without `% DEPTH` division hardware.",
        ],
        "annotated_template": (
            "module sync_fifo_ref #(\n"
            "    parameter DATA_W = 8, parameter DEPTH = 4\n"
            ") (\n"
            "    input  wire              clk, rst_n, wr_en, rd_en,\n"
            "    input  wire [DATA_W-1:0] din,\n"
            "    output reg  [DATA_W-1:0] dout,\n"
            "    output wire              full, empty\n"
            ");\n"
            "    localparam AW = $clog2(DEPTH);\n"
            "    reg [DATA_W-1:0] mem [0:DEPTH-1];\n"
            "    reg [AW-1:0]     wptr, rptr;\n"
            "    reg [AW:0]       cnt;\n"
            "    wire do_wr = wr_en && !full;\n"
            "    wire do_rd = rd_en && !empty;\n"
            "    assign full  = (cnt == DEPTH);\n"
            "    assign empty = (cnt == 0);\n"
            "    always @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n) begin\n"
            "            wptr <= 0; rptr <= 0; cnt <= 0; dout <= 0;\n"
            "        end else begin\n"
            "            if (do_wr) begin mem[wptr] <= din; wptr <= (wptr == DEPTH-1) ? 0 : wptr + 1'b1; end\n"
            "            if (do_rd) begin dout <= mem[rptr]; rptr <= (rptr == DEPTH-1) ? 0 : rptr + 1'b1; end\n"
            "            case ({do_wr, do_rd})\n"
            "                2'b10:   cnt <= cnt + 1'b1;\n"
            "                2'b01:   cnt <= cnt - 1'b1;\n"
            "                default: cnt <= cnt;\n"
            "            endcase\n"
            "        end\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "testbench-development": {
        "title": "Self-Checking Testbenches, Clocks, Timing & VCD Notes",
        "summary_bullets": [
            "DUT Wiring Rule: Testbench stimulus signals driving DUT inputs must be `reg` (assigned inside `initial`/`always`), while wires capturing DUT outputs MUST be `wire`.",
            "Race-Free Clocking & Sampling: Drive clock with `initial clk = 0; always #5 clk = ~clk;`. Apply inputs at `@(negedge clk)` (or `#1` after posedge), then sample DUT sequential outputs `#1` after `posedge clk` so `<=' updates settle cleanly!",
            "Mandatory VCD & Stop Calls: Include `$dumpfile(\"dump.vcd\"); $dumpvars(0, <tb_module_name>);` for Waveform Viewer signals AND end `initial begin` cleanly with `$finish;` so clock generators don't hit timeout.",
            "Loop Index Type: Always declare loop variable `integer i;` at module scope in Verilog-2005 (not `for (int i = ...)` or unsigned `reg`).",
        ],
        "table_headers": ["Testbench Rule", "Correct Usage", "What Goes Wrong If Violated"],
        "table_rows": [
            ["Input/Output Signals", "reg for DUT inputs; wire for DUT outputs", "Compile error: reg cannot connect output / wire not valid l-value"],
            ["Clock Initialization", "initial clk = 1'b0; always #5 clk = ~clk;", "clk = ~X remains X forever (simulation frozen at X)"],
            ["VCD Scope", "$dumpvars(0, tb_top); matching module name", "Signals missing or 'Unable to bind' compiler error"],
            ["Termination", "$finish; after stimulus completes", "Infinite clock loop triggers execution timeout"],
        ],
        "design_checklist": [
            "Never forget 'begin ... end' on multi-line 'for (...)' or 'if (...)' stimulus loops.",
            "Initialize every DUT input inside `initial begin` at time `0` before releasing reset.",
            "Verify error count explicitly and print `PASS` / `FAIL` summary before `$finish;`.",
        ],
        "annotated_template": (
            "`timescale 1ns/1ps\n"
            "module tb_template_guide;\n"
            "    reg  clk, rst_n, en;\n"
            "    wire [3:0] out_sig;\n"
            "    integer i, errors;\n"
            "\n"
            "    // Replace 'my_dut' with DUT module name\n"
            "    // my_dut dut (.clk(clk), .rst_n(rst_n), .en(en), .out_sig(out_sig));\n"
            "\n"
            "    initial clk = 1'b0;\n"
            "    always #5 clk = ~clk; // 100 MHz clock (10 ns period)\n"
            "\n"
            "    initial begin\n"
            "        $dumpfile(\"dump.vcd\");\n"
            "        $dumpvars(0, tb_template_guide);\n"
            "        errors = 0; rst_n = 0; en = 0;\n"
            "        repeat (2) @(posedge clk);\n"
            "        @(negedge clk) begin rst_n = 1; en = 1; end\n"
            "        for (i = 0; i < 8; i = i + 1) begin\n"
            "            @(posedge clk); #1;\n"
            "            if (out_sig === 4'bxxxx) errors = errors + 1;\n"
            "        end\n"
            "        $display(\"Errors=%0d %s\", errors, (errors == 0) ? \"PASS\" : \"FAIL\");\n"
            "        $finish;\n"
            "    end\n"
            "endmodule\n"
        ),
    },
    "verification-basics": {
        "title": "Scoreboards, Golden Models & Corner-Case Coverage Notes",
        "summary_bullets": [
            "Directed vs Exhaustive vs Random Testing: Small combinational blocks (<= 8 inputs) should be checked exhaustively (`for (i=0; i<256; i=i+1)`). Large sequential/FIFO designs use constrained pseudo-random (`$random`) stimulus paired with a golden scoreboard.",
            "Golden Reference Model: Maintain an expected behavioral shadow state (`exp_q`, reference queue array) in the testbench and compare DUT outputs cycle-by-cycle using `!==`.",
            "Critical Corner Cases: Reset assertion mid-operation, boundary wrap-around (`MAX -> 0`), back-to-back enables, FIFO simultaneous read+write, and signed negative boundary comparisons (`min_int`, `-1`, `0`, `+max`).",
            "Silent Testbench Trap: Checking outputs with `==` instead of `===` hides `X` states; use explicit `if (dut_out !== exp_out)` assertions!",
        ],
        "table_headers": ["Verification Check", "What It Catches", "How to Implement in Verilog-2005"],
        "table_rows": [
            ["4-State Assertion", "Uninitialized X or Z outputs", "if (y !== expected) errors = errors + 1;"],
            ["Mid-Run Reset", "Incomplete reset assignments", "Assert rst_n=0 while active, then verify state returns to idle"],
            ["Boundary Stress", "Off-by-one overflow / signed wrap", "Drive MIN, -1, 0, +1, MAX consecutively"],
        ],
        "design_checklist": [
            "Print failing expected vs actual values with `$time` so waveforms jump straight to the bug.",
            "Track `errors` counter and fail clearly when `errors > 0`.",
            "Cover reset, enable-off hold, boundary transitions, and backpressure.",
        ],
        "annotated_template": (
            "`timescale 1ns/1ps\n"
            "task check_eq;\n"
            "    input [7:0] actual;\n"
            "    input [7:0] expected;\n"
            "    inout integer errs;\n"
            "    begin\n"
            "        if (actual !== expected) begin\n"
            "            $display(\"[FAIL t=%0t] got=%0h exp=%0h\", $time, actual, expected);\n"
            "            errs = errs + 1;\n"
            "        end\n"
            "    end\n"
            "endtask\n"
        ),
    },
    "systemverilog-fundamentals": {
        "title": "SystemVerilog (-g2012): logic, always_comb, always_ff & enum Notes",
        "summary_bullets": [
            "`logic` Unification: Replaces both `wire` and `reg` for single-driver nets and procedural variables (multi-driver tri-state buses still use `wire`).",
            "`always_comb` Advantage: Automatically tracks every read signal (even inside called functions!), runs once at time `0`, and warns tools if multiple blocks drive the same variable or if latches appear.",
            "`always_ff @(posedge clk)`: Explicitly documents clocked register intent and enforces non-blocking `<=` discipline.",
            "`typedef enum logic`: Creates type-safe named FSM states (`IDLE, ACTIVE, DONE`) that display cleanly by name in waveform viewers and prevent width bugs!",
        ],
        "table_headers": ["Verilog-2005", "SystemVerilog (-g2012)", "Engineering Benefit"],
        "table_rows": [
            ["wire / reg", "logic (single driver)", "Zero switching errors between assign & always"],
            ["always @(*)", "always_comb", "Auto sensitivity + time-0 init + latch lint"],
            ["always @(posedge clk)", "always_ff @(posedge clk)", "Clear flip-flop synthesis contract"],
            ["localparam [1:0] IDLE=0", "typedef enum logic [1:0] {IDLE, BUSY} state_t;", "Clean waveform labels & strong enum checks"],
        ],
        "design_checklist": [
            "Select 'SystemVerilog (-g2012)' in the playground/challenge standard selector before compiling SV constructs.",
            "Remember Icarus Verilog `-g2012` supports `logic`, `always_comb`, `always_ff`, and `enum`, while full UVM/SVA requires commercial simulators.",
            "Continue using non-blocking `<=` inside `always_ff` and blocking `=` inside `always_comb`.",
        ],
        "annotated_template": (
            "`timescale 1ns/1ps\n"
            "module sv_fsm_demo (\n"
            "    input  logic clk, rst_n, start,\n"
            "    output logic busy, done\n"
            ");\n"
            "    typedef enum logic [1:0] {IDLE = 2'd0, RUN = 2'd1, FINISH = 2'd2} state_t;\n"
            "    state_t state, next_state;\n"
            "\n"
            "    always_ff @(posedge clk or negedge rst_n) begin\n"
            "        if (!rst_n) state <= IDLE;\n"
            "        else        state <= next_state;\n"
            "    end\n"
            "\n"
            "    always_comb begin\n"
            "        next_state = state;\n"
            "        busy = (state == RUN);\n"
            "        done = (state == FINISH);\n"
            "        case (state)\n"
            "            IDLE:   if (start) next_state = RUN;\n"
            "            RUN:    next_state = FINISH;\n"
            "            FINISH: next_state = IDLE;\n"
            "            default: next_state = IDLE;\n"
            "        endcase\n"
            "    end\n"
            "endmodule\n"
        ),
    },
}
