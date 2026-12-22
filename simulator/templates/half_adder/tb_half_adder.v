`timescale 1ns/1ps

module tb_half_adder;
    reg  a, b;
    wire sum, carry;
    integer i;
    integer errors = 0;

    half_adder dut (.a(a), .b(b), .sum(sum), .carry(carry));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_half_adder);
        for (i = 0; i < 4; i = i + 1) begin
            {a, b} = i[1:0];
            #10;
            if ({carry, sum} !== (a + b)) begin
                $display("FAIL a=%b b=%b sum=%b carry=%b", a, b, sum, carry);
                errors = errors + 1;
            end else begin
                $display("PASS a=%b b=%b -> sum=%b carry=%b", a, b, sum, carry);
            end
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
