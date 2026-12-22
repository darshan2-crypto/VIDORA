"""Database seeding for all 16 Verilog Learning Hub lessons and 12 coding challenges."""

from __future__ import annotations

import json
from sqlalchemy.orm import Session

from app.models.entities import Challenge, Lesson
from app.services.curriculum_extras import LESSON_ENRICHMENTS
from app.services.lesson_notes_data import DETAILED_STUDY_NOTES

LESSONS_DATA = [
    {
        "slug": "intro-digital-design",
        "title": "Introduction to Digital Design",
        "order_index": 1,
        "category": "Foundations",
        "difficulty": "beginner",
        "estimated_minutes": 15,
        "summary": "Binary logic levels (0, 1, X, Z), Boolean gates, combinational vs. sequential circuits, and synchronous clocking.",
        "content": {
            "explanation": [
                "Digital hardware represents information using discrete voltage levels mapped to binary logic: 0 (LOW) and 1 (HIGH). In hardware simulation, two additional states matter: X (unknown/uninitialized or contended driver) and Z (high-impedance / tri-state disconnected bus).",
                "Digital circuits fall into two fundamental families: Combinational logic, where outputs depend strictly on present inputs (e.g., AND, XOR, multiplexers, adders), and Sequential logic, which stores state across clock cycles using flip-flops and registers.",
                "Modern ASIC and FPGA designs rely almost universally on synchronous design: state elements update only on the rising (or falling) edge of a shared clock signal, isolating timing paths into well-defined clock-to-clock intervals."
            ],
            "syntax_notes": [
                "Logic 0 / 1: Deterministic low and high voltage levels.",
                "Logic X: Unknown value (uninitialized register or multiple conflicting drivers).",
                "Logic Z: High impedance (open circuit / undriven tri-state net)."
            ],
            "diagram_type": "comb_vs_seq",
            "expected_behavior": "Combinational outputs propagate changes immediately after gate delay, while flip-flop outputs update only at active clock edges (posedge clk).",
            "code_example": "`timescale 1ns/1ps\nmodule logic_intro (\n    input  wire a,\n    input  wire b,\n    output wire y_and,\n    output wire y_xor\n);\n    assign y_and = a & b;\n    assign y_xor = a ^ b;\nendmodule\n",
            "playground_template": "basic_module",
            "exercise": {
                "prompt": "If a flip-flop holds Q=0 and D transitions to 1 halfway between two rising clock edges, when does Q become 1?",
                "options": [
                    "Immediately when D changes",
                    "At the next rising edge of clk",
                    "At the falling edge of D",
                    "Only after reset is pulsed"
                ],
                "correct_index": 1,
                "explanation": "A positive-edge-triggered flip-flop samples D only on the rising edge (0 -> 1) of clk."
            }
        }
    },
    {
        "slug": "intro-hdl",
        "title": "Introduction to HDL",
        "order_index": 2,
        "category": "Foundations",
        "difficulty": "beginner",
        "estimated_minutes": 15,
        "summary": "How Hardware Description Languages differ from sequential software, concurrency, RTL abstraction, and simulation vs synthesis.",
        "content": {
            "explanation": [
                "Unlike Python or C where statements execute one line after another on a CPU, a Hardware Description Language (HDL) such as Verilog describes physical hardware blocks that operate concurrently in parallel.",
                "Every continuous 'assign' and every 'always' block in a module represents hardware running simultaneously. Register Transfer Level (RTL) modeling describes how data flows between registers through combinational logic on each clock cycle.",
                "Crucially, not all Verilog constructs are synthesizable into physical gates: delays (#10), initial blocks for stimulus, and $display/$dumpfile belong to testbenches for simulation, whereas RTL uses synthesizable constructs."
            ],
            "syntax_notes": [
                "Concurrent blocks: Multiple 'assign' and 'always' blocks execute in parallel.",
                "Synthesizable RTL: Describes registers and combinational logic that tools can map to gates/LUTs.",
                "Simulation-only constructs: #delay, $display, $finish, $dumpvars are for testbenches."
            ],
            "diagram_type": "hdl_flow",
            "expected_behavior": "Two independent assign statements evaluate simultaneously whenever their right-hand inputs change, regardless of their line order in the file.",
            "code_example": "module parallel_hw (\n    input  wire a, b, c,\n    output wire out1, out2\n);\n    // Both hardware paths run simultaneously\n    assign out1 = a & b;\n    assign out2 = out1 | c;\nendmodule\n",
            "playground_template": "half_adder",
            "exercise": {
                "prompt": "Which statement accurately describes two 'assign' statements inside a Verilog module?",
                "options": [
                    "They execute sequentially from top to bottom once per call",
                    "They represent concurrent continuous hardware connections",
                    "Only the first assign runs unless inside an initial block",
                    "They require a clock signal to evaluate"
                ],
                "correct_index": 1,
                "explanation": "Continuous 'assign' statements model physical wires driven by combinational logic concurrently."
            }
        }
    },
    {
        "slug": "verilog-syntax",
        "title": "Verilog Syntax & Module Structure",
        "order_index": 3,
        "category": "Verilog Core",
        "difficulty": "beginner",
        "estimated_minutes": 20,
        "summary": "Module headers, ANSI-C port declarations, parameters, comments, identifiers, and numeric literals.",
        "content": {
            "explanation": [
                "The building block of Verilog is the module, bounded by 'module <name> (...);' and 'endmodule'. Ports declare external interfaces with direction (input, output, inout), kind (wire or reg), and optional bit widths.",
                "Verilog numeric literals use the format <width>'<radix><value>, such as 4'b1010 (4-bit binary), 8'hFF (8-bit hexadecimal), or 16'd255 (16-bit decimal). Underscores may be added for readability (e.g., 8'b1010_0101).",
                "Parameters ('parameter' and 'localparam') allow hardware blocks to be parameterized at elaboration time—for example, making an adder or FIFO width configurable."
            ],
            "syntax_notes": [
                "<size>'<base><number>: e.g. 4'b0101, 8'hA5, 32'd0",
                "ANSI port list (Verilog-2001/2005): module top(input wire a, output reg y);",
                "Case sensitivity: Verilog identifiers are strictly case-sensitive."
            ],
            "diagram_type": "module_ports",
            "expected_behavior": "Parameterized modules instantiate clean hardware widths at compile time without changing internal logic.",
            "code_example": "`timescale 1ns/1ps\nmodule param_adder #(\n    parameter WIDTH = 4\n) (\n    input  wire [WIDTH-1:0] a,\n    input  wire [WIDTH-1:0] b,\n    output wire [WIDTH:0]   sum\n);\n    assign sum = a + b;\nendmodule\n",
            "playground_template": "basic_module",
            "exercise": {
                "prompt": "What value and bit width does the Verilog literal 6'h1A represent?",
                "options": [
                    "6 bits wide, binary 011010 (decimal 26)",
                    "8 bits wide, binary 00011010",
                    "6 bits wide, decimal 10",
                    "Invalid syntax because hex digits must be 4 or 8 bits"
                ],
                "correct_index": 0,
                "explanation": "1A in hex is 0001_1010; truncated to 6 bits wide it is 6'b011010 (decimal 26)."
            }
        }
    },
    {
        "slug": "data-types",
        "title": "Data Types: Nets, Registers & Vectors",
        "order_index": 4,
        "category": "Verilog Core",
        "difficulty": "beginner",
        "estimated_minutes": 20,
        "summary": "Understanding wire vs reg, multi-bit vectors, signed vs unsigned, memories, and SystemVerilog logic.",
        "content": {
            "explanation": [
                "Verilog-2005 distinguishes between nets ('wire') and variables ('reg'). A 'wire' represents a physical connection driven continuously by an 'assign' statement or a module output port; it does not store state.",
                "A 'reg' is a variable that retains its last assigned value inside procedural blocks ('always' or 'initial'). Important misconception: declaring a signal 'reg' inside an 'always @(*)' block synthesizes to combinational logic, NOT necessarily a flip-flop!",
                "Vectors group multiple bits into buses using [MSB:LSB] syntax, e.g. 'wire [7:0] data'. Arrays of vectors (e.g. 'reg [7:0] mem [0:15]') model SRAMs and register files."
            ],
            "syntax_notes": [
                "wire [7:0] bus: 8-bit net driven by assign or submodule output.",
                "reg [3:0] state: 4-bit variable assigned inside always/initial.",
                "integer / real / time: Simulation and loop counter types."
            ],
            "diagram_type": "wire_vs_reg",
            "expected_behavior": "Driving a 'wire' inside an always block causes a compile error, while driving a 'reg' with continuous 'assign' is illegal in Verilog-2005.",
            "code_example": "module data_types_demo (\n    input  wire [7:0] in_bus,\n    output wire [3:0] low_nibble,\n    output reg  [3:0] high_nibble\n);\n    assign low_nibble = in_bus[3:0];\n    always @(*) begin\n        high_nibble = in_bus[7:4];\n    end\nendmodule\n",
            "playground_template": "basic_module",
            "exercise": {
                "prompt": "If a signal 'y' is assigned inside 'always @(*)', what type must 'y' have in Verilog-2005?",
                "options": [
                    "wire",
                    "reg",
                    "supply0",
                    "tri"
                ],
                "correct_index": 1,
                "explanation": "Procedural assignments inside always or initial blocks require a variable type such as 'reg' in Verilog-2005."
            }
        }
    },
    {
        "slug": "operators",
        "title": "Verilog Operators & Expressions",
        "order_index": 5,
        "category": "Verilog Core",
        "difficulty": "beginner",
        "estimated_minutes": 20,
        "summary": "Bitwise vs logical operators, reduction operators, concatenation, replication, shifts, and case equality (===).",
        "content": {
            "explanation": [
                "Bitwise operators (&, |, ^, ~) operate bit-by-bit across vectors and produce a vector result, whereas logical operators (&&, ||, !) treat operands as single true/false values and return a 1-bit scalar (or X).",
                "Reduction operators (&a, |a, ^a) collapse all bits of one vector into a single bit—for instance, '^bus' computes even parity across an entire bus.",
                "Concatenation {a, b} and replication {4{bit}} assemble buses cleanly, while case equality (=== and !==) compares X and Z literally in testbenches (unlike == which returns X when operands contain X)."
            ],
            "syntax_notes": [
                "Bitwise & vs Logical &&: 4'b1010 & 4'b1100 == 4'b1000; 4'b1010 && 4'b1100 == 1'b1.",
                "Concatenation: {carry, sum} = a + b;",
                "Replication: {4{sign_bit}} sign-extends a bit 4 times."
            ],
            "diagram_type": "operators_map",
            "expected_behavior": "Using == with an X signal yields X (treated as false in 'if'), whereas === accurately detects exact bit matches including X/Z in verification.",
            "code_example": "module operator_showcase (\n    input  wire [3:0] a,\n    input  wire [3:0] b,\n    output wire [7:0] joined,\n    output wire       parity_a,\n    output wire       any_diff\n);\n    assign joined   = {a, b};\n    assign parity_a = ^a;\n    assign any_diff = |(a ^ b);\nendmodule\n",
            "playground_template": "full_adder",
            "exercise": {
                "prompt": "What is the result of {2{2'b10}} in Verilog?",
                "options": [
                    "4'b1010",
                    "4'b0101",
                    "2'b10",
                    "4'b1100"
                ],
                "correct_index": 0,
                "explanation": "Replication {2{2'b10}} repeats the 2-bit pattern 2'b10 twice, yielding 4'b1010."
            }
        }
    },
    {
        "slug": "combinational-logic",
        "title": "Combinational Logic Design",
        "order_index": 6,
        "category": "RTL Design",
        "difficulty": "beginner",
        "estimated_minutes": 25,
        "summary": "Continuous assign, always @(*), multiplexers, decoders, adders, and avoiding inferred latches.",
        "content": {
            "explanation": [
                "Combinational blocks compute outputs purely from current inputs with no memory. They can be expressed via continuous 'assign' statements or combinational 'always @(*)' procedural blocks.",
                "Inside 'always @(*)', always use blocking assignments '=' and ensure every output variable is assigned on EVERY branch (using 'default:' in case statements and complete 'if/else' chains or default assignments at the top of the block).",
                "If a path leaves a reg unassigned in a combinational always block, synthesis infers an unintended level-sensitive latch to retain the old value!"
            ],
            "syntax_notes": [
                "Sensitivity list: always @(*) automatically tracks all signals read inside the block.",
                "Blocking '=': Used in combinational always blocks.",
                "Latch prevention: Assign default values before if/case, and include a default branch."
            ],
            "diagram_type": "mux_comb",
            "expected_behavior": "Outputs update whenever inputs change without waiting for a clock, and no latch warning occurs when every branch assigns a value.",
            "code_example": "module mux4_comb (\n    input  wire [3:0] d,\n    input  wire [1:0] sel,\n    output reg        y\n);\n    always @(*) begin\n        y = 1'b0; // default prevents latches\n        case (sel)\n            2'b00: y = d[0];\n            2'b01: y = d[1];\n            2'b10: y = d[2];\n            2'b11: y = d[3];\n            default: y = 1'b0;\n        endcase\n    end\nendmodule\n",
            "playground_template": "multiplexer",
            "exercise": {
                "prompt": "What hardware hazard occurs if an 'if' statement inside 'always @(*)' omits its 'else' branch and has no default assignment?",
                "options": [
                    "A flip-flop is synthesized",
                    "An unintended latch is inferred",
                    "The simulator raises a syntax error",
                    "The signal becomes a clock net"
                ],
                "correct_index": 1,
                "explanation": "If a variable retains its prior value on any combinational path, synthesis tools infer a latch."
            }
        }
    },
    {
        "slug": "sequential-logic",
        "title": "Sequential Logic & Flip-Flops",
        "order_index": 7,
        "category": "RTL Design",
        "difficulty": "intermediate",
        "estimated_minutes": 25,
        "summary": "Edge-triggered D flip-flops, synchronous vs asynchronous reset, and blocking (=) vs non-blocking (<=) rules.",
        "content": {
            "explanation": [
                "Sequential circuits store state using edge-triggered flip-flops: 'always @(posedge clk)'. All flip-flops in a synchronous domain sample inputs just before the clock edge and update outputs just after it.",
                "Always use non-blocking assignments ('<=') inside edge-triggered 'always' blocks. With '<=', all right-hand sides are evaluated first at the clock edge, and all left-hand sides update together—preventing simulation race conditions between chained flip-flops.",
                "Reset can be synchronous ('always @(posedge clk) if (!rst_n)...') or asynchronous ('always @(posedge clk or negedge rst_n) if (!rst_n)...'). Synchronous reset is often cleaner for FPGA timing, while asynchronous reset works even before the clock starts."
            ],
            "syntax_notes": [
                "Non-blocking '<=': Mandatory best practice in sequential always @(posedge clk) blocks.",
                "Synchronous reset: Checked inside always @(posedge clk).",
                "Asynchronous active-low reset: always @(posedge clk or negedge rst_n)."
            ],
            "diagram_type": "dff_timing",
            "expected_behavior": "Two cascaded flip-flops using '<=' pass data one stage per clock cycle rather than collapsing into a single-cycle pass-through.",
            "code_example": "module two_stage_pipe (\n    input  wire clk,\n    input  wire rst_n,\n    input  wire din,\n    output reg  q1,\n    output reg  q2\n);\n    always @(posedge clk) begin\n        if (!rst_n) begin\n            q1 <= 1'b0;\n            q2 <= 1'b0;\n        end else begin\n            q1 <= din;\n            q2 <= q1; // samples old q1 cleanly\n        end\n    end\nendmodule\n",
            "playground_template": "counter",
            "exercise": {
                "prompt": "Why should you use '<=' instead of '=' in 'always @(posedge clk)'?",
                "options": [
                    "Non-blocking '<=' runs faster in Icarus Verilog",
                    "Non-blocking '<=' evaluates all RHS expressions before updating LHS registers, eliminating race conditions",
                    "Blocking '=' is illegal syntax inside always blocks",
                    "Non-blocking '<=' creates combinational logic"
                ],
                "correct_index": 1,
                "explanation": "Non-blocking assignments schedule updates in the NBA region so cascaded registers sample prior-cycle values deterministically."
            }
        }
    },
    {
        "slug": "registers",
        "title": "Multi-Bit Registers & Enable Control",
        "order_index": 8,
        "category": "RTL Design",
        "difficulty": "intermediate",
        "estimated_minutes": 20,
        "summary": "Parallel-in parallel-out (PIPO) registers, clock-enable gating via muxes, and register banks.",
        "content": {
            "explanation": [
                "A register groups N D flip-flops sharing a common clock, reset, and optional load-enable signal. Rather than gating the clock wire itself (which causes clock skew), RTL enables use a feedback multiplexer: if 'en' is high, load 'd'; otherwise hold 'q'.",
                "In Verilog, holding state is automatic inside a clocked block when an 'else' branch leaves the register untouched, though explicitly writing 'else if (en)' makes intent crystal clear.",
                "Multi-bit registers form pipeline stages, configuration control/status registers (CSRs), and CPU register files."
            ],
            "syntax_notes": [
                "Clock-enable pattern: if (!rst_n) q <= 0; else if (en) q <= d;",
                "Avoid gated clocks in RTL; prefer synchronous enable muxes."
            ],
            "diagram_type": "register_en",
            "expected_behavior": "When en=0, q remains unchanged across rising clock edges; when en=1, d is captured on the next posedge clk.",
            "code_example": "module reg_en #(\n    parameter WIDTH = 8\n) (\n    input  wire             clk,\n    input  wire             rst_n,\n    input  wire             en,\n    input  wire [WIDTH-1:0] d,\n    output reg  [WIDTH-1:0] q\n);\n    always @(posedge clk) begin\n        if (!rst_n)\n            q <= {WIDTH{1'b0}};\n        else if (en)\n            q <= d;\n    end\nendmodule\n",
            "playground_template": "counter",
            "exercise": {
                "prompt": "Why do RTL designers use 'else if (en) q <= d;' instead of ANDing the clock signal with 'en'?",
                "options": [
                    "Gated clocks introduce clock skew and glitch hazards",
                    "Verilog does not allow '&' on wire types",
                    "Clock enables take zero flip-flops",
                    "Reset cannot work with clock enables"
                ],
                "correct_index": 0,
                "explanation": "Clock gating without specialized ICG cells causes glitches and clock-tree skew; synchronous enables map cleanly to flip-flop CE pins or muxes."
            }
        }
    },
    {
        "slug": "counters",
        "title": "Counters & Timing Dividers",
        "order_index": 9,
        "category": "RTL Design",
        "difficulty": "intermediate",
        "estimated_minutes": 20,
        "summary": "Up/down counters, modulo-N wrap-around counters, terminal count flags, and rollover arithmetic.",
        "content": {
            "explanation": [
                "Counters are registers whose next state is computed by incrementing or decrementing their current value. An N-bit binary counter naturally wraps from 2^N - 1 back to 0.",
                "For non-power-of-2 ranges (modulo-N counters, such as 0..9 BCD or baud-rate dividers), compare against N-1 and reset back to 0 when enabled.",
                "A 'terminal count' or 'tick' flag ('assign tick = en && (count == MAX);') creates clean single-cycle strobe pulses for downstream logic without dividing the system clock."
            ],
            "syntax_notes": [
                "Binary counter: count <= count + 4'd1;",
                "Modulo-N rollover: if (count == MAX_VAL) count <= 0; else count <= count + 1;"
            ],
            "diagram_type": "counter_loop",
            "expected_behavior": "Counter increments once per clock edge while en=1, holds when en=0, and wraps cleanly at maximum value.",
            "code_example": "module mod10_counter (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    output reg  [3:0] count,\n    output wire       tick\n);\n    assign tick = en && (count == 4'd9);\n    always @(posedge clk) begin\n        if (!rst_n)\n            count <= 4'd0;\n        else if (en)\n            count <= (count == 4'd9) ? 4'd0 : (count + 4'd1);\n    end\nendmodule\n",
            "playground_template": "counter",
            "exercise": {
                "prompt": "For a 4-bit counter initialized to 4'd15, what is count after executing 'count <= count + 4'd1;' on the next clock?",
                "options": [
                    "4'd16",
                    "4'd0",
                    "4'bxxxx",
                    "4'd15"
                ],
                "correct_index": 1,
                "explanation": "4-bit unsigned addition wraps modulo 16, so 15 + 1 becomes 4'd0."
            }
        }
    },
    {
        "slug": "shift-registers",
        "title": "Shift Registers (SISO, SIPO, PISO)",
        "order_index": 10,
        "category": "RTL Design",
        "difficulty": "intermediate",
        "estimated_minutes": 20,
        "summary": "Serial-to-parallel conversion, bit concatenation shifting, bidirectional shifters, and LFSR concepts.",
        "content": {
            "explanation": [
                "Shift registers move bits one position per clock cycle using vector slicing and concatenation: '{q[2:0], din}' shifts left while inserting 'din' at LSB, whereas '{din, q[3:1]}' shifts right.",
                "SIPO (Serial-In Parallel-Out) receivers deserialize UART/SPI streams, while PISO (Parallel-In Serial-Out) transmitters serialize bytes onto a single wire.",
                "With feedback XOR taps, shift registers become Linear Feedback Shift Registers (LFSRs) used for pseudo-random test pattern generation and CRC checks."
            ],
            "syntax_notes": [
                "Left shift in: q <= {q[N-2:0], serial_in};",
                "Right shift in: q <= {serial_in, q[N-1:1]};",
                "Parallel load vs shift: if (load) q <= pdata; else if (en) q <= ...;"
            ],
            "diagram_type": "shift_chain",
            "expected_behavior": "Shifting 1, 0, 1, 1 sequentially into LSB of a 4-bit left shift register yields q = 4'b1011 after 4 clock edges.",
            "code_example": "module piso_shift #(\n    parameter WIDTH = 4\n) (\n    input  wire             clk,\n    input  wire             rst_n,\n    input  wire             load,\n    input  wire             shift_en,\n    input  wire [WIDTH-1:0] pdata,\n    output wire             sout\n);\n    reg [WIDTH-1:0] sr;\n    assign sout = sr[WIDTH-1];\n    always @(posedge clk) begin\n        if (!rst_n)\n            sr <= {WIDTH{1'b0}};\n        else if (load)\n            sr <= pdata;\n        else if (shift_en)\n            sr <= {sr[WIDTH-2:0], 1'b0};\n    end\nendmodule\n",
            "playground_template": "shift_register",
            "exercise": {
                "prompt": "If sr currently holds 4'b1010 and executes 'sr <= {sr[2:0], 1'b1};', what is the new value of sr?",
                "options": [
                    "4'b0101",
                    "4'b1101",
                    "4'b0100",
                    "4'b1011"
                ],
                "correct_index": 0,
                "explanation": "sr[2:0] is 3'b010; concatenating 1'b1 at the LSB produces 4'b0101."
            }
        }
    },
    {
        "slug": "finite-state-machines",
        "title": "Finite State Machines (Moore & Mealy)",
        "order_index": 11,
        "category": "Architecture",
        "difficulty": "intermediate",
        "estimated_minutes": 30,
        "summary": "Two-always and three-always FSM coding style, state encoding (binary/one-hot), Moore vs Mealy output timing.",
        "content": {
            "explanation": [
                "Finite State Machines (FSMs) control protocols, arbiters, memory controllers, and parsers. Separating the state register ('always @(posedge clk)'), next-state logic ('always @(*)'), and output logic produces clean, bug-free RTL.",
                "In a Moore machine, outputs depend ONLY on the current state, ensuring glitch-free outputs synchronous to the clock. In a Mealy machine, outputs depend on both current state and live inputs, reacting one cycle sooner at the cost of combinational input-to-output paths.",
                "Always declare symbolic state names with 'localparam', assign a safe default 'next_state = state;' at the top of the combinational block, and include a 'default:' recovery branch."
            ],
            "syntax_notes": [
                "State register: always @(posedge clk) state <= !rst_n ? S_IDLE : next_state;",
                "Next-state block: always @(*) begin next_state = state; case (state) ... endcase end",
                "Moore output: f(state). Mealy output: f(state, inputs)."
            ],
            "diagram_type": "fsm_moore_mealy",
            "expected_behavior": "State transitions occur cleanly on posedge clk, and recovery from invalid encodings returns safely to S_IDLE.",
            "code_example": "module edge_fsm (\n    input  wire clk,\n    input  wire rst_n,\n    input  wire req,\n    output reg  grant\n);\n    localparam [1:0] IDLE = 2'd0, GRANT = 2'd1, WAIT = 2'd2;\n    reg [1:0] state, next_state;\n\n    always @(posedge clk) begin\n        if (!rst_n) state <= IDLE;\n        else        state <= next_state;\n    end\n\n    always @(*) begin\n        next_state = state;\n        case (state)\n            IDLE:  if (req) next_state = GRANT;\n            GRANT: next_state = WAIT;\n            WAIT:  if (!req) next_state = IDLE;\n            default: next_state = IDLE;\n        endcase\n    end\n\n    always @(*) grant = (state == GRANT);\nendmodule\n",
            "playground_template": "fsm",
            "exercise": {
                "prompt": "What distinguishes a Moore FSM from a Mealy FSM?",
                "options": [
                    "Moore outputs depend only on the current state; Mealy outputs depend on current state and inputs",
                    "Mealy machines cannot have a reset signal",
                    "Moore machines do not use flip-flops",
                    "Mealy machines only support binary state encoding"
                ],
                "correct_index": 0,
                "explanation": "Moore outputs are strictly functions of state, whereas Mealy outputs depend on both state and current inputs."
            }
        }
    },
    {
        "slug": "memories",
        "title": "Memories: ROM, Single-Port & Dual-Port RAM",
        "order_index": 12,
        "category": "Architecture",
        "difficulty": "intermediate",
        "estimated_minutes": 25,
        "summary": "Modeling memory arrays, synchronous read/write RAM inference, $readmemh initialization, and read-first vs write-first behavior.",
        "content": {
            "explanation": [
                "On-chip memories are declared in Verilog as two-dimensional unpacked arrays: 'reg [DATA_W-1:0] mem [0:DEPTH-1];'.",
                "Synchronous RAMs register either the read address or read output on 'posedge clk' so FPGA synthesis tools can map them to dedicated Block RAM (BRAM) instead of thousands of flip-flops.",
                "ROMs and initialized RAMs can load hex or binary images during simulation using '$readmemh' or '$readmemb'."
            ],
            "syntax_notes": [
                "Declaration: reg [7:0] ram [0:255]; (256 words of 8 bits)",
                "Write: if (we) ram[waddr] <= wdata;",
                "Synchronous read: rdata <= ram[raddr];"
            ],
            "diagram_type": "dual_port_ram",
            "expected_behavior": "A write at clock cycle N becomes visible on a subsequent read cycle; reading and writing the same address in the same cycle follows read-before-write semantics with '<='.",
            "code_example": "module simple_sync_ram #(\n    parameter DATA_W = 8,\n    parameter ADDR_W = 4\n) (\n    input  wire              clk,\n    input  wire              we,\n    input  wire [ADDR_W-1:0] addr,\n    input  wire [DATA_W-1:0] din,\n    output reg  [DATA_W-1:0] dout\n);\n    reg [DATA_W-1:0] mem [0:(1<<ADDR_W)-1];\n    always @(posedge clk) begin\n        if (we)\n            mem[addr] <= din;\n        dout <= mem[addr];\n    end\nendmodule\n",
            "playground_template": "basic_module",
            "exercise": {
                "prompt": "Why do FPGA/ASIC RTL templates register RAM read outputs or addresses on posedge clk?",
                "options": [
                    "To infer dedicated Block RAM (BRAM) primitives efficiently",
                    "Because combinational memory arrays are syntax errors in Verilog",
                    "To double the memory capacity automatically",
                    "Because reg arrays cannot be read outside always @(posedge clk)"
                ],
                "correct_index": 0,
                "explanation": "FPGA BRAM primitives have synchronous read ports; asynchronous combinational reads force synthesis into distributed LUT RAM or flip-flops."
            }
        }
    },
    {
        "slug": "fifo-architecture",
        "title": "Synchronous FIFO Architecture",
        "order_index": 13,
        "category": "Architecture",
        "difficulty": "advanced",
        "estimated_minutes": 30,
        "summary": "Circular buffer write/read pointers, full & empty flag generation, extra MSB pointer trick, and count tracking.",
        "content": {
            "explanation": [
                "A First-In First-Out (FIFO) buffer decouples producer and consumer modules. Internally it uses a dual-port memory array indexed by a write pointer (wr_ptr) and read pointer (rd_ptr).",
                "Because wr_ptr == rd_ptr occurs when the FIFO is BOTH completely empty AND completely full, designers either track an explicit occupancy 'count' register or add one extra wrap bit to both pointers: empty when pointers match identically, full when the extra MSB differs and lower address bits match.",
                "Always guard writes with '!full' and reads with '!empty' (unless simultaneous read+write on full/empty is specifically supported)."
            ],
            "syntax_notes": [
                "Pointer wrap-around: wr_ptr == rd_ptr (empty), {~wr_ptr[MSB], wr_ptr[LSB]} == rd_ptr (full).",
                "Occupancy counter alternative: count increments on write-only, decrements on read-only, holds on simultaneous read+write."
            ],
            "diagram_type": "fifo_ring",
            "expected_behavior": "Items written in sequence A1, B2, C3 are read back in exact order A1, B2, C3; writes while full are ignored and reads while empty do not underflow.",
            "code_example": "module fifo_flags #(\n    parameter DEPTH = 8\n) (\n    input  wire       clk, rst_n,\n    input  wire       wr_en, rd_en,\n    output wire       full, empty,\n    output reg  [3:0] count\n);\n    assign empty = (count == 4'd0);\n    assign full  = (count == DEPTH[3:0]);\n    wire do_wr = wr_en && !full;\n    wire do_rd = rd_en && !empty;\n    always @(posedge clk) begin\n        if (!rst_n) count <= 4'd0;\n        else case ({do_wr, do_rd})\n            2'b10: count <= count + 4'd1;\n            2'b01: count <= count - 4'd1;\n            default: count <= count;\n        endcase\n    end\nendmodule\n",
            "playground_template": "counter",
            "exercise": {
                "prompt": "If a synchronous FIFO of depth 8 has count == 8 and both wr_en=1 and rd_en=1 simultaneously, what happens if guarded with !full?",
                "options": [
                    "Only rd_en fires, or simultaneous read+write must bypass !full; standard guarded logic drops the write unless simultaneous bypass is designed",
                    "The FIFO overflows and corrupts entry 0",
                    "empty becomes 1 immediately",
                    "Both pointers reset to 0"
                ],
                "correct_index": 0,
                "explanation": "With simple 'wr_en && !full', a write is blocked when full even if a read happens concurrently unless explicit simultaneous write-on-full-while-reading support is added."
            }
        }
    },
    {
        "slug": "testbench-development",
        "title": "Testbench Development",
        "order_index": 14,
        "category": "Verification",
        "difficulty": "intermediate",
        "estimated_minutes": 25,
        "summary": "Instantiating the DUT, clock & reset generation, initial stimulus blocks, $dumpfile/$dumpvars, and $finish.",
        "content": {
            "explanation": [
                "A testbench is a top-level Verilog module with NO external ports. It declares 'reg' signals to drive the Design Under Test (DUT) inputs and 'wire' signals to observe DUT outputs.",
                "Clocks are typically driven with an initial value and an 'always #5 clk = ~clk;' oscillator. Stimulus should drive inputs cleanly away from the active clock edge (e.g., after '@(posedge clk); #1;' or on '@(negedge clk);') to avoid setup/hold race conditions in simulation.",
                "Always include '$dumpfile(\"dump.vcd\"); $dumpvars(0, tb_name);' to record signal transitions for waveform debugging, and always end simulation with '$finish;'."
            ],
            "syntax_notes": [
                "DUT Inputs -> driven by 'reg' in testbench.",
                "DUT Outputs -> connected to 'wire' in testbench.",
                "$dumpfile(\"dump.vcd\"); $dumpvars(0, tb_top); records hierarchy signals."
            ],
            "diagram_type": "testbench_loop",
            "expected_behavior": "Testbench drives reset, applies deterministic vectors synchronized with clk, records dump.vcd, and exits cleanly with $finish.",
            "code_example": "`timescale 1ns/1ps\nmodule tb_example;\n    reg clk = 0;\n    reg rst_n;\n    always #5 clk = ~clk;\n    initial begin\n        $dumpfile(\"dump.vcd\");\n        $dumpvars(0, tb_example);\n        rst_n = 0;\n        repeat (2) @(posedge clk);\n        #1 rst_n = 1;\n        repeat (10) @(posedge clk);\n        $display(\"Testbench finished cleanly at %0t\", $time);\n        $finish;\n    end\nendmodule\n",
            "playground_template": "testbench",
            "exercise": {
                "prompt": "Why should a testbench use 'always #5 clk = ~clk;' together with '$finish' in an initial block?",
                "options": [
                    "Without $finish, the infinite clock loop runs until simulation timeout",
                    "$finish generates the VCD file header",
                    "always #5 only runs once without $finish",
                    "Icarus Verilog rejects clocks without $finish at compile time"
                ],
                "correct_index": 0,
                "explanation": "An always oscillator generates events forever; $finish terminates simulation cleanly once tests complete."
            }
        }
    },
    {
        "slug": "verification-basics",
        "title": "Verification Basics & Self-Checking",
        "order_index": 15,
        "category": "Verification",
        "difficulty": "intermediate",
        "estimated_minutes": 25,
        "summary": "Self-checking reference models, strict === checks against X/Z, tasks, assertions in Verilog, and corner-case testing.",
        "content": {
            "explanation": [
                "Manual waveform inspection does not scale beyond tiny circuits. Professional verification relies on self-checking testbenches: a golden reference expression or scoreboard automatically compares actual DUT outputs against expected values on every transaction.",
                "In Verilog, ALWAYS compare outputs using case-equality ('===' and '!==') instead of '==' or '!='. Why? Because '1'bx == 1'b0' evaluates to 'x' (treated as false in 'if (out != exp)'), which can silently hide an uninitialized X output!",
                "Encapsulate repeated checks in Verilog 'task' blocks, track an error counter, and test corner cases: reset values, enable=0 hold, wrap-around, full/empty boundaries, and back-to-back transitions."
            ],
            "syntax_notes": [
                "Case inequality: if (actual !== expected) errors = errors + 1;",
                "Reusable tasks: task check_vec(input [3:0] exp); ... endtask",
                "Corner cases: Reset, rollover, simultaneous R/W, all-0 and all-1 inputs."
            ],
            "diagram_type": "scoreboard_flow",
            "expected_behavior": "Any bit mismatch or unexpected X/Z triggers an explicit FAIL log and increments the error count.",
            "code_example": "`timescale 1ns/1ps\nmodule half_adder(input wire a, b, output wire sum, carry);\n    assign sum   = a ^ b;\n    assign carry = a & b;\nendmodule\n\nmodule tb_selfcheck;\n    reg a, b;\n    wire sum, carry;\n    integer errors = 0;\n    half_adder dut (.a(a), .b(b), .sum(sum), .carry(carry));\n    task check_ha(input ea, input eb);\n        begin\n            a = ea; b = eb; #5;\n            if ({carry, sum} !== (ea + eb)) begin\n                $display(\"ERROR: a=%b b=%b got=%b%b\", a, b, carry, sum);\n                errors = errors + 1;\n            end\n        end\n    endtask\n    initial begin\n        check_ha(1'b0, 1'b0); check_ha(1'b1, 1'b1);\n        if (errors == 0) $display(\"PASS\");\n        $finish;\n    end\nendmodule\n",
            "playground_template": "full_adder",
            "exercise": {
                "prompt": "Why can 'if (dut_out != 1'b1) $display(\"FAIL\");' miss a bug where dut_out is 1'bx?",
                "options": [
                    "(1'bx != 1'b1) evaluates to 1'bx, which 'if' treats as false!",
                    "!= only works on wires, not regs",
                    "Icarus Verilog converts 1'bx to 1'b1 automatically",
                    "!= compares string ASCII values"
                ],
                "correct_index": 0,
                "explanation": "Logical equality (== / !=) propagates X; inside 'if', X is not true, so the error branch is skipped. Use !== / === instead."
            }
        }
    },
    {
        "slug": "systemverilog-fundamentals",
        "title": "SystemVerilog Fundamentals (-g2012)",
        "order_index": 16,
        "category": "SystemVerilog",
        "difficulty": "advanced",
        "estimated_minutes": 25,
        "summary": "Unified 'logic' type, always_comb / always_ff / always_latch, enum state encodings, and Icarus Verilog -g2012 support notes.",
        "content": {
            "explanation": [
                "SystemVerilog (IEEE 1800) modernizes Verilog-2005 with clearer hardware intent. The unified 'logic' type replaces most 'wire' vs 'reg' confusion (usable in both continuous assigns and single-driver always blocks).",
                "Specialized procedural blocks prevent subtle RTL bugs: 'always_comb' replaces 'always @(*)' and catches multiple-driver errors; 'always_ff @(posedge clk)' explicitly declares sequential flip-flops; 'enum' provides strongly-typed state names.",
                "Compatibility note in VIDORA: Select 'SystemVerilog (-g2012)' in the RTL Playground toolbar to enable Icarus Verilog 12's -g2012 support for logic, always_comb, always_ff, and typedef enum. Advanced verification features like UVM, constrained randomization, and full SVA properties are not supported by Icarus Verilog."
            ],
            "syntax_notes": [
                "logic: Single-driver 4-state signal replacing wire/reg in most RTL.",
                "always_comb / always_ff @(posedge clk): Self-documenting synthesis intent.",
                "typedef enum logic [1:0] {IDLE, RUN, DONE} state_t;"
            ],
            "diagram_type": "sv_vs_v2005",
            "expected_behavior": "Compiles cleanly under Icarus Verilog '-g2012' mode and produces clean state waveforms.",
            "code_example": "`timescale 1ns/1ps\nmodule sv_fsm (\n    input  logic clk,\n    input  logic rst_n,\n    input  logic start,\n    output logic busy\n);\n    typedef enum logic [1:0] {IDLE=2'd0, RUN=2'd1, DONE=2'd2} state_t;\n    state_t state, next_state;\n\n    always_ff @(posedge clk) begin\n        if (!rst_n) state <= IDLE;\n        else        state <= next_state;\n    end\n\n    always_comb begin\n        next_state = state;\n        case (state)\n            IDLE: if (start) next_state = RUN;\n            RUN:  next_state = DONE;\n            DONE: next_state = IDLE;\n            default: next_state = IDLE;\n        endcase\n        busy = (state == RUN);\n    end\nendmodule\n",
            "playground_template": "fsm",
            "exercise": {
                "prompt": "Which SystemVerilog block communicates to both readers and tools that the logic inside represents purely combinational hardware?",
                "options": [
                    "always_ff",
                    "always_comb",
                    "initial",
                    "always_latch"
                ],
                "correct_index": 1,
                "explanation": "always_comb automatically infers the full sensitivity list and enforces single-driver combinational semantics."
            }
        }
    }
]


