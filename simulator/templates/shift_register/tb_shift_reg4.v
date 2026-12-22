`timescale 1ns/1ps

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
