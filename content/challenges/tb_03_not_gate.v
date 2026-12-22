`timescale 1ns/1ps
module tb_challenge;
    reg a;
    wire y;
    not_gate dut (.a(a), .y(y));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        a=0; #5; if (y === 1'b1) $display("VT_CASE|1|invert_0_to_1|PASS"); else $display("VT_CASE|1|invert_0_to_1|FAIL");
        a=1; #5; if (y === 1'b0) $display("VT_CASE|2|invert_1_to_0|PASS"); else $display("VT_CASE|2|invert_1_to_0|FAIL");
        $finish;
    end
endmodule
