`timescale 1ns/1ps

module tb_mux4to1;
    reg  [3:0] d;
    reg  [1:0] sel;
    wire       y;
    integer i;
    integer errors = 0;

    mux4to1 dut (.d(d), .sel(sel), .y(y));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_mux4to1);
        d = 4'b1010;
        for (i = 0; i < 4; i = i + 1) begin
            sel = i[1:0];
            #10;
            if (y !== d[sel]) errors = errors + 1;
            $display("sel=%b d=%b -> y=%b", sel, d, y);
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
