`timescale 1ns/1ps
module tb_challenge;
    reg clk = 0;
    reg rst_n, wr_en, rd_en;
    reg [7:0] din;
    wire [7:0] dout;
    wire full, empty;
    integer i;
    reg read_ok;

    sync_fifo #(.DATA_WIDTH(8), .DEPTH(4)) dut (
        .clk(clk), .rst_n(rst_n), .wr_en(wr_en), .rd_en(rd_en),
        .din(din), .dout(dout), .full(full), .empty(empty)
    );

    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        rst_n = 0; wr_en = 0; rd_en = 0; din = 8'h00;
        @(posedge clk); #1;
        if (empty === 1'b1 && full === 1'b0) $display("VT_CASE|1|reset_empty_not_full|PASS");
        else $display("VT_CASE|1|reset_empty_not_full|FAIL");

        rst_n = 1;
        // Write 4 bytes: A1, B2, C3, D4
        wr_en = 1;
        din = 8'hA1; @(posedge clk); #1;
        din = 8'hB2; @(posedge clk); #1;
        din = 8'hC3; @(posedge clk); #1;
        din = 8'hD4; @(posedge clk); #1;
        wr_en = 0;

        if (full === 1'b1 && empty === 1'b0) $display("VT_CASE|2|full_after_4_writes|PASS");
        else $display("VT_CASE|2|full_after_4_writes|FAIL");

        // Attempt extra write while full (should be ignored)
        wr_en = 1; din = 8'hFF; @(posedge clk); #1; wr_en = 0;

        // Read back 4 bytes in FIFO order
        read_ok = 1'b1;
        rd_en = 1;
        @(posedge clk); #1; if (dout !== 8'hA1) read_ok = 1'b0;
        @(posedge clk); #1; if (dout !== 8'hB2) read_ok = 1'b0;
        @(posedge clk); #1; if (dout !== 8'hC3) read_ok = 1'b0;
        @(posedge clk); #1; if (dout !== 8'hD4) read_ok = 1'b0;
        rd_en = 0;

        if (read_ok === 1'b1) $display("VT_CASE|3|fifo_ordering_preserved|PASS");
        else $display("VT_CASE|3|fifo_ordering_preserved|FAIL");

        if (empty === 1'b1 && full === 1'b0) $display("VT_CASE|4|empty_after_4_reads|PASS");
        else $display("VT_CASE|4|empty_after_4_reads|FAIL");
        $finish;
    end
endmodule
