"""Detailed technical curriculum enrichments and LeetCode-style challenge metadata."""

from __future__ import annotations

LESSON_ENRICHMENTS = {
    "intro-digital-design": {
        "learning_objectives": [
            "Distinguish 4-state digital logic values (0, 1, X, Z) in simulation and hardware.",
            "Contrast combinational circuits (zero state) against sequential edge-triggered circuits.",
            "Trace setup/hold timing boundaries between two clocked flip-flop stages.",
        ],
        "deep_dive_sections": [
            {
                "title": "Why Hardware Simulators Need 4 States (0, 1, X, Z)",
                "body": (
                    "Real silicon gates do not start cleanly initialized at power-up. Flip-flops without reset hold 'X' (unknown) until driven, "
                    "and shared buses with two active conflicting drivers also resolve to 'X' (contention). High-impedance 'Z' represents an "
                    "electrically disconnected tri-state driver—essential for bidirectional I/O pads and multi-master buses."
                ),
                "key_takeaway": "In Verilog, '===' tests 4-state identity including X/Z, while '==' returns X if either operand contains X or Z.",
            },
            {
                "title": "Synchronous Timing Path & Pipeline Boundary",
                "body": (
                    "Every synchronous register-to-register path follows: Launch FF (Clk-to-Q delay) -> Combinational Cloud (propagation delay) -> "
                    "Capture FF (must arrive Setup time before the next posedge clk, and remain stable Hold time after posedge clk). Keeping paths "
                    "short and purely synchronous lets static timing analyzers verify Fmax cleanly."
                ),
                "key_takeaway": "Never mix asynchronous gating clocks inside datapath combinational logic; gate data with clock-enable signals instead.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Using '==' instead of '===' when checking reset values in testbenches",
                "consequence": "If DUT outputs X, 'if (y == 0)' evaluates to X (false), silently hiding uninitialized failures unless explicitly checked.",
                "fix": "Compare with '===' or '!==' inside testbench checkers: if (y !== 1'b0) $display(\"FAIL\");",
            },
            {
                "mistake": "Using software sequential thinking for hardware gates",
                "consequence": "Expecting two continuous 'assign' lines to execute top-to-bottom rather than concurrently.",
                "fix": "Model hardware as interconnected parallel blocks updating simultaneously.",
            },
        ],
        "interview_notes": [
            "What causes metastability? Violating setup or hold time when sampling an asynchronous external input with a flip-flop.",
            "How do you cross clock domains for a single-bit control signal? Use a 2-flip-flop synchronizer chain.",
        ],
        "related_challenge_slug": "and-gate",
        "suggested_questions": [
            "What is the exact difference between X and Z in hardware simulation?",
            "Explain how combinational propagation delay limits maximum clock frequency.",
            "Why should testbenches use === instead of ==?",
            "Walk me through the logic_intro code example.",
        ],
    },
    "intro-hdl": {
        "learning_objectives": [
            "Separate concurrent hardware blocks (assign / always) from procedural testbench stimulus (initial).",
            "Identify synthesizable RTL constructs versus simulation-only constructs (#delays, $display, $dumpfile).",
            "Understand how RTL compiles into simulation events versus synthesized LUTs/flip-flops.",
        ],
        "deep_dive_sections": [
            {
                "title": "Concurrency vs Sequential Software",
                "body": (
                    "Every 'assign' statement, module instantiation, and 'always' block inside a module runs independently and concurrently. "
                    "Within an 'always' or 'initial' block, statements execute sequentially relative to that block, while multiple blocks run "
                    "in parallel driven by signal events."
                ),
                "key_takeaway": "Order of separate 'always' blocks inside a module does not affect hardware behavior.",
            },
            {
                "title": "Synthesizable Subset vs Testbench Constructs",
                "body": (
                    "Synthesis tools (Yosys, Vivado, Design Compiler) map 'assign', 'always @(*)', and 'always @(posedge clk)' into physical gates and flip-flops. "
                    "Delays like '#10', 'initial' stimulus blocks (outside FPGA ROM init), 'forever', '$finish', and '$display' have no physical gate equivalent and are ignored or rejected during synthesis."
                ),
                "key_takeaway": "Keep RTL design files strictly synthesizable; place #delays and VCD commands strictly in testbench files.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Putting '#5' inside synthesizable DUT RTL logic",
                "consequence": "Synthesis tools strip '#5', causing post-synthesis hardware to behave differently from pre-synthesis simulation.",
                "fix": "Model physical cycle delays using flip-flops clocked by 'posedge clk', never '#delays' inside RTL.",
            },
        ],
        "interview_notes": [
            "Why is Verilog considered both a modeling language and a synthesis description language?",
            "What happens inside an EDA simulator event queue (active, inactive, NBA, monitor regions)?",
        ],
        "related_challenge_slug": "or-gate",
        "suggested_questions": [
            "Why can't synthesis tools build a #10ns delay into gates?",
            "How do multiple always blocks execute at the same simulation timestamp?",
            "Which parts of a Verilog testbench are non-synthesizable?",
        ],
    },
    "verilog-syntax": {
        "learning_objectives": [
            "Write ANSI-C style (Verilog-2001/2005) module port headers and parameterized modules cleanly.",
            "Instantiate sub-modules safely using named port connections ('.port(sig)').",
            "Configure '`timescale' directives without introducing cross-module timing scale mismatches.",
        ],
        "deep_dive_sections": [
            {
                "title": "Named vs Positional Port Mapping",
                "body": (
                    "Positional mapping ('full_adder u0 (a, b, cin, sum, cout);') silently swaps wires if anyone reorders ports in the child module. "
                    "Named mapping ('full_adder u0 (.a(sig_a), .b(sig_b), ...);') binds explicitly by port name and enables `-Wall` tools to flag missing connections."
                ),
                "key_takeaway": "Always use named port association in hierarchical RTL designs.",
            },
            {
                "title": "Parameters vs Localparams",
                "body": (
                    "'parameter' defines compile-time configurable widths or depths overrideable by instantiating parents ('#( .WIDTH(16) )'). "
                    "'localparam' declares module-private constants (like FSM state encodings) that parents cannot accidentally overwrite."
                ),
                "key_takeaway": "Expose configuration via 'parameter' and lock internal encodings with 'localparam'.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Putting a semicolon inside the last item of an ANSI port list before ');'",
                "consequence": "Triggers syntax errors during compilation.",
                "fix": "Separate ANSI ports with commas ',' and place ';' only after the closing parenthesis ');'.",
            },
            {
                "mistake": "Omitting '`timescale' in some files while specifying it in others",
                "consequence": "Icarus Verilog emits timescale warnings and delays may differ by 1000x across files.",
                "fix": "Place '`timescale 1ns/1ps' consistently at line 1 of RTL and testbench files.",
            },
        ],
        "interview_notes": [
            "Compare Verilog-1995 vs Verilog-2001 ANSI port declarations.",
            "What is the difference between `define, parameter, and localparam?",
        ],
        "related_challenge_slug": "not-gate",
        "suggested_questions": [
            "When should I use parameter vs localparam?",
            "Why is named port mapping safer than positional port mapping?",
            "How do parameterized widths scale modules without duplicating RTL?",
        ],
    },
    "data-types": {
        "learning_objectives": [
            "Choose correctly between 'wire' (continuous drivers) and 'reg' (procedural assignments) in Verilog-2005.",
            "Work with packed bit vectors ([MSB:LSB]), signed arithmetic ('signed'), and unpacked memory arrays.",
            "Understand MSB-to-LSB bit slicing and endianness conventions.",
        ],
        "deep_dive_sections": [
            {
                "title": "The Golden 'wire' vs 'reg' Rule in Verilog-2005",
                "body": (
                    "'wire' represents a structural net driven continuously by an 'assign' statement or a submodule output port. "
                    "'reg' does NOT automatically mean flip-flop—it simply means a variable assigned inside a procedural block ('always' or 'initial'). "
                    "Whether a 'reg' becomes combinational gates or physical flip-flops depends solely on the sensitivity list ('always @(*)' vs 'always @(posedge clk)')."
                ),
                "key_takeaway": "Left-hand side of 'assign' -> wire. Left-hand side inside 'always'/'initial' -> reg.",
            },
            {
                "title": "Packed Vectors vs Unpacked Arrays",
                "body": (
                    "In 'reg [7:0] byte_val;', the '[7:0]' before the name is packed vector width (one 8-bit bus). "
                    "In 'reg [7:0] mem [0:15];', '[0:15]' after the name declares an unpacked array of 16 separate 8-bit words. "
                    "In Verilog-2005, arithmetic works directly on packed vectors, while unpacked memories must be indexed word-by-word."
                ),
                "key_takeaway": "Always declare buses as '[WIDTH-1:0] sig' so index 0 is the LSB.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Driving an 'output wire' inside an 'always' block",
                "consequence": "Compilation error: '<signal> is not a valid l-value for procedural assignment'.",
                "fix": "Change the port to 'output reg <signal>' (or SystemVerilog 'output logic <signal>').",
            },
            {
                "mistake": "Forgetting 'signed' on negative operands during extension/comparison",
                "consequence": "Verilog performs unsigned zero-extension, breaking '<' comparisons on 2's complement numbers.",
                "fix": "Declare operands as 'signed' consistently when modeling signed DSP/ALU paths.",
            },
        ],
        "interview_notes": [
            "Does 'reg' always synthesize into a flip-flop? Explain with an always @(*) counter-example.",
            "How does Verilog handle bit truncation or zero/sign extension across unequal assignment widths?",
        ],
        "related_challenge_slug": "half-adder",
        "suggested_questions": [
            "Does declaring a signal as reg always create a flip-flop?",
            "Why did I get 'not a valid l-value for procedural assignment'?",
            "What is the difference between reg [7:0] a and reg a [0:7]?",
        ],
    },
    "operators": {
        "learning_objectives": [
            "Differentiate bitwise ('&', '|', '^', '~') from logical ('&&', '||', '!') and reduction ('&vec', '^vec') operators.",
            "Use concatenation '{a, b}' and replication '{N{bit}}' cleanly for sign extension and zero padding.",
            "Understand arithmetic shift ('>>>') vs logical shift ('>>') on signed vs unsigned buses.",
        ],
        "deep_dive_sections": [
            {
                "title": "Bitwise vs Logical vs Reduction Operators",
                "body": (
                    "Bitwise 'a & b' returns an N-bit vector operating bit-by-bit. Logical 'a && b' reduces each operand to 1 true/false boolean and returns 1 bit. "
                    "Unary reduction '^bus' XORs every bit of 'bus' together into 1 parity bit—extremely compact for parity checkers or zero-detect ('~|bus' is NOR-reduction)."
                ),
                "key_takeaway": "Use '!' / '&&' / '||' in 'if' conditions and '~' / '&' / '|' on multi-bit data vectors.",
            },
            {
                "title": "Sign Extension via Replication",
                "body": (
                    "To sign-extend an 8-bit signed vector 'val[7:0]' to 16 bits cleanly without width warnings: "
                    "'wire [15:0] ext = {{8{val[7]}}, val};'. This duplicates bit 7 eight times in hardware using zero LUTs—pure wiring!"
                ),
                "key_takeaway": "Concatenation and slicing consume zero silicon gates; they are pure wire routing.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Writing '~valid' instead of '!valid' on multi-bit signals",
                "consequence": "Bitwise '~(4'b0101)' is '4'b1010' (truthy!), whereas logical '!(4'b0101)' is '1'b0'.",
                "fix": "Use logical '!' for boolean conditions and bitwise '~' for signal inversion.",
            },
        ],
        "interview_notes": [
            "How do you compute even parity or detect all-ones on an N-bit bus with one Verilog operator?",
            "Why does '>>>' sometimes perform a logical zero-fill shift instead of arithmetic sign-fill?",
        ],
        "related_challenge_slug": "full-adder",
        "suggested_questions": [
            "What is the difference between &bus and a & b?",
            "How do I sign-extend a 4-bit value to 8 bits using replication?",
            "Why does unsigned vs signed affect >>> arithmetic right shift?",
        ],
    },
    "combinational-logic": {
        "learning_objectives": [
            "Design glitch-free combinational blocks with 'always @(*)' and blocking '=' assignments.",
            "Prevent unintended level-sensitive latches by guaranteeing every path assigns every output.",
            "Build multiplexers, decoders, encoders, and adders using 'case', 'if/else', and 'assign'.",
        ],
        "deep_dive_sections": [
            {
                "title": "How Unintended Latches Happen (and How to Eliminate Them)",
                "body": (
                    "In 'always @(*)', if an 'if' has no 'else' (or a 'case' omits a branch without a pre-default), hardware synthesis "
                    "must remember the previous output value when the missing condition occurs—inferring a transparent D-latch! "
                    "Latches complicate static timing analysis and glitch easily."
                ),
                "key_takeaway": "Assign safe default values to EVERY combinational variable at the top of 'always @(*)' before 'if'/'case'.",
            },
            {
                "title": "Priority Logic ('if-else-if') vs Parallel Mux ('case')",
                "body": (
                    "Chained 'if / else if / else' expresses priority-encoded hardware (first match wins, deepest condition has longest critical path). "
                    "A full mutually-exclusive 'case (sel)' with all cases covered maps cleanly to a flat balanced multiplexer tree."
                ),
                "key_takeaway": "Use 'case' with 'default:' for symmetric routing/decoders and 'if/else' when priority is intentionally required.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Listing incomplete sensitivity signals manually like 'always @(sel)' instead of 'always @(*)'",
                "consequence": "Simulation ignores changes on unlisted inputs (e.g. d0..d3), creating simulation-vs-synthesis mismatch!",
                "fix": "Always write 'always @(*)' (or SystemVerilog 'always_comb').",
            },
        ],
        "interview_notes": [
            "Give three coding habits that prevent inferred latches in combinational always blocks.",
            "What is the difference between case, casex, and casez in synthesis?",
        ],
        "related_challenge_slug": "mux-4to1",
        "suggested_questions": [
            "Why are inferred latches avoided in synchronous ASIC/FPGA RTL?",
            "How does assigning defaults at the start of always @(*) prevent latches?",
            "When is if/else better than case?",
        ],
    },
    "sequential-logic": {
        "learning_objectives": [
            "Implement positive-edge-triggered flip-flops with synchronous or asynchronous reset.",
            "Apply non-blocking '<=' strictly in edge-triggered blocks to eliminate simulation race conditions.",
            "Trace clock-edge sampling and hold cycles accurately on waveforms.",
        ],
        "deep_dive_sections": [
            {
                "title": "Blocking '=' vs Non-Blocking '<=' Race Prevention",
                "body": (
                    "At a rising clock edge, ALL right-hand sides of '<=' in all active 'always @(posedge clk)' blocks are evaluated simultaneously using "
                    "pre-clock values before ANY left-hand side updates. With blocking '=', evaluation order depends on which 'always' block the simulator runs first—"
                    "producing chain-reaction shift-through bugs!"
                ),
                "key_takeaway": "Rule: Edge-triggered 'always @(posedge clk)' -> ALWAYS use '<='. Combinational 'always @(*)' -> ALWAYS use '='.",
            },
            {
                "title": "Synchronous vs Asynchronous Reset",
                "body": (
                    "Synchronous reset ('always @(posedge clk) if (!rst_n) ...') samples reset only at clock edges, simplifying timing and avoiding reset glitches. "
                    "Asynchronous reset ('always @(posedge clk or negedge rst_n) if (!rst_n) ...') resets immediately even without a running clock, requiring clean reset-release synchronization."
                ),
                "key_takeaway": "FPGA designs commonly favor synchronous active-high/low resets unless clock-less reset is needed.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Driving the same register from two separate 'always @(posedge clk)' blocks",
                "consequence": "Multi-driver contention (resolved to X in simulation and rejected by synthesis).",
                "fix": "Each register signal must have exactly ONE driving 'always' block.",
            },
        ],
        "interview_notes": [
            "Write a 2-register swap in one clock cycle using '<=' vs '=' and trace both outcomes.",
            "What is reset recovery and removal timing?",
        ],
        "related_challenge_slug": "counter-4bit",
        "suggested_questions": [
            "Why does blocking '=' break a 2-stage pipeline or shift register?",
            "When should I choose synchronous reset vs asynchronous reset?",
            "Can one reg be updated in two always @(posedge clk) blocks?",
        ],
    },
    "registers": {
        "learning_objectives": [
            "Build N-bit parallel registers with active-low reset and synchronous clock-enable.",
            "Understand why clock-enable muxing ('if (en) q <= d;') outperforms gated clocks ('clk & en').",
            "Construct multi-cycle register banks and shadow/pipeline staging registers.",
        ],
        "deep_dive_sections": [
            {
                "title": "Clock Enable vs Clock Gating",
                "body": (
                    "Writing 'always @(posedge clk) if (en) q <= d;' infers a clean DFF with an enable pin (or feedback mux q <= en ? d : q) on a clean global clock tree. "
                    "ANDing 'clk & en' manually in RTL introduces clock skew, hold violations, and glitches unless replaced by ASIC Integrated Clock Gating (ICG) cells."
                ),
                "key_takeaway": "Keep 'clk' pure and use synchronous 'if (en)' signals for state hold.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Forgetting explicit reset when simulation initializes registers to X",
                "consequence": "Downstream logic propagates X indefinitely until written.",
                "fix": "Include synchronous or asynchronous reset to deterministic initial values.",
            },
        ],
        "interview_notes": [
            "How does an FPGA flip-flop implement clock enable without gating the clock line?",
        ],
        "related_challenge_slug": "counter-4bit",
        "suggested_questions": [
            "Why is gating clk with an AND gate dangerous in RTL?",
            "What happens to q when rst_n=1 and en=0 in reg_en?",
        ],
    },
    "counters": {
        "learning_objectives": [
            "Implement synchronous binary up/down, modulo-N, and saturating counters.",
            "Avoid overflow/width truncation bugs when adding constants (e.g. + 4'd1).",
            "Generate terminal count ('max_tick') strobes cleanly as combinational or registered outputs.",
        ],
        "deep_dive_sections": [
            {
                "title": "Modulo-N vs Free-Running 2^K Counters",
                "body": (
                    "A 4-bit unsigned counter naturally wraps from 4'd15 back to 4'd0 on '+ 4'd1'. "
                    "For arbitrary cycles (like baud-rate dividers modulo 10), compare explicitly: 'if (count == MAX-1) count <= 0; else count <= count + 1;'."
                ),
                "key_takeaway": "Match constant width to counter width (`4'd1`) so `+ 1` never inherits 32-bit integer rules unexpectedly.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Using asynchronous ripple counters (driving FF2 clock from FF1 Q) in FPGA RTL",
                "consequence": "Causes clock-skew timing errors and glitches on decoded counts.",
                "fix": "Always clock every bit of the counter from the same synchronous 'clk'.",
            },
        ],
        "interview_notes": [
            "Design a counter that counts 0 -> 9 -> 0 with synchronous load and terminal-count pulse.",
        ],
        "related_challenge_slug": "counter-4bit",
        "suggested_questions": [
            "How does wrap-around happen automatically at 15 -> 0 in a 4-bit counter?",
            "Why should we use 4'd1 instead of plain 1 when incrementing a 4-bit register?",
        ],
    },
    "shift-registers": {
        "learning_objectives": [
            "Implement SISO, SIPO, PISO, and bidirectional shift registers using bit-slicing concatenation.",
            "Avoid blocking '=' cascade collapse inside shift chains.",
            "Apply shift registers to serial interfaces (SPI/UART), PRBS/LFSRs, and delay pipelines.",
        ],
        "deep_dive_sections": [
            {
                "title": "Concatenation Shifting vs Parallel Assignment",
                "body": (
                    "Left-shift serial-in: 'q <= {q[N-2:0], din};' shifts bits toward MSB while pulling 'din' into q[0]. "
                    "Right-shift serial-in: 'q <= {din, q[N-1:1]};' feeds 'din' into q[N-1]. Both compile to N chained flip-flops with zero combinational gates between stages!"
                ),
                "key_takeaway": "With '<=', all stages read the prior cycle's values cleanly on every rising edge.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Writing separate blocking assignments 'q1 = din; q2 = q1; q3 = q2;' on posedge clk",
                "consequence": "All flip-flops collapse to the immediate input value in 1 cycle instead of shifting across 3 cycles.",
                "fix": "Always use '<=' ('q <= {q[2:0], din};').",
            },
        ],
        "interview_notes": [
            "Convert a serial-in 4-bit shift register into a Galois or Fibonacci LFSR.",
        ],
        "related_challenge_slug": "shift-register",
        "suggested_questions": [
            "How does {q[2:0], din} shift bits left every clock?",
            "How would I load parallel data into a PISO shift register?",
        ],
    },
    "finite-state-machines": {
        "learning_objectives": [
            "Architect clean 2-always and 3-always Moore and Mealy Finite State Machines.",
            "Compare binary, Gray, and one-hot state encodings for area vs timing.",
            "Guard FSMs against unintended latches and invalid state lock-ups via default assignments.",
        ],
        "deep_dive_sections": [
            {
                "title": "Moore vs Mealy Timing Difference",
                "body": (
                    "In a Moore FSM, outputs depend solely on current 'state', so outputs only change right after a clock edge (glitch-free, 1 cycle latency from input). "
                    "In a Mealy FSM, outputs depend on BOTH 'state' AND live inputs, responding combinationaly in the same cycle inputs change—requiring careful glitch & combinational-loop checks."
                ),
                "key_takeaway": "Prefer Moore FSMs for control interfaces unless 0-cycle same-edge combinational response is strictly required.",
            },
            {
                "title": "3-Always Style + Safe Defaults",
                "body": (
                    "1) Sequential state register: updates 'state <= next_state' on posedge clk.\n"
                    "2) Combinational next-state block: starts with 'next_state = state;' then decodes 'case (state)' with 'default: next_state = IDLE;'.\n"
                    "3) Combinational (or registered!) output block: derives outputs cleanly."
                ),
                "key_takeaway": "Starting always @(*) with 'next_state = state;' makes FSMs latch-free by construction.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Omitting 'next_state = state;' or 'default:' in case (state)",
                "consequence": "Missing conditions infer latches on next_state; cosmic-ray/power glitches lock the FSM in unused encodings.",
                "fix": "Set 'next_state = state;' at the top and add 'default: next_state = IDLE;'.",
            },
        ],
        "interview_notes": [
            "Compare overlapping vs non-overlapping '101' sequence detector state diagrams.",
            "When is one-hot encoding preferred on FPGAs vs binary encoding on ASICs?",
        ],
        "related_challenge_slug": "sequence-detector",
        "suggested_questions": [
            "Why does a Moore machine need one more state than a Mealy machine for a 101 sequence detector?",
            "Walk me through the 3-always blocks in edge_fsm.",
            "How do I register Moore outputs to eliminate even 1 combinational LUT on output?",
        ],
    },
    "memories": {
        "learning_objectives": [
            "Declare 2D unpacked memory arrays and parameterize address/data widths.",
            "Write synchronous read-first vs write-first RAM templates that infer FPGA Block RAM.",
            "Load simulation memory contents via '$readmemh' and '$readmemb'.",
        ],
        "deep_dive_sections": [
            {
                "title": "Synchronous vs Asynchronous Read Inference",
                "body": (
                    "Dedicated SRAM/BRAM hardware macros latch the read address (or data output) on 'posedge clk'. "
                    "Writing 'assign dout = mem[addr];' forces synthesis to abandon BRAM and build huge LUT/mux networks."
                ),
                "key_takeaway": "Keep both memory write AND read under 'always @(posedge clk)' for large memories.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Adding a reset loop clearing 4096 memory locations synchronously",
                "consequence": "Prevents BRAM inference because physical SRAM cells lack global simultaneous reset.",
                "fix": "Reset only control pointers/registers, or initialize via ROM/$readmemh.",
            },
        ],
        "interview_notes": [
            "How do you model a true dual-port RAM with independent read/write clocks?",
        ],
        "related_challenge_slug": "sync-fifo",
        "suggested_questions": [
            "Why can't BRAM have a global synchronous reset loop over all words?",
            "What happens if write and read target the same address on the same posedge clk?",
        ],
    },
    "fifo-architecture": {
        "learning_objectives": [
            "Design a circular-buffer synchronous FIFO with write pointer, read pointer, and full/empty flags.",
            "Compare element-counter FIFO tracking vs extra-MSB pointer-wrap technique.",
            "Handle simultaneous read+write ('wr_en && rd_en') without corrupting occupancy count.",
        ],
        "deep_dive_sections": [
            {
                "title": "Pointer-Wrap Ambiguity: How Do Full & Empty Differ?",
                "body": (
                    "Both when empty AND when completely full, 'wr_ptr == rd_ptr' for a N-entry circular ring! "
                    "There are two classic clean solutions:\n"
                    "1) Extra MSB bit on pointers (ADDR_W+1 bits): empty when 'wr_ptr == rd_ptr'; full when MSBs differ and lower address bits match.\n"
                    "2) Explicit occupancy counter ('count'): updates '+1' on write-only, '-1' on read-only, and holds on simultaneous write+read!"
                ),
                "key_takeaway": "Check '(wr_en && !full)' and '(rd_en && !empty)' separately so occupancy count handles simultaneous read+write cleanly.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Using 'if (wr_en && !full) count <= count + 1; else if (rd_en && !empty) count <= count - 1;'",
                "consequence": "Breaks when 'wr_en' and 'rd_en' are asserted in the same clock cycle—count stays stuck +1 higher!",
                "fix": "Handle 'case ({do_write, do_read})' for 2'b10 (+1), 2'b01 (-1), and 2'b11 / 2'b00 (hold).",
            },
        ],
        "interview_notes": [
            "How does an asynchronous CDC FIFO differ from a synchronous FIFO (Gray-coded pointers)?",
            "How do you calculate minimum FIFO depth for bursty producer/consumer rates?",
        ],
        "related_challenge_slug": "sync-fifo",
        "suggested_questions": [
            "Explain how the extra MSB bit tells full apart from empty.",
            "What happens if wr_en and rd_en both assert on the same clock cycle?",
            "Walk me through the count logic for a DEPTH=4 FIFO.",
        ],
    },
    "testbench-development": {
        "learning_objectives": [
            "Structure self-checking Verilog testbenches with clock generators, reset tasks, and scoreboard assertions.",
            "Sample synchronous DUT outputs safely off-edge (`@(posedge clk); #1;` or `@(negedge clk);`).",
            "Capture clean multi-signal VCD waveforms with '$dumpfile' and '$dumpvars'.",
        ],
        "deep_dive_sections": [
            {
                "title": "Avoiding Stimulus-vs-DUT Race Conditions",
                "body": (
                    "If the testbench drives DUT inputs and checks DUT outputs at the exact same 'posedge clk' timestamp without '#1' or 'negedge', "
                    "the checker may read the OLD value before the DUT's non-blocking '<=' updates take effect! "
                    "Drive inputs right after clock edge ('@(negedge clk)' or '#1' after posedge) and check responses '#1' after posedge."
                ),
                "key_takeaway": "Wait '@(posedge clk); #1;' before inspecting updated synchronous register outputs.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Forgetting '$finish;' when running 'always #5 clk = ~clk;'",
                "consequence": "Simulation runs forever until hitting the sandbox execution timeout.",
                "fix": "Terminate every testbench initial sequence explicitly with '$finish;'.",
            },
            {
                "mistake": "Passing the wrong module name into '$dumpvars(0, wrong_name)'",
                "consequence": "Either fails compilation ('Unable to bind') or dumps empty/incomplete VCD traces.",
                "fix": "Always match '$dumpvars(0, <your_tb_module_name>);'.",
            },
        ],
        "interview_notes": [
            "Why drive testbench stimulus on negedge clk or #1 after posedge clk?",
        ],
        "related_challenge_slug": "half-adder",
        "suggested_questions": [
            "Why should we wait #1 after posedge clk before checking outputs?",
            "Why does my simulation time out when using always #5 clk = ~clk?",
            "What does the 0 mean in $dumpvars(0, tb_top)?",
        ],
    },
    "verification-basics": {
        "learning_objectives": [
            "Build golden reference models and automated pass/fail scoreboards.",
            "Apply constrained-random/exhaustive boundary tests (reset during operation, overflow, empty reads, wrap-around).",
            "Distinguish functional coverage targets from code line coverage.",
        ],
        "deep_dive_sections": [
            {
                "title": "Golden Reference Scoreboarding",
                "body": (
                    "Rather than writing hardcoded expected outputs for 500 cycles, write a simple high-level behavioral reference queue/model inside the testbench, "
                    "feed identical transactions to both DUT and Reference Model, and assert mismatches dynamically."
                ),
                "key_takeaway": "Self-checking testbenches fail loudly with exact cycle timestamp and mismatch details.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Testing only the 'happy path' and skipping reset-while-busy or boundary overflow cases",
                "consequence": "Corner-case FIFO off-by-one or FSM lockups slip into silicon.",
                "fix": "Test simultaneous read/write, full write reject, empty read hold, and mid-transaction reset.",
            },
        ],
        "interview_notes": [
            "What is the difference between code coverage and functional coverage?",
        ],
        "related_challenge_slug": "fsm-design",
        "suggested_questions": [
            "How does a golden reference model verify a FIFO or ALU?",
            "What edge cases should every counter or FIFO testbench include?",
        ],
    },
    "systemverilog-fundamentals": {
        "learning_objectives": [
            "Replace ambiguous 'wire'/'reg' with SystemVerilog 'logic' signals.",
            "Prevent latches and combinational hazards using 'always_comb', 'always_ff', and 'enum'.",
            "Know exactly which SystemVerilog-2012 constructs Icarus Verilog (-g2012) supports.",
        ],
        "deep_dive_sections": [
            {
                "title": "Why 'logic', 'always_comb', and 'always_ff' Exist",
                "body": (
                    "'logic' unifies 'wire' and 'reg' for single-driver nets/variables so switching between 'assign' and 'always' requires zero type edits. "
                    "'always_comb' automatically infers all sensitivity signals AND executes at time 0, while 'always_ff @(posedge clk)' enforces sequential hardware intent."
                ),
                "key_takeaway": "Set project standard to 'SystemVerilog (-g2012)' in Playground or Challenges to compile logic, always_comb, always_ff, and enum.",
            },
        ],
        "common_pitfalls": [
            {
                "mistake": "Compiling SystemVerilog files in default Verilog-2005 (-g2005) mode",
                "consequence": "Fails syntax errors on 'logic', 'always_comb', and 'typedef enum'.",
                "fix": "Select 'SystemVerilog (-g2012)' in the RTL Playground or Challenge toolbar.",
            },
        ],
        "interview_notes": [
            "When can you NOT use 'logic' and must use 'wire' instead? (Multi-driver tri-state buses!)",
        ],
        "related_challenge_slug": "fsm-design",
        "suggested_questions": [
            "When does SystemVerilog still require wire instead of logic?",
            "What advantages does always_comb have over always @(*)?",
            "Which SystemVerilog features work in Icarus Verilog -g2012?",
        ],
    },
}


