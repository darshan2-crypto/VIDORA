`timescale 1ns/1ps
module tb_challenge;
    reg clk = 0;
    reg rst_n, go;
    wire [1:0] state_out;
    // Expected cycle: 00 (IDLE) -> when go=1: 01 (ACTIVE) -> 10 (DONE) -> 00 (IDLE)
    fsm_controller dut (.clk(clk), .rst_n(rst_n), .go(go), .state_out(state_out));
    always #5 clk = ~clk;
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        rst_n = 0; go = 0;
        @(posedge clk); #1;
        if (state_out === 2'b00) $display("VT_CASE|1|reset_to_IDLE|PASS");
        else $display("VT_CASE|1|reset_to_IDLE|FAIL");

        rst_n = 1; go = 0;
        @(posedge clk); #1;
        if (state_out === 2'b00) $display("VT_CASE|2|stay_IDLE_when_go_0|PASS");
        else $display("VT_CASE|2|stay_IDLE_when_go_0|FAIL");

        go = 1;
        @(posedge clk); #1;
        if (state_out === 2'b01) $display("VT_CASE|3|transition_IDLE_to_ACTIVE|PASS");
        else $display("VT_CASE|3|transition_IDLE_to_ACTIVE|FAIL");

        go = 0;
        @(posedge clk); #1;
        if (state_out === 2'b10) $display("VT_CASE|4|transition_ACTIVE_to_DONE|PASS");
        else $display("VT_CASE|4|transition_ACTIVE_to_DONE|FAIL");

        @(posedge clk); #1;
        if (state_out === 2'b00) $display("VT_CASE|5|return_DONE_to_IDLE|PASS");
        else $display("VT_CASE|5|return_DONE_to_IDLE|FAIL");
        $finish;
    end
endmodule
