`timescale 1ns/1ps

module tb_template;
    reg clk;
    reg rst_n;
    integer errors;

    initial clk = 1'b0;
    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_template);
        errors = 0;
        rst_n = 1'b0;
        repeat (2) @(posedge clk);
        rst_n = 1'b1;

        repeat (5) @(posedge clk);
        $display("Simulation completed with %0d errors.", errors);
        $finish;
    end
endmodule
