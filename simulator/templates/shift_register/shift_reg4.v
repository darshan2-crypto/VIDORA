`timescale 1ns/1ps

module shift_reg4 (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       en,
    input  wire       din,
    output reg  [3:0] q
);
    always @(posedge clk) begin
        if (!rst_n)
            q <= 4'b0000;
        else if (en)
            q <= {q[2:0], din};
    end
endmodule
