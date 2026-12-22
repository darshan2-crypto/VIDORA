`timescale 1ns/1ps

module tb_counter4;
    reg        clk = 0;
    reg        rst_n;
    reg        en;
    wire [3:0] count;

    counter4 dut (.clk(clk), .rst_n(rst_n), .en(en), .count(count));

    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_counter4);

        rst_n = 0; en = 0;
        @(posedge clk); #1;
        $display("After reset: count=%0d", count);

        rst_n = 1; en = 1;
        repeat (6) begin
            @(posedge clk); #1;
            $display("t=%0t count=%0d (0x%h)", $time, count, count);
        end

        en = 0;
        repeat (2) @(posedge clk);
        #1;
        $display("Held with en=0: count=%0d", count);
        $finish;
    end
endmodule
