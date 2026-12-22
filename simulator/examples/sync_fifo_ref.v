`timescale 1ns/1ps

module sync_fifo_ref #(
    parameter DATA_WIDTH = 8,
    parameter DEPTH      = 4
) (
    input  wire                  clk,
    input  wire                  rst_n,
    input  wire                  wr_en,
    input  wire                  rd_en,
    input  wire [DATA_WIDTH-1:0] din,
    output reg  [DATA_WIDTH-1:0] dout,
    output wire                  full,
    output wire                  empty
);
    localparam ADDR_W = $clog2(DEPTH);
    localparam CNT_W  = $clog2(DEPTH + 1);

    reg [DATA_WIDTH-1:0] mem [0:DEPTH-1];
    reg [ADDR_W-1:0] wr_ptr, rd_ptr;
    reg [CNT_W-1:0]  count;

    assign empty = (count == {CNT_W{1'b0}});
    assign full  = (count == DEPTH[CNT_W-1:0]);

    wire do_wr = wr_en && !full;
    wire do_rd = rd_en && !empty;

    always @(posedge clk) begin
        if (!rst_n) begin
            wr_ptr <= {ADDR_W{1'b0}};
            rd_ptr <= {ADDR_W{1'b0}};
            count  <= {CNT_W{1'b0}};
            dout   <= {DATA_WIDTH{1'b0}};
        end else begin
            if (do_wr) begin
                mem[wr_ptr] <= din;
                wr_ptr <= wr_ptr + {{(ADDR_W-1){1'b0}}, 1'b1};
            end
            if (do_rd) begin
                dout <= mem[rd_ptr];
                rd_ptr <= rd_ptr + {{(ADDR_W-1){1'b0}}, 1'b1};
            end
            case ({do_wr, do_rd})
                2'b10: count <= count + {{(CNT_W-1){1'b0}}, 1'b1};
                2'b01: count <= count - {{(CNT_W-1){1'b0}}, 1'b1};
                default: count <= count;
            endcase
        end
    end
endmodule
