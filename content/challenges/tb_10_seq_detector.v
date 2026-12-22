`timescale 1ns/1ps
module tb_challenge;
    reg clk = 0;
    reg rst_n, din;
    wire detected;
    seq_detector_101 dut (.clk(clk), .rst_n(rst_n), .din(din), .detected(detected));
    always #5 clk = ~clk;
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        rst_n = 0; din = 0;
        @(posedge clk); #1;
        if (detected === 1'b0) $display("VT_CASE|1|reset_low|PASS");
        else $display("VT_CASE|1|reset_low|FAIL");

        rst_n = 1;
        din = 1; @(posedge clk); #1;
        din = 0; @(posedge clk); #1;
        if (detected === 1'b0) $display("VT_CASE|2|prefix_10_not_detected|PASS");
        else $display("VT_CASE|2|prefix_10_not_detected|FAIL");

        din = 1; @(posedge clk); #1;
        if (detected === 1'b1) $display("VT_CASE|3|detect_101|PASS");
        else $display("VT_CASE|3|detect_101|FAIL");

        // Overlapping 101: after 101, feeding 0 then 1 should detect again
        din = 0; @(posedge clk); #1;
        din = 1; @(posedge clk); #1;
        if (detected === 1'b1) $display("VT_CASE|4|overlapping_10101|PASS");
        else $display("VT_CASE|4|overlapping_10101|FAIL");
        $finish;
    end
endmodule
