`timescale 1ns/1ps
module tb_challenge;
    reg a, b, cin;
    wire sum, cout;
    integer i;
    reg exp_sum, exp_cout;
    full_adder dut (.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_challenge);
        for (i = 0; i < 8; i = i + 1) begin
            {a, b, cin} = i[2:0];
            {exp_cout, exp_sum} = a + b + cin;
            #5;
            if (sum === exp_sum && cout === exp_cout)
                $display("VT_CASE|%0d|vec_%b%b%b|PASS", i+1, a, b, cin);
            else
                $display("VT_CASE|%0d|vec_%b%b%b|FAIL", i+1, a, b, cin);
        end
        $finish;
    end
endmodule