CHALLENGES_DATA = [
    {
        "slug": "and-gate",
        "title": "1. 2-Input AND Gate",
        "order_index": 1,
        "difficulty": "beginner",
        "category": "Logic Gates",
        "problem_statement": "Implement a 2-input combinational AND gate named `and_gate`.",
        "input_spec": "`input wire a`, `input wire b` (1-bit binary inputs)",
        "output_spec": "`output wire y` (1-bit output equal to `a & b`)",
        "expected_behavior": "Output `y` must be 1 if and only if both `a` and `b` are 1; otherwise 0.",
        "starter_code": "`timescale 1ns/1ps\nmodule and_gate (\n    input  wire a,\n    input  wire b,\n    output wire y\n);\n    // TODO: Assign y to a AND b\n    \nendmodule\n",
        "evaluation_criteria": "Tested against all 4 input combinations (00, 01, 10, 11) with strict 4-state equality.",
        "private_testbench_path": "challenges/tb_01_and_gate.v"
    },
    {
        "slug": "or-gate",
        "title": "2. 2-Input OR Gate",
        "order_index": 2,
        "difficulty": "beginner",
        "category": "Logic Gates",
        "problem_statement": "Implement a 2-input combinational OR gate named `or_gate`.",
        "input_spec": "`input wire a`, `input wire b`",
        "output_spec": "`output wire y`",
        "expected_behavior": "Output `y` must be 1 whenever at least one of `a` or `b` is 1; 0 when both are 0.",
        "starter_code": "`timescale 1ns/1ps\nmodule or_gate (\n    input  wire a,\n    input  wire b,\n    output wire y\n);\n    // TODO: Assign y to a OR b\n    \nendmodule\n",
        "evaluation_criteria": "Tested exhaustively across all 4 input combinations.",
        "private_testbench_path": "challenges/tb_02_or_gate.v"
    },
    {
        "slug": "not-gate",
        "title": "3. Inverter (NOT Gate)",
        "order_index": 3,
        "difficulty": "beginner",
        "category": "Logic Gates",
        "problem_statement": "Implement a 1-bit inverter module named `not_gate`.",
        "input_spec": "`input wire a`",
        "output_spec": "`output wire y`",
        "expected_behavior": "Output `y` must be the bitwise logical inversion of `a` (`1` -> `0`, `0` -> `1`).",
        "starter_code": "`timescale 1ns/1ps\nmodule not_gate (\n    input  wire a,\n    output wire y\n);\n    // TODO: Implement inverter\n    \nendmodule\n",
        "evaluation_criteria": "Verified on inputs 0 and 1.",
        "private_testbench_path": "challenges/tb_03_not_gate.v"
    },
    {
        "slug": "half-adder",
        "title": "4. 1-Bit Half Adder",
        "order_index": 4,
        "difficulty": "beginner",
        "category": "Combinational Arithmetic",
        "problem_statement": "Design a 1-bit Half Adder `half_adder` that computes the sum and carry-out of two 1-bit inputs.",
        "input_spec": "`input wire a`, `input wire b`",
        "output_spec": "`output wire sum`, `output wire carry`",
        "expected_behavior": "`sum = a ^ b` and `carry = a & b`.",
        "starter_code": "`timescale 1ns/1ps\nmodule half_adder (\n    input  wire a,\n    input  wire b,\n    output wire sum,\n    output wire carry\n);\n    // TODO: Compute sum and carry\n    \nendmodule\n",
        "evaluation_criteria": "Verified exhaustively on all 4 binary input combinations.",
        "private_testbench_path": "challenges/tb_04_half_adder.v"
    },
    {
        "slug": "full-adder",
        "title": "5. 1-Bit Full Adder",
        "order_index": 5,
        "difficulty": "beginner",
        "category": "Combinational Arithmetic",
        "problem_statement": "Design a 1-bit Full Adder `full_adder` adding `a`, `b`, and carry-in `cin`.",
        "input_spec": "`input wire a`, `input wire b`, `input wire cin`",
        "output_spec": "`output wire sum`, `output wire cout`",
        "expected_behavior": "`{cout, sum}` equals the 2-bit arithmetic sum `a + b + cin`.",
        "starter_code": "`timescale 1ns/1ps\nmodule full_adder (\n    input  wire a,\n    input  wire b,\n    input  wire cin,\n    output wire sum,\n    output wire cout\n);\n    // TODO: Implement full adder logic\n    \nendmodule\n",
        "evaluation_criteria": "Verified exhaustively across all 8 input vectors (000..111).",
        "private_testbench_path": "challenges/tb_05_full_adder.v"
    },
    {
        "slug": "mux-4to1",
        "title": "6. 4:1 Multiplexer",
        "order_index": 6,
        "difficulty": "beginner",
        "category": "Combinational Routing",
        "problem_statement": "Implement a 4-to-1 multiplexer `mux4to1` that routes one bit of 4-bit vector `d` to output `y` based on 2-bit select `sel`.",
        "input_spec": "`input wire [3:0] d`, `input wire [1:0] sel`",
        "output_spec": "`output reg y` (or `output wire y`)",
        "expected_behavior": "`y` equals `d[0]` when `sel==2'b00`, `d[1]` for `2'b01`, `d[2]` for `2'b10`, and `d[3]` for `2'b11`.",
        "starter_code": "`timescale 1ns/1ps\nmodule mux4to1 (\n    input  wire [3:0] d,\n    input  wire [1:0] sel,\n    output reg        y\n);\n    // TODO: Select d[sel]\n    \nendmodule\n",
        "evaluation_criteria": "Tested across alternating data patterns (4'b1010 and 4'b0101) for all 4 select codes.",
        "private_testbench_path": "challenges/tb_06_mux4to1.v"
    },
    {
        "slug": "decoder-2to4",
        "title": "7. 2-to-4 Active-High Decoder with Enable",
        "order_index": 7,
        "difficulty": "beginner",
        "category": "Combinational Routing",
        "problem_statement": "Design a 2-to-4 line decoder `decoder2to4` with an active-high enable `en`.",
        "input_spec": "`input wire [1:0] a`, `input wire en`",
        "output_spec": "`output reg [3:0] y`",
        "expected_behavior": "When `en == 0`, `y` is `4'b0000`. When `en == 1`, only bit `y[a]` is 1 (`4'b0001 << a`).",
        "starter_code": "`timescale 1ns/1ps\nmodule decoder2to4 (\n    input  wire [1:0] a,\n    input  wire       en,\n    output reg  [3:0] y\n);\n    // TODO: Implement 2-to-4 decoder\n    \nendmodule\n",
        "evaluation_criteria": "Checks disabled output (`4'b0000`) and all 4 one-hot decoded outputs.",
        "private_testbench_path": "challenges/tb_07_decoder2to4.v"
    },
    {
        "slug": "counter-4bit",
        "title": "8. 4-Bit Synchronous Up-Counter",
        "order_index": 8,
        "difficulty": "intermediate",
        "category": "Sequential Logic",
        "problem_statement": "Implement a 4-bit synchronous up-counter `counter4` with synchronous active-low reset (`rst_n`) and count enable (`en`).",
        "input_spec": "`input wire clk`, `input wire rst_n`, `input wire en`",
        "output_spec": "`output reg [3:0] count`",
        "expected_behavior": "On `posedge clk`, if `!rst_n` then `count <= 4'd0`; else if `en` then `count <= count + 4'd1`; otherwise hold.",
        "starter_code": "`timescale 1ns/1ps\nmodule counter4 (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    output reg  [3:0] count\n);\n    // TODO: Implement clocked 4-bit counter\n    \nendmodule\n",
        "evaluation_criteria": "Verifies reset to 0, counting to 5, hold when en=0, and wrap-around from 15 to 0.",
        "private_testbench_path": "challenges/tb_08_counter4.v"
    },
    {
        "slug": "shift-register",
        "title": "9. 4-Bit Serial-In Parallel-Out Shift Register",
        "order_index": 9,
        "difficulty": "intermediate",
        "category": "Sequential Logic",
        "problem_statement": "Implement a 4-bit SIPO shift register `shift_reg4` that shifts left on `posedge clk` when `en` is high, feeding `din` into `q[0]`.",
        "input_spec": "`input wire clk`, `input wire rst_n`, `input wire en`, `input wire din`",
        "output_spec": "`output reg [3:0] q`",
        "expected_behavior": "On `posedge clk`, if `!rst_n` then `q <= 4'b0000`; else if `en` then `q <= {q[2:0], din}`.",
        "starter_code": "`timescale 1ns/1ps\nmodule shift_reg4 (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    input  wire       din,\n    output reg  [3:0] q\n);\n    // TODO: Implement shift register\n    \nendmodule\n",
        "evaluation_criteria": "Verifies reset clear, serial shifting of bit sequence 1-0-1-1 to 4'b1011, and hold when en=0.",
        "private_testbench_path": "challenges/tb_09_shift_reg4.v"
    },
    {
        "slug": "sequence-detector",
        "title": "10. Overlapping '101' Sequence Detector",
        "order_index": 10,
        "difficulty": "intermediate",
        "category": "FSM",
        "problem_statement": "Design a Moore sequence detector `seq_detector_101` that asserts `detected = 1` whenever the last three serial bits sampled on `din` are `1 -> 0 -> 1` (overlapping sequences supported).",
        "input_spec": "`input wire clk`, `input wire rst_n`, `input wire din`",
        "output_spec": "`output reg detected`",
        "expected_behavior": "Reset drives `detected=0`. Overlapping stream `1, 0, 1, 0, 1` asserts `detected=1` after the 3rd bit AND again after the 5th bit.",
        "starter_code": "`timescale 1ns/1ps\nmodule seq_detector_101 (\n    input  wire clk,\n    input  wire rst_n,\n    input  wire din,\n    output reg  detected\n);\n    // TODO: Implement Moore 101 overlapping FSM\n    \nendmodule\n",
        "evaluation_criteria": "Checks reset, partial prefix 10 rejection, 101 detection, and overlapping 10101 detection.",
        "private_testbench_path": "challenges/tb_10_seq_detector.v"
    },
    {
        "slug": "fsm-design",
        "title": "11. 3-State Controller FSM",
        "order_index": 11,
        "difficulty": "intermediate",
        "category": "FSM",
        "problem_statement": "Implement a 3-state controller `fsm_controller` with states `IDLE (2'b00)`, `ACTIVE (2'b01)`, and `DONE (2'b10)`.",
        "input_spec": "`input wire clk`, `input wire rst_n`, `input wire go`",
        "output_spec": "`output reg [1:0] state_out`",
        "expected_behavior": "Reset enters `IDLE (2'b00)`. From `IDLE`, if `go==1` transition to `ACTIVE (2'b01)`, else stay in `IDLE`. From `ACTIVE`, unconditionally transition to `DONE (2'b10)` on next clock. From `DONE`, unconditionally return to `IDLE (2'b00)`.",
        "starter_code": "`timescale 1ns/1ps\nmodule fsm_controller (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       go,\n    output reg  [1:0] state_out\n);\n    // TODO: Implement IDLE -> ACTIVE -> DONE -> IDLE FSM\n    \nendmodule\n",
        "evaluation_criteria": "Verifies reset state, idle hold when go=0, and full IDLE->ACTIVE->DONE->IDLE cycle.",
        "private_testbench_path": "challenges/tb_11_fsm_design.v"
    },
    {
        "slug": "sync-fifo",
        "title": "12. Parameterized Synchronous FIFO",
        "order_index": 12,
        "difficulty": "advanced",
        "category": "Memory & Architecture",
        "problem_statement": "Design a parameterized synchronous FIFO `sync_fifo` (`DATA_WIDTH=8`, `DEPTH=4` by default) supporting synchronous `wr_en`, `rd_en`, `full`, and `empty` status flags.",
        "input_spec": "`input wire clk`, `input wire rst_n`, `input wire wr_en`, `input wire rd_en`, `input wire [DATA_WIDTH-1:0] din`",
        "output_spec": "`output reg [DATA_WIDTH-1:0] dout`, `output wire full`, `output wire empty`",
        "expected_behavior": "Reset sets `empty=1, full=0`. Writes when `!full` store `din` in FIFO order. Extra writes while `full` are ignored. Reads when `!empty` update `dout` on `posedge clk` in FIFO order.",
        "starter_code": "`timescale 1ns/1ps\nmodule sync_fifo #(\n    parameter DATA_WIDTH = 8,\n    parameter DEPTH      = 4\n) (\n    input  wire                  clk,\n    input  wire                  rst_n,\n    input  wire                  wr_en,\n    input  wire                  rd_en,\n    input  wire [DATA_WIDTH-1:0] din,\n    output reg  [DATA_WIDTH-1:0] dout,\n    output wire                  full,\n    output wire                  empty\n);\n    // TODO: Implement memory array, write/read pointers, and count/flags\n    \nendmodule\n",
        "evaluation_criteria": "Verifies reset flags, full assertion after 4 writes, overflow protection, FIFO ordering on 4 reads, and empty assertion.",
        "private_testbench_path": "challenges/tb_12_sync_fifo.v"
    }
]


