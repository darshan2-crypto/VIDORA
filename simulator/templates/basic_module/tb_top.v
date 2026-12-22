`timescale 1ns/1ps

module tb_top;
    reg  a, b;
    wire y_and, y_xor;

    basic_logic dut (
        .a(a),
        .b(b),
        .y_and(y_and),
        .y_xor(y_xor)
    );

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_top);

        a = 0; b = 0; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 0; b = 1; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 1; b = 0; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        a = 1; b = 1; #10;
        $display("t=%0t a=%b b=%b -> y_and=%b y_xor=%b", $time, a, b, y_and, y_xor);
        #10;
        $finish;
    end
endmodule
