`timescale 1ns/1ps

module tb_sync_fifo_ref;
    reg clk = 0;
    reg rst_n, wr_en, rd_en;
    reg [7:0] din;
    wire [7:0] dout;
    wire full, empty;

    sync_fifo_ref dut (
        .clk(clk), .rst_n(rst_n), .wr_en(wr_en), .rd_en(rd_en),
        .din(din), .dout(dout), .full(full), .empty(empty)
    );

    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_sync_fifo_ref);
        rst_n = 0; wr_en = 0; rd_en = 0; din = 0;
        @(posedge clk); #1;
        rst_n = 1;

        wr_en = 1;
        din = 8'h11; @(posedge clk); #1;
        din = 8'h22; @(posedge clk); #1;
        din = 8'h33; @(posedge clk); #1;
        din = 8'h44; @(posedge clk); #1;
        wr_en = 0;
        $display("full=%b empty=%b", full, empty);

        rd_en = 1;
        repeat (4) begin
            @(posedge clk); #1;
            $display("dout=0x%h full=%b empty=%b", dout, full, empty);
        end
        rd_en = 0;
        $finish;
    end
endmodule
