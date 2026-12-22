`timescale 1ns/1ps
module tb_challenge;
    reg [3:0] d;
    reg [1:0] sel;
    wire y;
    integer i;
    mux4to1 dut (.d(d), .sel(sel), .y(y));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        d = 4'b1010;
        for (i = 0; i < 4; i = i + 1) begin
            sel = i[1:0]; #5;
            if (y === d[i]) $display("VT_CASE|%0d|sel_%0d_pattern_1010|PASS", i+1, i);
            else $display("VT_CASE|%0d|sel_%0d_pattern_1010|FAIL", i+1, i);
        end
        d = 4'b0101;
        for (i = 0; i < 4; i = i + 1) begin
            sel = i[1:0]; #5;
            if (y === d[i]) $display("VT_CASE|%0d|sel_%0d_pattern_0101|PASS", i+5, i);
            else $display("VT_CASE|%0d|sel_%0d_pattern_0101|FAIL", i+5, i);
        end
        $finish;
    end
endmodule
