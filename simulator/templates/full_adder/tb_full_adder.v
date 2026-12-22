`timescale 1ns/1ps

module tb_full_adder;
    reg  a, b, cin;
    wire sum, cout;
    integer i;
    integer errors = 0;

    full_adder dut (.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_full_adder);
        for (i = 0; i < 8; i = i + 1) begin
            {a, b, cin} = i[2:0];
            #10;
            if ({cout, sum} !== (a + b + cin)) begin
                $display("FAIL a=%b b=%b cin=%b -> cout=%b sum=%b", a, b, cin, cout, sum);
                errors = errors + 1;
            end else begin
                $display("PASS a=%b b=%b cin=%b -> cout=%b sum=%b", a, b, cin, cout, sum);
            end
        end
        $display("Total errors: %0d", errors);
        $finish;
    end
endmodule
