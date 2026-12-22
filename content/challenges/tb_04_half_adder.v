`timescale 1ns/1ps
module tb_challenge;
    reg a, b;
    wire sum, carry;
    half_adder dut (.a(a), .b(b), .sum(sum), .carry(carry));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        a=0; b=0; #5; if (sum === 1'b0 && carry === 1'b0) $display("VT_CASE|1|0_plus_0|PASS"); else $display("VT_CASE|1|0_plus_0|FAIL");
        a=0; b=1; #5; if (sum === 1'b1 && carry === 1'b0) $display("VT_CASE|2|0_plus_1|PASS"); else $display("VT_CASE|2|0_plus_1|FAIL");
        a=1; b=0; #5; if (sum === 1'b1 && carry === 1'b0) $display("VT_CASE|3|1_plus_0|PASS"); else $display("VT_CASE|3|1_plus_0|FAIL");
        a=1; b=1; #5; if (sum === 1'b0 && carry === 1'b1) $display("VT_CASE|4|1_plus_1|PASS"); else $display("VT_CASE|4|1_plus_1|FAIL");
        $finish;
    end
endmodule