def seed_learning_and_challenges(db: Session) -> None:
    """Upsert all 16 lessons and 12 challenges cleanly on startup."""
    from sqlalchemy.exc import IntegrityError

    for item in LESSONS_DATA:
        existing = db.query(Lesson).filter(Lesson.slug == item["slug"]).first()
        merged_content = {**item["content"], **LESSON_ENRICHMENTS.get(item["slug"], {})}
        detailed = DETAILED_STUDY_NOTES.get(item["slug"])
        if detailed:
            merged_content["detailed_notes"] = detailed
        content_json = json.dumps(merged_content)
        if existing:
            existing.title = item["title"]
            existing.order_index = item["order_index"]
            existing.category = item["category"]
            existing.difficulty = item["difficulty"]
            existing.estimated_minutes = item["estimated_minutes"]
            existing.summary = item["summary"]
            existing.content_json = content_json
        else:
            db.add(
                Lesson(
                    slug=item["slug"],
                    title=item["title"],
                    order_index=item["order_index"],
                    category=item["category"],
                    difficulty=item["difficulty"],
                    estimated_minutes=item["estimated_minutes"],
                    summary=item["summary"],
                    content_json=content_json,
                )
            )

    for ch in CHALLENGES_DATA:
        existing = db.query(Challenge).filter(Challenge.slug == ch["slug"]).first()
        if existing:
            existing.title = ch["title"]
            existing.order_index = ch["order_index"]
            existing.difficulty = ch["difficulty"]
            existing.category = ch["category"]
            existing.problem_statement = ch["problem_statement"]
            existing.input_spec = ch["input_spec"]
            existing.output_spec = ch["output_spec"]
            existing.expected_behavior = ch["expected_behavior"]
            existing.starter_code = ch["starter_code"]
            existing.evaluation_criteria = ch["evaluation_criteria"]
            existing.private_testbench_path = ch["private_testbench_path"]
        else:
            db.add(Challenge(**ch))

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
