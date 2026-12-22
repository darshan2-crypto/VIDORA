`timescale 1ns/1ps

module fsm_101 (
    input  wire clk,
    input  wire rst_n,
    input  wire din,
    output reg  detected
);
    localparam [1:0] S_IDLE = 2'd0,
                     S_1    = 2'd1,
                     S_10   = 2'd2,
                     S_101  = 2'd3;

    reg [1:0] state, next_state;

    always @(posedge clk) begin
        if (!rst_n)
            state <= S_IDLE;
        else
            state <= next_state;
    end

    always @(*) begin
        next_state = state;
        case (state)
            S_IDLE: next_state = din ? S_1 : S_IDLE;
            S_1:    next_state = din ? S_1 : S_10;
            S_10:   next_state = din ? S_101 : S_IDLE;
            S_101:  next_state = din ? S_1 : S_10;
            default: next_state = S_IDLE;
        endcase
    end

    always @(*) begin
        detected = (state == S_101);
    end
endmodule
