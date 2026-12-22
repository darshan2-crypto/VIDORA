`timescale 1ns/1ps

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
