`timescale 1ns/1ps
module tb_challenge;
    reg [1:0] a;
    reg en;
    wire [3:0] y;
    integer i;
    decoder2to4 dut (.a(a), .en(en), .y(y));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        en = 0; a = 2'b10; #5;
        if (y === 4'b0000) $display("VT_CASE|1|disabled_outputs_zero|PASS");
        else $display("VT_CASE|1|disabled_outputs_zero|FAIL");
        en = 1;
        for (i = 0; i < 4; i = i + 1) begin
            a = i[1:0]; #5;
            if (y === (4'b0001 << i)) $display("VT_CASE|%0d|decode_%0d|PASS", i+2, i);
            else $display("VT_CASE|%0d|decode_%0d|FAIL", i+2, i);
        end
        $finish;
    end
endmodule