CHALLENGE_EXTRAS = {
    "and-gate": {
        "tags": ["Combinational", "Logic Gates", "Verilog-2005"],
        "related_lesson_slug": "intro-digital-design",
        "examples": [
            {"input": "a = 0, b = 1", "output": "y = 0", "explanation": "Both inputs must be 1 for AND output to be 1."},
            {"input": "a = 1, b = 1", "output": "y = 1", "explanation": "Both inputs are 1, so y = 1."},
        ],
        "constraints": [
            "Module name must be `and_gate` with ports `(a, b, y)`.",
            "Purely combinational hardware (continuous `assign` or `always @(*)`).",
            "Must preserve deterministic 0/1 output across all 4 input combinations.",
        ],
        "hints": [
            "In Verilog, `&` is the bitwise/combinational AND operator.",
            "Use a continuous assignment: `assign y = a & b;`.",
        ],
        "editorial": {
            "approachTitle": "Continuous Combinational Gate",
            "overview": "Since `y` is an `output wire`, drive it directly using a continuous `assign` expression with bitwise `&`.",
            "complexity": "1 combinational 2-input AND gate (0 flip-flops, 0 latency cycles).",
            "steps": [
                "Verify port direction: `y` is declared `output wire y`.",
                "Drive `assign y = a & b;` inside `module and_gate`.",
            ],
            "referencePattern": "assign y = a & b;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule and_gate (\n    input  wire a,\n    input  wire b,\n    output wire y\n);\n    assign y = a & b;\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg a, b;
  wire y;
  and_gate dut (.a(a), .b(b), .y(y));
  initial begin
    $dumpfile("dump.vcd");
    $dumpvars(0, tb_sample);
    a = 0; b = 0; #5; $display("CASE 0&0 -> y=%b (expected 0)", y);
    a = 0; b = 1; #5; $display("CASE 0&1 -> y=%b (expected 0)", y);
    a = 1; b = 0; #5; $display("CASE 1&0 -> y=%b (expected 0)", y);
    a = 1; b = 1; #5; $display("CASE 1&1 -> y=%b (expected 1)", y);
    $finish;
  end
endmodule
""",
    },
    "or-gate": {
        "tags": ["Combinational", "Logic Gates", "Verilog-2005"],
        "related_lesson_slug": "intro-hdl",
        "examples": [
            {"input": "a = 0, b = 0", "output": "y = 0", "explanation": "Neither input is 1."},
            {"input": "a = 1, b = 0", "output": "y = 1", "explanation": "At least one input is 1."},
        ],
        "constraints": ["Module `or_gate` with `input wire a, b` and `output wire y`.", "Combinational logic only."],
        "hints": ["Bitwise OR in Verilog uses the `|` operator.", "Try `assign y = a | b;`."],
        "editorial": {
            "approachTitle": "Continuous Combinational OR",
            "overview": "Use `assign y = a | b;` so `y` stays 1 whenever either input is 1.",
            "complexity": "1 combinational OR gate (0 registers).",
            "steps": ["Drive `output wire y` continuously with `a | b`."],
            "referencePattern": "assign y = a | b;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule or_gate (\n    input  wire a,\n    input  wire b,\n    output wire y\n);\n    assign y = a | b;\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg a, b; wire y;
  or_gate dut (.a(a), .b(b), .y(y));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    a=0; b=0; #5; $display("0|0 -> y=%b", y);
    a=0; b=1; #5; $display("0|1 -> y=%b", y);
    a=1; b=1; #5; $display("1|1 -> y=%b", y);
    $finish;
  end
endmodule
""",
    },
    "not-gate": {
        "tags": ["Combinational", "Logic Gates", "Verilog-2005"],
        "related_lesson_slug": "verilog-syntax",
        "examples": [
            {"input": "a = 0", "output": "y = 1", "explanation": "Logical inversion flips 0 to 1."},
            {"input": "a = 1", "output": "y = 0", "explanation": "Logical inversion flips 1 to 0."},
        ],
        "constraints": ["Module `not_gate` with 1-bit `input wire a` and `output wire y`."],
        "hints": ["Bitwise inversion uses `~`.", "Write `assign y = ~a;`."],
        "editorial": {
            "approachTitle": "Single-Bit Inverter",
            "overview": "Bitwise negation `~a` maps 0 -> 1 and 1 -> 0 immediately.",
            "complexity": "1 inverter gate.",
            "steps": ["Use `assign y = ~a;`."],
            "referencePattern": "assign y = ~a;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule not_gate (\n    input  wire a,\n    output wire y\n);\n    assign y = ~a;\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg a; wire y;
  not_gate dut (.a(a), .y(y));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    a=0; #5; $display("~0 -> y=%b", y);
    a=1; #5; $display("~1 -> y=%b", y);
    $finish;
  end
endmodule
""",
    },
    "half-adder": {
        "tags": ["Combinational", "Arithmetic", "Verilog-2005"],
        "related_lesson_slug": "data-types",
        "examples": [
            {"input": "a = 1, b = 0", "output": "sum = 1, carry = 0", "explanation": "1 + 0 = 01 in binary."},
            {"input": "a = 1, b = 1", "output": "sum = 0, carry = 1", "explanation": "1 + 1 = 10 in binary (sum 0, carry 1)."},
        ],
        "constraints": ["Pure combinational outputs `sum` and `carry`."],
        "hints": ["`sum` is XOR (`^`), `carry` is AND (`&`).", "Alternatively: `assign {carry, sum} = a + b;`."],
        "editorial": {
            "approachTitle": "XOR Sum + AND Carry",
            "overview": "A 1-bit half adder produces `sum = a ^ b` and `carry = a & b` (equivalently `{carry, sum} = a + b`).",
            "complexity": "1 XOR2 + 1 AND2 gate.",
            "steps": ["Assign `sum = a ^ b;` and `carry = a & b;`."],
            "referencePattern": "assign sum = a ^ b;\nassign carry = a & b;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule half_adder (\n    input  wire a,\n    input  wire b,\n    output wire sum,\n    output wire carry\n);\n    assign sum   = a ^ b;\n    assign carry = a & b;\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg a, b; wire sum, carry;
  half_adder dut (.a(a), .b(b), .sum(sum), .carry(carry));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    a=0; b=1; #5; $display("0+1 -> sum=%b carry=%b", sum, carry);
    a=1; b=1; #5; $display("1+1 -> sum=%b carry=%b", sum, carry);
    $finish;
  end
endmodule
""",
    },
    "full-adder": {
        "tags": ["Combinational", "Arithmetic", "Ripple Carry"],
        "related_lesson_slug": "operators",
        "examples": [
            {"input": "a = 1, b = 1, cin = 0", "output": "sum = 0, cout = 1", "explanation": "1 + 1 + 0 = 2 (2'b10)."},
            {"input": "a = 1, b = 1, cin = 1", "output": "sum = 1, cout = 1", "explanation": "1 + 1 + 1 = 3 (2'b11)."},
        ],
        "constraints": ["Module `full_adder(a, b, cin, sum, cout)`.", "Exhaustively valid on all 8 combinations."],
        "hints": [
            "Using concatenation: `assign {cout, sum} = a + b + cin;`.",
            "Boolean form: `sum = a ^ b ^ cin`, `cout = (a & b) | (cin & (a ^ b))`.",
        ],
        "editorial": {
            "approachTitle": "2-Bit Concatenated Addition or Boolean Equations",
            "overview": "Treating `{cout, sum}` as a 2-bit destination cleanly captures carry-out in bit 1 and sum in bit 0.",
            "complexity": "2 XOR2 + 2 AND2 + 1 OR2 gates.",
            "steps": ["Assign `{cout, sum} = a + b + cin;`."],
            "referencePattern": "assign {cout, sum} = a + b + cin;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule full_adder (\n    input  wire a,\n    input  wire b,\n    input  wire cin,\n    output wire sum,\n    output wire cout\n);\n    assign {cout, sum} = a + b + cin;\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg a, b, cin; wire sum, cout;
  full_adder dut (.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    a=1; b=0; cin=1; #5; $display("1+0+1 -> cout=%b sum=%b", cout, sum);
    a=1; b=1; cin=1; #5; $display("1+1+1 -> cout=%b sum=%b", cout, sum);
    $finish;
  end
endmodule
""",
    },
    "mux-4to1": {
        "tags": ["Combinational", "Multiplexer", "Routing"],
        "related_lesson_slug": "combinational-logic",
        "examples": [
            {"input": "d = 4'b1010, sel = 2'b01", "output": "y = 1", "explanation": "d[1] is 1 in 4'b1010 (MSB d[3]=1, d[2]=0, d[1]=1, d[0]=0)."},
            {"input": "d = 4'b1010, sel = 2'b10", "output": "y = 0", "explanation": "d[2] is 0."},
        ],
        "constraints": ["Starter port `output reg y` expects an `always @(*)` block (or indexed `y = d[sel]`)."],
        "hints": ["Remember inside `always @(*)`, cover all 4 `sel` values (and `default:`) to avoid latches!", "You can simply write `y = d[sel];` inside `always @(*)`, or a full `case (sel)`."],
        "editorial": {
            "approachTitle": "Latch-Free Combinational Case / Dynamic Bit Index",
            "overview": "Because `output reg y` is procedural, wrap selection inside `always @(*)` with a complete `case (sel)` statement or direct vector indexing `y = d[sel];`.",
            "complexity": "1 4:1 LUT/mux tree.",
            "steps": ["Use `always @(*) begin case (sel) 2'b00: y=d[0]; ... default: y=1'b0; endcase end`."],
            "referencePattern": "always @(*) begin\n    case (sel)\n        2'b00: y = d[0];\n        2'b01: y = d[1];\n        2'b10: y = d[2];\n        2'b11: y = d[3];\n        default: y = 1'b0;\n    endcase\nend",
            "referenceSolution": "`timescale 1ns/1ps\nmodule mux4to1 (\n    input  wire [3:0] d,\n    input  wire [1:0] sel,\n    output reg        y\n);\n    always @(*) begin\n        case (sel)\n            2'b00: y = d[0];\n            2'b01: y = d[1];\n            2'b10: y = d[2];\n            2'b11: y = d[3];\n            default: y = 1'b0;\n        endcase\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg [3:0] d; reg [1:0] sel; wire y;
  mux4to1 dut (.d(d), .sel(sel), .y(y));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    d = 4'b1010;
    sel = 2'b00; #5; $display("sel=0 -> y=%b", y);
    sel = 2'b01; #5; $display("sel=1 -> y=%b", y);
    sel = 2'b11; #5; $display("sel=3 -> y=%b", y);
    $finish;
  end
endmodule
""",
    },
    "decoder-2to4": {
        "tags": ["Combinational", "Decoder", "One-Hot"],
        "related_lesson_slug": "combinational-logic",
        "examples": [
            {"input": "en = 0, a = 2'b10", "output": "y = 4'b0000", "explanation": "When enable is low, all decoded outputs are forced 0."},
            {"input": "en = 1, a = 2'b10", "output": "y = 4'b0100", "explanation": "Only bit y[2] is asserted."},
        ],
        "constraints": ["Zero latches: cover `!en` explicitly or assign `y = 4'b0000;` before `if (en)`."],
        "hints": ["First set `y = 4'b0000;` inside `always @(*)`.", "Then if `en` is 1, decode `a` via `case (a)` or `y = 4'b0001 << a;`."],
        "editorial": {
            "approachTitle": "Pre-Default Combinational Decoder",
            "overview": "Setting `y = 4'b0000` at the top of `always @(*)` guarantees zero latches when disabled.",
            "complexity": "4 3-input AND gates.",
            "steps": ["Initialize `y = 4'b0000;` in `always @(*)`", "If `en`, set `y[a] = 1'b1;` or use `case (a)`."],
            "referencePattern": "always @(*) begin\n    y = 4'b0000;\n    if (en) y[a] = 1'b1;\nend",
            "referenceSolution": "`timescale 1ns/1ps\nmodule decoder2to4 (\n    input  wire [1:0] a,\n    input  wire       en,\n    output reg  [3:0] y\n);\n    always @(*) begin\n        y = 4'b0000;\n        if (en)\n            y[a] = 1'b1;\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg [1:0] a; reg en; wire [3:0] y;
  decoder2to4 dut (.a(a), .en(en), .y(y));
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    en=0; a=2'b11; #5; $display("en=0 -> y=%b", y);
    en=1; a=2'b00; #5; $display("en=1 a=0 -> y=%b", y);
    en=1; a=2'b10; #5; $display("en=1 a=2 -> y=%b", y);
    $finish;
  end
endmodule
""",
    },
    "counter-4bit": {
        "tags": ["Sequential", "Counter", "Synchronous Reset"],
        "related_lesson_slug": "counters",
        "examples": [
            {"input": "rst_n = 0 at posedge clk", "output": "count = 4'd0", "explanation": "Synchronous reset clears count on clock edge."},
            {"input": "rst_n = 1, en = 1, 5 posedges", "output": "count = 4'd5", "explanation": "Increments +1 per enabled clock edge, wrapping 15 -> 0."},
        ],
        "constraints": [
            "Synchronous active-low reset (`!rst_n` checked only inside `always @(posedge clk)`).",
            "Must hold state cleanly when `en == 0`.",
            "Must use non-blocking `<=` assignments.",
        ],
        "hints": [
            "Use `always @(posedge clk)` (NOT `or negedge rst_n`, because synchronous reset is required).",
            "Check `if (!rst_n) count <= 4'd0; else if (en) count <= count + 4'd1;`.",
        ],
        "editorial": {
            "approachTitle": "Synchronous Up-Counter with Enable",
            "overview": "Use `always @(posedge clk)` with non-blocking `<=`. Reset has highest priority over `en`; omitting `else` holds `count` automatically.",
            "complexity": "4 D flip-flops + 4-bit +1 incrementer.",
            "steps": ["On `posedge clk`: if `!rst_n`, `count <= 4'd0`; else if `en`, `count <= count + 4'd1`."],
            "referencePattern": "always @(posedge clk) begin\n    if (!rst_n)      count <= 4'd0;\n    else if (en)     count <= count + 4'd1;\nend",
            "referenceSolution": "`timescale 1ns/1ps\nmodule counter4 (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    output reg  [3:0] count\n);\n    always @(posedge clk) begin\n        if (!rst_n)\n            count <= 4'd0;\n        else if (en)\n            count <= count + 4'd1;\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg clk = 0, rst_n = 0, en = 0; wire [3:0] count;
  counter4 dut (.clk(clk), .rst_n(rst_n), .en(en), .count(count));
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    @(posedge clk); #1; $display("reset count=%0d", count);
    rst_n = 1; en = 1;
    repeat (5) begin @(posedge clk); #1; $display("count=%0d", count); end
    en = 0; @(posedge clk); #1; $display("held count=%0d", count);
    $finish;
  end
endmodule
""",
    },
    "shift-register": {
        "tags": ["Sequential", "Shift Register", "SIPO"],
        "related_lesson_slug": "shift-registers",
        "examples": [
            {"input": "rst_n=0, then din serial stream 1, 0, 1, 1 with en=1", "output": "q = 4'b1011", "explanation": "Each rising clock shifts q left and samples din into q[0]."},
        ],
        "constraints": ["Synchronous active-low reset (`rst_n`).", "Hold `q` when `en == 0`."],
        "hints": ["Left-shifting `q` while inserting `din` at bit 0 uses concatenation `{q[2:0], din}`.", "Use `<=` inside `always @(posedge clk)`."],
        "editorial": {
            "approachTitle": "Concatenated Left-Shift Register",
            "overview": "`q <= {q[2:0], din};` shifts `q[2:0]` upward by one bit and places `din` into LSB `q[0]` in one clock cycle.",
            "complexity": "4 flip-flops with enable muxes.",
            "steps": ["Reset `q <= 4'b0000;` when `!rst_n`", "Shift `q <= {q[2:0], din};` when `en`."],
            "referencePattern": "always @(posedge clk) begin\n    if (!rst_n)  q <= 4'b0000;\n    else if (en) q <= {q[2:0], din};\nend",
            "referenceSolution": "`timescale 1ns/1ps\nmodule shift_reg4 (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    input  wire       din,\n    output reg  [3:0] q\n);\n    always @(posedge clk) begin\n        if (!rst_n)\n            q <= 4'b0000;\n        else if (en)\n            q <= {q[2:0], din};\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg clk = 0, rst_n = 0, en = 0, din = 0; wire [3:0] q;
  shift_reg4 dut (.clk(clk), .rst_n(rst_n), .en(en), .din(din), .q(q));
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    @(posedge clk); #1;
    rst_n = 1; en = 1;
    din=1; @(posedge clk); #1;
    din=0; @(posedge clk); #1;
    din=1; @(posedge clk); #1;
    din=1; @(posedge clk); #1;
    $display("shifted q=%b (expected 1011)", q);
    $finish;
  end
endmodule
""",
    },
    "sequence-detector": {
        "tags": ["FSM", "Moore Machine", "Sequence Detector"],
        "related_lesson_slug": "finite-state-machines",
        "examples": [
            {"input": "din stream = 1, 0, 1, 0, 1", "output": "detected = 0, 0, 1, 0, 1", "explanation": "Overlapping 101 asserts detected=1 after bit 3 AND after bit 5."},
        ],
        "constraints": ["Must be a Moore FSM (`detected` depends only on state).", "Active-low reset forces `detected = 0`."],
        "hints": [
            "You need 4 states: `S0` (reset), `S1` (seen '1'), `S10` (seen '10'), `S101` (seen '101', detected=1).",
            "For overlap: from `S101`, if `din==0` transition back to `S10` (since trailing '1' already forms '10'!), else to `S1`.",
        ],
        "editorial": {
            "approachTitle": "4-State Moore Overlapping '101' FSM",
            "overview": "Track longest matched suffix of `101`: `S_IDLE -> S_1 -> S_10 -> S_101`. From `S_101`, input `0` reuses the last `1` to land in `S_10` instead of returning all the way to `S_IDLE`.",
            "complexity": "2-bit state register (4 states) + small next-state LUT.",
            "steps": [
                "Define localparams `S0=2'd0, S1=2'd1, S10=2'd2, S101=2'd3`.",
                "Update `state <= next_state` on `posedge clk`.",
                "Compute `detected = (state == S101)` cleanly in combinational logic.",
            ],
            "referencePattern": "always @(*) begin\n    next_state = S0;\n    case (state)\n        S0:   next_state = din ? S1 : S0;\n        S1:   next_state = din ? S1 : S10;\n        S10:  next_state = din ? S101 : S0;\n        S101: next_state = din ? S1 : S10;\n        default: next_state = S0;\n    endcase\n    detected = (state == S101);\nend",
            "referenceSolution": "`timescale 1ns/1ps\nmodule seq_detector_101 (\n    input  wire clk,\n    input  wire rst_n,\n    input  wire din,\n    output reg  detected\n);\n    localparam [1:0] S0 = 2'd0, S1 = 2'd1, S10 = 2'd2, S101 = 2'd3;\n    reg [1:0] state, next_state;\n\n    always @(posedge clk) begin\n        if (!rst_n) state <= S0;\n        else        state <= next_state;\n    end\n\n    always @(*) begin\n        next_state = S0;\n        case (state)\n            S0:   next_state = din ? S1   : S0;\n            S1:   next_state = din ? S1   : S10;\n            S10:  next_state = din ? S101 : S0;\n            S101: next_state = din ? S1   : S10;\n            default: next_state = S0;\n        endcase\n        detected = (state == S101);\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg clk = 0, rst_n = 0, din = 0; wire detected;
  seq_detector_101 dut (.clk(clk), .rst_n(rst_n), .din(din), .detected(detected));
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    @(posedge clk); #1; rst_n = 1;
    din=1; @(posedge clk); #1; $display("1 -> %b", detected);
    din=0; @(posedge clk); #1; $display("10 -> %b", detected);
    din=1; @(posedge clk); #1; $display("101 -> %b (exp 1)", detected);
    din=0; @(posedge clk); #1; $display("1010 -> %b", detected);
    din=1; @(posedge clk); #1; $display("10101 -> %b (exp 1)", detected);
    $finish;
  end
endmodule
""",
    },
    "fsm-design": {
        "tags": ["FSM", "Control Unit", "State Encoding"],
        "related_lesson_slug": "systemverilog-fundamentals",
        "examples": [
            {"input": "rst_n=0 -> IDLE(00), then go=1 -> 3 posedges", "output": "state_out steps 00 -> 01 (ACTIVE) -> 10 (DONE) -> 00 (IDLE)", "explanation": "One-cycle handshake controller sequence."},
        ],
        "constraints": ["Exact state codes: `IDLE=2'b00`, `ACTIVE=2'b01`, `DONE=2'b10`.", "Output `state_out` equals current encoded state."],
        "hints": ["Store the current state directly in `state_out` or mirror `state` onto `state_out`.", "Add `default: next_state = IDLE;` for recovery."],
        "editorial": {
            "approachTitle": "Classic 2-Always Encoded Controller",
            "overview": "Use `localparam [1:0]` for `IDLE`, `ACTIVE`, `DONE` and advance `state <= next_state` on `posedge clk`.",
            "complexity": "2 flip-flops + simple decode LUT.",
            "steps": ["`IDLE` waits for `go == 1`", "`ACTIVE` transitions unconditionally to `DONE`", "`DONE` returns unconditionally to `IDLE`."],
            "referencePattern": "localparam [1:0] IDLE = 2'b00, ACTIVE = 2'b01, DONE = 2'b10;",
            "referenceSolution": "`timescale 1ns/1ps\nmodule fsm_controller (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       go,\n    output reg  [1:0] state_out\n);\n    localparam [1:0] IDLE = 2'b00, ACTIVE = 2'b01, DONE = 2'b10;\n    always @(posedge clk) begin\n        if (!rst_n) begin\n            state_out <= IDLE;\n        end else begin\n            case (state_out)\n                IDLE:    state_out <= go ? ACTIVE : IDLE;\n                ACTIVE:  state_out <= DONE;\n                DONE:    state_out <= IDLE;\n                default: state_out <= IDLE;\n            endcase\n        end\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg clk=0, rst_n=0, go=0; wire [1:0] state_out;
  fsm_controller dut (.clk(clk), .rst_n(rst_n), .go(go), .state_out(state_out));
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    @(posedge clk); #1; $display("reset=%b", state_out);
    rst_n=1; go=1; @(posedge clk); #1; $display("active=%b", state_out);
    go=0; @(posedge clk); #1; $display("done=%b", state_out);
    @(posedge clk); #1; $display("idle=%b", state_out);
    $finish;
  end
endmodule
""",
    },
    "sync-fifo": {
        "tags": ["Memory", "FIFO", "Parameterized RTL", "Architecture"],
        "related_lesson_slug": "fifo-architecture",
        "examples": [
            {"input": "4 writes (0x11, 0x22, 0x33, 0x44)", "output": "full = 1, empty = 0; extra write ignored", "explanation": "DEPTH=4 buffer holds 4 words and rejects overflow writes."},
            {"input": "4 reads afterwards", "output": "dout = 0x11, 0x22, 0x33, 0x44; empty = 1", "explanation": "First-in first-out order with synchronous read register `dout`."},
        ],
        "constraints": [
            "Parameterized `DATA_WIDTH = 8`, `DEPTH = 4`.",
            "`dout` is registered (`output reg`) and updates on `posedge clk` when `rd_en && !empty`.",
            "`full` and `empty` are continuous status flags reflecting exact queue occupancy.",
        ],
        "hints": [
            "Maintain `wr_ptr`, `rd_ptr`, and an occupancy counter `count` (widths derived via `$clog2(DEPTH)` or parameter).",
            "Handle `do_wr = wr_en && !full` and `do_rd = rd_en && !empty` cleanly, updating `count` with `case ({do_wr, do_rd})`.",
        ],
        "editorial": {
            "approachTitle": "Circular Memory Array with Occupancy Counter",
            "overview": "Use a 2D array `reg [DATA_WIDTH-1:0] mem [0:DEPTH-1]`, independent write/read ring pointers modulo `DEPTH`, and an integer/bit counter `count` for `full = (count == DEPTH)` and `empty = (count == 0)`.",
            "complexity": "DEPTH*DATA_WIDTH memory + O(log DEPTH) pointer & flag logic.",
            "steps": [
                "Gate writes on `do_wr = wr_en && !full` and reads on `do_rd = rd_en && !empty`.",
                "On `posedge clk`: write `mem[wr_ptr] <= din`, increment `wr_ptr`; read `dout <= mem[rd_ptr]`, increment `rd_ptr`.",
                "Update `count`: +1 on `2'b10`, -1 on `2'b01`, hold on `2'b11`/`2'b00`.",
            ],
            "referencePattern": "assign full  = (count == DEPTH);\nassign empty = (count == 0);",
            "referenceSolution": "`timescale 1ns/1ps\nmodule sync_fifo #(\n    parameter DATA_WIDTH = 8,\n    parameter DEPTH      = 4\n) (\n    input  wire                  clk,\n    input  wire                  rst_n,\n    input  wire                  wr_en,\n    input  wire                  rd_en,\n    input  wire [DATA_WIDTH-1:0] din,\n    output reg  [DATA_WIDTH-1:0] dout,\n    output wire                  full,\n    output wire                  empty\n);\n    localparam ADDR_W = $clog2(DEPTH);\n    localparam CNT_W  = $clog2(DEPTH + 1);\n    reg [DATA_WIDTH-1:0] mem [0:DEPTH-1];\n    reg [ADDR_W-1:0] wr_ptr, rd_ptr;\n    reg [CNT_W-1:0]  count;\n\n    assign empty = (count == {CNT_W{1'b0}});\n    assign full  = (count == DEPTH[CNT_W-1:0]);\n\n    wire do_wr = wr_en && !full;\n    wire do_rd = rd_en && !empty;\n\n    always @(posedge clk) begin\n        if (!rst_n) begin\n            wr_ptr <= {ADDR_W{1'b0}};\n            rd_ptr <= {ADDR_W{1'b0}};\n            count  <= {CNT_W{1'b0}};\n            dout   <= {DATA_WIDTH{1'b0}};\n        end else begin\n            if (do_wr) begin\n                mem[wr_ptr] <= din;\n                wr_ptr      <= wr_ptr + {{(ADDR_W-1){1'b0}}, 1'b1};\n            end\n            if (do_rd) begin\n                dout   <= mem[rd_ptr];\n                rd_ptr <= rd_ptr + {{(ADDR_W-1){1'b0}}, 1'b1};\n            end\n            case ({do_wr, do_rd})\n                2'b10:   count <= count + {{(CNT_W-1){1'b0}}, 1'b1};\n                2'b01:   count <= count - {{(CNT_W-1){1'b0}}, 1'b1};\n                default: count <= count;\n            endcase\n        end\n    end\nendmodule\n",
        },
        "sample_testbench": """`timescale 1ns/1ps
module tb_sample;
  reg clk=0, rst_n=0, wr_en=0, rd_en=0; reg [7:0] din=0;
  wire [7:0] dout; wire full, empty;
  sync_fifo #(.DATA_WIDTH(8), .DEPTH(4)) dut (
    .clk(clk), .rst_n(rst_n), .wr_en(wr_en), .rd_en(rd_en),
    .din(din), .dout(dout), .full(full), .empty(empty)
  );
  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd"); $dumpvars(0, tb_sample);
    @(posedge clk); #1; $display("init empty=%b full=%b", empty, full);
    rst_n=1; wr_en=1; din=8'hAA; @(posedge clk); #1;
    din=8'hBB; @(posedge clk); #1;
    wr_en=0; rd_en=1; @(posedge clk); #1; $display("read1=0x%h", dout);
    @(posedge clk); #1; $display("read2=0x%h empty=%b", dout, empty);
    $finish;
  end
endmodule
""",
    },
}
