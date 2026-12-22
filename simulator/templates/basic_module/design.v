`timescale 1ns/1ps

module basic_logic (
    input  wire a,
    input  wire b,
    output wire y_and,
    output wire y_xor
);
    assign y_and = a & b;
    assign y_xor = a ^ b;
endmodule
