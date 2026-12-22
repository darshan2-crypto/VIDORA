"""Built-in RTL Playground templates and known-good Verilog reference projects."""

TEMPLATES = {
    "basic_module": {
        "name": "Basic Module & Testbench",
        "description": "Starter parameterized combinational module with self-checking testbench and VCD dump.",
        "top_module": "tb_top",
        "files": [
            {
                "path": "design.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module basic_logic (
    input  wire a,
    input  wire b,
    output wire y_and,
    output wire y_xor
);
    assign y_and = a & b;
    assign y_xor = a ^ b;
endmodule
""",
            },
            {
                "path": "tb_top.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_top;
    reg  a, b;
    wire y_and, y_xor;

    basic_logic dut (
        .a(a),
        .b(b),
        .y_and(y_and),
        .y_xor(y_xor)
    );

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_top);

        a = 0; b = 0; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 0; b = 1; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 1; b = 0; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 1; b = 1; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        #10;
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "testbench": {
        "name": "Standalone Testbench",
        "description": "Clocked testbench skeleton with VCD dumping and pass/fail checks.",
        "top_module": "tb_template",
        "files": [
            {
                "path": "tb_template.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_template;
    reg clk;
    reg rst_n;
    integer errors;

    initial clk = 1'b0;
    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_template);
        errors = 0;
        rst_n = 1'b0;
        repeat (2) @(posedge clk);
        rst_n = 1'b1;

        repeat (5) @(posedge clk);
        $display("Simulation completed with %0d errors.", errors);
        $finish;
    end
endmodule
""",
            }
        ],
    },
    "half_adder": {
        "name": "Half Adder",
        "description": "1-bit Half Adder producing sum and carry outputs with exhaustive verification.",
        "top_module": "tb_half_adder",
        "files": [
            {
                "path": "half_adder.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module half_adder (
    input  wire a,
    input  wire b,
    output wire sum,
    output wire carry
);
    assign sum   = a ^ b;
    assign carry = a & b;
endmodule
""",
            },
            {
                "path": "tb_half_adder.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_half_adder;
    reg  a, b;
    wire sum, carry;
    integer i;
    integer errors = 0;

    half_adder dut (.a(a), .b(b), .sum(sum), .carry(carry));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_half_adder);
        for (i = 0; i < 4; i = i + 1) begin
            {a, b} = i[1:0];
            #10;
            if ({carry, sum} !== (a + b)) begin
                $display("FAIL a=%b b=%b sum=%b carry=%b", a, b, sum, carry);
                errors = errors + 1;
            end else begin
                $display("PASS a=%b b=%b -> sum=%b carry=%b", a, b, sum, carry);
            end
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "full_adder": {
        "name": "Full Adder",
        "description": "1-bit Full Adder with carry-in and carry-out, verified across all 8 combinations.",
        "top_module": "tb_full_adder",
        "files": [
            {
                "path": "full_adder.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module full_adder (
    input  wire a,
    input  wire b,
    input  wire cin,
    output wire sum,
    output wire cout
);
    assign sum  = a ^ b ^ cin;
    assign cout = (a & b) | (cin & (a ^ b));
endmodule
""",
            },
            {
                "path": "tb_full_adder.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_full_adder;
    reg  a, b, cin;
    wire sum, cout;
    integer i;
    integer errors = 0;

    full_adder dut (.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_full_adder);
        for (i = 0; i < 8; i = i + 1) begin
            {a, b, cin} = i[2:0];
            #10;
            if ({cout, sum} !== (a + b + cin)) begin
                $display("FAIL a=%b b=%b cin=%b -> cout=%b sum=%b", a, b, cin, cout, sum);
                errors = errors + 1;
            end else begin
                $display("PASS a=%b b=%b cin=%b -> cout=%b sum=%b", a, b, cin, cout, sum);
            end
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "multiplexer": {
        "name": "4:1 Multiplexer",
        "description": "4-to-1 combinational multiplexer with 2-bit select bus.",
        "top_module": "tb_mux4to1",
        "files": [
            {
                "path": "mux4to1.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module mux4to1 (
    input  wire [3:0] d,
    input  wire [1:0] sel,
    output reg        y
);
    always @(*) begin
        case (sel)
            2'b00: y = d[0];
            2'b01: y = d[1];
            2'b10: y = d[2];
            2'b11: y = d[3];
            default: y = 1'b0;
        endcase
    end
endmodule
""",
            },
            {
                "path": "tb_mux4to1.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_mux4to1;
    reg  [3:0] d;
    reg  [1:0] sel;
    wire       y;
    integer i;
    integer errors = 0;

    mux4to1 dut (.d(d), .sel(sel), .y(y));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_mux4to1);
        d = 4'b1010;
        for (i = 0; i < 4; i = i + 1) begin
            sel = i[1:0];
            #10;
            if (y !== d[sel]) errors = errors + 1;
            $display("sel=%b d=%b -> y=%b", sel, d, y);
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "counter": {
        "name": "4-Bit Synchronous Counter",
        "description": "4-bit synchronous up-counter with active-low reset and count enable.",
        "top_module": "tb_counter4",
        "files": [
            {
                "path": "counter4.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module counter4 (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       en,
    output reg  [3:0] count
);
    always @(posedge clk) begin
        if (!rst_n)
            count <= 4'd0;
        else if (en)
            count <= count + 4'd1;
    end
endmodule
""",
            },
            {
                "path": "tb_counter4.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_counter4;
    reg        clk = 0;
    reg        rst_n;
    reg        en;
    wire [3:0] count;

    counter4 dut (.clk(clk), .rst_n(rst_n), .en(en), .count(count));

    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_counter4);

        rst_n = 0; en = 0;
        @(posedge clk); #1;
        $display("After reset: count=%0d", count);

        rst_n = 1; en = 1;
        repeat (6) begin
            @(posedge clk); #1;
            $display("t=%0t count=%0d (0x%h)", $time, count, count);
        end

        en = 0;
        repeat (2) @(posedge clk);
        #1;
        $display("Held with en=0: count=%0d", count);
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "shift_register": {
        "name": "4-Bit Shift Register",
        "description": "4-bit serial-in parallel-out (SIPO) shift register with synchronous reset.",
        "top_module": "tb_shift_reg4",
        "files": [
            {
                "path": "shift_reg4.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module shift_reg4 (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       en,
    input  wire       din,
    output reg  [3:0] q
);
    always @(posedge clk) begin
        if (!rst_n)
            q <= 4'b0000;
        else if (en)
            q <= {q[2:0], din};
    end
endmodule
""",
            },
            {
                "path": "tb_shift_reg4.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_shift_reg4;
    reg        clk = 0;
    reg        rst_n, en, din;
    wire [3:0] q;

    shift_reg4 dut (.clk(clk), .rst_n(rst_n), .en(en), .din(din), .q(q));

    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_shift_reg4);

        rst_n = 0; en = 0; din = 0;
        @(posedge clk); #1;
        rst_n = 1; en = 1;

        din = 1; @(posedge clk); #1; $display("q=%b", q);
        din = 0; @(posedge clk); #1; $display("q=%b", q);
        din = 1; @(posedge clk); #1; $display("q=%b", q);
        din = 1; @(posedge clk); #1; $display("q=%b", q);
        $finish;
    end
endmodule
""",
            },
        ],
    },
    "fsm": {
        "name": "Moore Sequence Detector FSM (101)",
        "description": "Overlapping 101 Moore finite state machine with separated state & next-state logic.",
        "top_module": "tb_fsm_101",
        "files": [
            {
                "path": "fsm_101.v",
                "language": "verilog",
                "is_entrypoint": False,
                "content": """`timescale 1ns/1ps

module fsm_101 (
    input  wire clk,
    input  wire rst_n,
    input  wire din,
    output reg  detected
);
    localparam [1:0] S_IDLE = 2'd0,
                     S_1    = 2'd1,
                     S_10   = 2'd2,
                     S_101  = 2'd3;

    reg [1:0] state, next_state;

    always @(posedge clk) begin
        if (!rst_n)
            state <= S_IDLE;
        else
            state <= next_state;
    end

    always @(*) begin
        next_state = state;
        case (state)
            S_IDLE: next_state = din ? S_1 : S_IDLE;
            S_1:    next_state = din ? S_1 : S_10;
            S_10:   next_state = din ? S_101 : S_IDLE;
            S_101:  next_state = din ? S_1 : S_10;
            default: next_state = S_IDLE;
        endcase
    end

    always @(*) begin
        detected = (state == S_101);
    end
endmodule
""",
            },
            {
                "path": "tb_fsm_101.v",
                "language": "verilog",
                "is_entrypoint": True,
                "content": """`timescale 1ns/1ps

module tb_fsm_101;
    reg  clk = 0;
    reg  rst_n, din;
    wire detected;
    reg  [7:0] stream = 8'b10110100;
    integer i;

    fsm_101 dut (.clk(clk), .rst_n(rst_n), .din(din), .detected(detected));
    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_fsm_101);
        rst_n = 0; din = 0;
        @(posedge clk); #1;
        rst_n = 1;

        for (i = 7; i >= 0; i = i - 1) begin
            din = stream[i];
            @(posedge clk); #1;
            $display("bit=%b detected=%b", din, detected);
        end
        $finish;
    end
endmodule
""",
            },
        ],
    },
}
