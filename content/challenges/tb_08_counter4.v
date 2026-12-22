`timescale 1ns/1ps
module tb_challenge;
    reg clk = 0;
    reg rst_n, en;
    wire [3:0] count;
    integer i;
    counter4 dut (.clk(clk), .rst_n(rst_n), .en(en), .count(count));
    always #5 clk = ~clk;
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        rst_n = 0; en = 0;
        @(posedge clk); #1;
        if (count === 4'd0) $display("VT_CASE|1|sync_reset_zero|PASS");
        else $display("VT_CASE|1|sync_reset_zero|FAIL");

        rst_n = 1; en = 1;
        for (i = 1; i <= 5; i = i + 1) begin
            @(posedge clk); #1;
        end
        if (count === 4'd5) $display("VT_CASE|2|count_up_to_5|PASS");
        else $display("VT_CASE|2|count_up_to_5|FAIL");

        en = 0;
        @(posedge clk); #1;
        if (count === 4'd5) $display("VT_CASE|3|hold_when_en_0|PASS");
        else $display("VT_CASE|3|hold_when_en_0|FAIL");

        en = 1;
        for (i = 0; i < 11; i = i + 1) begin
            @(posedge clk); #1;
        end
        if (count === 4'd0) $display("VT_CASE|4|wrap_around_15_to_0|PASS");
        else $display("VT_CASE|4|wrap_around_15_to_0|FAIL");
        $finish;
    end
endmodule
