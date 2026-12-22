`timescale 1ns/1ps
module tb_challenge;
    reg a, b;
    wire y;
    and_gate dut (.a(a), .b(b), .y(y));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        a=0; b=0; #5; if (y === 1'b0) $display("VT_CASE|1|0_0_gives_0|PASS"); else $display("VT_CASE|1|0_0_gives_0|FAIL");
        a=0; b=1; #5; if (y === 1'b0) $display("VT_CASE|2|0_1_gives_0|PASS"); else $display("VT_CASE|2|0_1_gives_0|FAIL");
        a=1; b=0; #5; if (y === 1'b0) $display("VT_CASE|3|1_0_gives_0|PASS"); else $display("VT_CASE|3|1_0_gives_0|FAIL");
        a=1; b=1; #5; if (y === 1'b1) $display("VT_CASE|4|1_1_gives_1|PASS"); else $display("VT_CASE|4|1_1_gives_1|FAIL");
        $finish;
    end
endmodule
