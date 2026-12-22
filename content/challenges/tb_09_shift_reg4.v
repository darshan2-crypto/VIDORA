`timescale 1ns/1ps
module tb_challenge;
    reg clk = 0;
    reg rst_n, en, din;
    wire [3:0] q;
    shift_reg4 dut (.clk(clk), .rst_n(rst_n), .en(en), .din(din), .q(q));
    always #5 clk = ~clk;
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        rst_n = 0; en = 0; din = 0;
        @(posedge clk); #1;
        if (q === 4'b0000) $display("VT_CASE|1|reset_clears_q|PASS");
        else $display("VT_CASE|1|reset_clears_q|FAIL");

        rst_n = 1; en = 1;
        din = 1; @(posedge clk); #1;
        din = 0; @(posedge clk); #1;
        din = 1; @(posedge clk); #1;
        din = 1; @(posedge clk); #1;
        if (q === 4'b1011) $display("VT_CASE|2|shift_1011_serial_in|PASS");
        else $display("VT_CASE|2|shift_1011_serial_in|FAIL");

        en = 0; din = 0;
        @(posedge clk); #1;
        if (q === 4'b1011) $display("VT_CASE|3|hold_when_en_low|PASS");
        else $display("VT_CASE|3|hold_when_en_low|FAIL");
        $finish;
    end
endmodule
