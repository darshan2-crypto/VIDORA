"""End-to-end HDL simulator verification tests (all templates, reference FIFO, all 12 challenges, VCD API)."""

from pathlib import Path
import pytest

from app.sandbox.runner import detect_simulator_capabilities, run_hdl_simulation
from app.services.templates_data import TEMPLATES


def _require_sim():
    caps = detect_simulator_capabilities()
    if not caps["available"]:
        pytest.skip("Icarus Verilog simulator unavailable in current execution context")


def test_all_builtin_templates_compile_and_simulate_cleanly():
    _require_sim()
    for tpl_id, tpl in TEMPLATES.items():
        out = run_hdl_simulation(
            files=[{"path": f["path"], "content": f["content"]} for f in tpl["files"]],
            top_module=tpl["top_module"],
            standard="2005",
        )
        assert out.success is True, f"Template {tpl_id} failed: {out.compile_stderr} {out.sim_stderr}"
        assert out.status == "completed"
        assert out.vcd_content is not None and "$enddefinitions" in out.vcd_content
        assert "FAIL" not in out.sim_stdout


def test_reference_sync_fifo_example():
    _require_sim()
    repo_root = Path(__file__).resolve().parents[2]
    fifo_v = (repo_root / "simulator" / "examples" / "sync_fifo_ref.v").read_text(encoding="utf-8")
    tb_v = (repo_root / "simulator" / "examples" / "tb_sync_fifo_ref.v").read_text(encoding="utf-8")
    out = run_hdl_simulation(
        files=[{"path": "sync_fifo_ref.v", "content": fifo_v}, {"path": "tb_sync_fifo_ref.v", "content": tb_v}],
        top_module="tb_sync_fifo_ref",
    )
    assert out.success is True
    assert "full=1 empty=0" in out.sim_stdout
    assert "dout=0x44 full=0 empty=1" in out.sim_stdout
    assert out.vcd_content is not None


def test_compile_error_and_timeout_detection(monkeypatch):
    _require_sim()
    monkeypatch.setenv("SIM_TIMEOUT_SECONDS", "2")
    from app.config import get_settings
    get_settings.cache_clear()
    try:
        bad = run_hdl_simulation(
            files=[{"path": "bad.v", "content": "module broken(input a output y); assign y = ; endmodule"}],
            top_module="broken",
        )
        assert bad.success is False
        assert bad.status == "compile_error"
        assert bad.compile_stderr != ""

        inf = run_hdl_simulation(
            files=[{"path": "inf.v", "content": "module inf; reg c=0; always #1 c=~c; endmodule"}],
            top_module="inf",
        )
        assert inf.success is False
        assert inf.status == "timeout"
    finally:
        get_settings.cache_clear()


def test_end_to_end_project_compile_run_and_waveform_api(client):
    _require_sim()
    proj = client.post(
        "/api/projects",
        json={"name": "E2E Counter", "project_type": "rtl", "template": "counter"},
    ).json()
    files = [{"path": f["path"], "content": f["content"]} for f in proj["files"]]

    comp = client.post(
        "/api/simulations/compile",
        json={"project_id": proj["id"], "top_module": proj["topModule"], "standard": "2005", "files": files},
    )
    assert comp.status_code == 200
    assert comp.json()["result"]["success"] is True

    run = client.post(
        "/api/simulations/run",
        json={"project_id": proj["id"], "top_module": proj["topModule"], "standard": "2005", "files": files},
    )
    assert run.status_code == 200
    sim_data = run.json()
    assert sim_data["status"] == "completed"
    assert sim_data["result"]["hasWaveform"] is True
    assert len(sim_data["waveform"]["signals"]) >= 3

    wf_res = client.get(f"/api/simulations/{sim_data['id']}/waveform")
    assert wf_res.status_code == 200
    assert wf_res.json()["waveform"]["endTime"] > 0

    raw_vcd = client.get(f"/api/simulations/{sim_data['id']}/waveform?raw=true")
    assert raw_vcd.status_code == 200
    assert "$enddefinitions" in raw_vcd.text


def test_systemverilog_g2012_subset_compiles_and_runs():
    _require_sim()
    sv_code = """`timescale 1ns/1ps
module sv_fsm_min (
    input  logic clk,
    input  logic rst_n,
    output logic [1:0] st
);
    typedef enum logic [1:0] {S0=2'd0, S1=2'd1} state_t;
    state_t cur, nxt;
    always_ff @(posedge clk) begin
        if (!rst_n) cur <= S0;
        else        cur <= nxt;
    end
    always_comb begin
        if (cur == S0) nxt = S1;
        else           nxt = S0;
        st = cur;
    end
endmodule

module tb_sv;
    logic clk = 0;
    logic rst_n = 0;
    logic [1:0] st;
    sv_fsm_min dut (.clk(clk), .rst_n(rst_n), .st(st));
    always #5 clk = ~clk;
    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_sv);
        @(posedge clk); #1;
        rst_n = 1;
        @(posedge clk); #1;
        $display("SV_ST=%0d", st);
        $finish;
    end
endmodule
"""
    out = run_hdl_simulation(
        files=[{"path": "sv_fsm_min.sv", "content": sv_code}],
        top_module="tb_sv",
        standard="2012",
    )
    assert out.success is True
    assert "SV_ST=1" in out.sim_stdout
    assert out.vcd_content is not None


def test_cadence_verilog_stop_shm_and_sv_auto_compat():
    _require_sim()
    cadence_dut = """module cadence_reg (D, clk, rst, Q);
input D, clk, rst;
output Q;
reg Q;
always @(posedge clk) begin
  if (rst) Q <= 1'b0;
  else Q <= D;
end
endmodule
"""
    cadence_tb = """`timescale 1ns/1ps
module tb_cadence_reg;
reg D = 0, clk = 0, rst = 1;
wire Q;
cadence_reg uut(D, clk, rst, Q);
always #5 clk = ~clk;
initial begin
  $shm_open("waves.shm");
  $shm_probe("AS");
  #10 rst = 0; D = 1;
  #12 $display("CADENCE_Q=%b", Q);
  $stop;
end
endmodule
"""
    out = run_hdl_simulation(
        files=[
            {"path": "cadence_reg.v", "content": cadence_dut},
            {"path": "tb_cadence_reg.v", "content": cadence_tb},
        ],
        top_module="tb_cadence_reg",
        standard="2005",
    )
    assert out.success is True, out
    assert out.exit_code == 0
    assert "CADENCE_Q=1" in out.sim_stdout
    assert out.vcd_content is not None

    # SystemVerilog constructs pasted into default '2005' project must auto-compile with -g2012
    sv_default = """`timescale 1ns/1ps
module sv_default_tb;
  logic clk = 0;
  logic [1:0] cnt = 2'd0;
  always #5 clk = ~clk;
  always_ff @(posedge clk) cnt <= cnt + 2'd1;
  initial begin
    #16 $display("SV_AUTO_CNT=%0d", cnt);
    $stop;
  end
endmodule
"""
    sv_out = run_hdl_simulation(
        files=[{"path": "design.v", "content": sv_default}],
        top_module="sv_default_tb",
        standard="2005",
    )
    assert sv_out.success is True, sv_out
    assert "SV_AUTO_CNT=2" in sv_out.sim_stdout
    assert sv_out.vcd_content is not None


def test_all_12_challenges_real_evaluation(client):
    _require_sim()

    # Buggy submission must fail
    buggy = "`timescale 1ns/1ps\nmodule and_gate(input wire a, input wire b, output wire y);\n  assign y = a | b;\nendmodule\n"
    r_fail = client.post("/api/challenges/and-gate/submit", json={"code": buggy})
    assert r_fail.status_code == 200
    assert r_fail.json()["status"] == "failed"
    assert r_fail.json()["score"] < 100.0

    solutions = {
        "and-gate": "`timescale 1ns/1ps\nmodule and_gate(input wire a, b, output wire y); assign y = a & b; endmodule\n",
        "or-gate": "`timescale 1ns/1ps\nmodule or_gate(input wire a, b, output wire y); assign y = a | b; endmodule\n",
        "not-gate": "`timescale 1ns/1ps\nmodule not_gate(input wire a, output wire y); assign y = ~a; endmodule\n",
        "half-adder": "`timescale 1ns/1ps\nmodule half_adder(input wire a, b, output wire sum, carry); assign sum = a ^ b; assign carry = a & b; endmodule\n",
        "full-adder": "`timescale 1ns/1ps\nmodule full_adder(input wire a, b, cin, output wire sum, cout); assign {cout, sum} = a + b + cin; endmodule\n",
        "mux-4to1": "`timescale 1ns/1ps\nmodule mux4to1(input wire [3:0] d, input wire [1:0] sel, output reg y); always @(*) y = d[sel]; endmodule\n",
        "decoder-2to4": "`timescale 1ns/1ps\nmodule decoder2to4(input wire [1:0] a, input wire en, output reg [3:0] y); always @(*) y = en ? (4'b0001 << a) : 4'b0000; endmodule\n",
        "counter-4bit": "`timescale 1ns/1ps\nmodule counter4(input wire clk, rst_n, en, output reg [3:0] count); always @(posedge clk) begin if (!rst_n) count <= 0; else if (en) count <= count + 4'd1; end endmodule\n",
        "shift-register": "`timescale 1ns/1ps\nmodule shift_reg4(input wire clk, rst_n, en, din, output reg [3:0] q); always @(posedge clk) begin if (!rst_n) q <= 0; else if (en) q <= {q[2:0], din}; end endmodule\n",
        "sequence-detector": """`timescale 1ns/1ps
module seq_detector_101(input wire clk, rst_n, din, output reg detected);
  localparam [1:0] S0=0, S1=1, S10=2, S101=3;
  reg [1:0] st, nxt;
  always @(posedge clk) st <= !rst_n ? S0 : nxt;
  always @(*) begin
    case (st)
      S0:   nxt = din ? S1 : S0;
      S1:   nxt = din ? S1 : S10;
      S10:  nxt = din ? S101 : S0;
      S101: nxt = din ? S1 : S10;
      default: nxt = S0;
    endcase
    detected = (st == S101);
  end
endmodule
""",
        "fsm-design": """`timescale 1ns/1ps
module fsm_controller(input wire clk, rst_n, go, output reg [1:0] state_out);
  localparam [1:0] IDLE=2'b00, ACTIVE=2'b01, DONE=2'b10;
  always @(posedge clk) begin
    if (!rst_n) state_out <= IDLE;
    else case (state_out)
      IDLE:   state_out <= go ? ACTIVE : IDLE;
      ACTIVE: state_out <= DONE;
      DONE:   state_out <= IDLE;
      default: state_out <= IDLE;
    endcase
  end
endmodule
""",
        "sync-fifo": """`timescale 1ns/1ps
module sync_fifo #(parameter DATA_WIDTH = 8, parameter DEPTH = 4) (
    input wire clk, rst_n, wr_en, rd_en,
    input wire [DATA_WIDTH-1:0] din,
    output reg [DATA_WIDTH-1:0] dout,
    output wire full, empty
);
    reg [DATA_WIDTH-1:0] mem [0:DEPTH-1];
    reg [1:0] wp, rp;
    reg [2:0] cnt;
    assign empty = (cnt == 0);
    assign full  = (cnt == DEPTH);
    wire dw = wr_en && !full;
    wire dr = rd_en && !empty;
    always @(posedge clk) begin
        if (!rst_n) begin wp <= 0; rp <= 0; cnt <= 0; dout <= 0; end
        else begin
            if (dw) begin mem[wp] <= din; wp <= wp + 1'b1; end
            if (dr) begin dout <= mem[rp]; rp <= rp + 1'b1; end
            case ({dw, dr})
                2'b10: cnt <= cnt + 1'b1;
                2'b01: cnt <= cnt - 1'b1;
                default: cnt <= cnt;
            endcase
        end
    end
endmodule
""",
    }

    for slug, rtl in solutions.items():
        res = client.post(f"/api/challenges/{slug}/submit", json={"code": rtl})
        assert res.status_code == 200, f"{slug} HTTP error: {res.text}"
        body = res.json()
        assert body["status"] == "passed", f"{slug} failed: {body}"
        assert body["score"] == 100.0
        assert body["passedCases"] == body["totalCases"] and body["totalCases"] >= 2


def test_learning_ai_tutor_and_leetcode_challenge_features(client):
    _require_sim()

    # 1. Enriched Learning Hub content + offline AI doubt resolution
    lesson_res = client.get("/api/lessons/sequential-logic")
    assert lesson_res.status_code == 200
    lesson = lesson_res.json()
    assert len(lesson["content"]["learning_objectives"]) >= 2
    assert len(lesson["content"]["deep_dive_sections"]) >= 1
    assert len(lesson["content"]["common_pitfalls"]) >= 1

    assist_res = client.post(
        "/api/lessons/sequential-logic/assist",
        json={"question": "Why should I use non-blocking <= instead of blocking = in sequential blocks?"},
    )
    assert assist_res.status_code == 200
    assist = assist_res.json()
    assert assist["providerUsed"] == "builtin-rtl-tutor"
    assert "<=" in assist["answer"]

    # Word-boundary fix + base conversion (no false X/Z substring trigger on "0xAF")
    conv_res = client.post(
        "/api/lessons/intro-digital-design/assist",
        json={"question": "convert 0xAF to binary"},
    )
    assert conv_res.status_code == 200
    conv = conv_res.json()
    assert "175" in conv["answer"] and "10101111" in conv["answer"]
    assert "high-impedance" not in conv["answer"].lower()

    # Cross-lesson lookup across all curriculum modules
    fifo_res = client.post(
        "/api/lessons/intro-digital-design/assist",
        json={"question": "How does a synchronous FIFO buffer work?"},
    )
    assert fifo_res.status_code == 200
    assert "fifo" in fifo_res.json()["answer"].lower()

    # Live LeetCode Lab code debugging -> returns actionable feedback or proposedLabCode
    lab_debug_res = client.post(
        "/api/lessons/sequential-logic/assist",
        json={
            "question": "Debug my lab code",
            "labCode": "module dff(input clk, input d, output reg q);\n  always @(posedge clk) q = d;\nendmodule\n",
            "labChallengeTitle": "4-bit Counter",
            "labFailedCases": ["Reset to 0 failed"],
        },
    )
    assert lab_debug_res.status_code == 200
    lab_debug = lab_debug_res.json()
    assert ("<=" in (lab_debug.get("proposedLabCode") or "") or "<=" in lab_debug["answer"] or "dff" in lab_debug["answer"].lower())

    # 2. LeetCode challenge metadata (never leaking private testbench, includes full referenceSolution) + Run Sample mode
    ch_res = client.get("/api/challenges/and-gate")
    assert ch_res.status_code == 200
    ch = ch_res.json()
    assert "private_testbench_path" not in ch
    assert "VT_CASE" not in (ch.get("sampleTestbench") or "")
    assert len(ch["examples"]) >= 1
    assert len(ch["hints"]) >= 1
    assert ch["editorial"]["approachTitle"]
    assert "module and_gate" in (ch["editorial"].get("referenceSolution") or "")

    run_res = client.post(
        "/api/challenges/and-gate/run",
        json={
            "code": ch["editorial"]["referenceSolution"],
            "standard": "2005",
        },
    )
    assert run_res.status_code == 200
    run_body = run_res.json()
    assert run_body["success"] is True
    assert run_body["waveform"] is not None
    assert "CASE 1&1 -> y=1" in run_body["simOutput"]


def test_learning_ai_general_factual_wikipedia_fallback(client, monkeypatch):
    from app.services import debug_assistant

    monkeypatch.setattr(
        debug_assistant,
        "_lookup_wikipedia_summary",
        lambda q: (
            "Narendra Modi",
            "Narendra Damodardas Modi is an Indian politician who has served as the prime minister of India since 2014.",
            "https://en.wikipedia.org/wiki/Narendra_Modi",
        ),
    )

    res = client.post(
        "/api/lessons/intro-digital-design/assist",
        json={"question": "the modi is who?"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["providerUsed"] == "builtin-tutor + wikipedia"
    assert "Narendra Modi" in body["answer"]
    assert "prime minister of India" in body["answer"]


def test_challenge_grader_spoof_rejected_and_submission_waveform(client):
    _require_sim()
    # Grader marker & $finish spoofing inside user submission must be rejected (HTTP 400)
    spoof1 = client.post(
        "/api/challenges/and-gate/submit",
        json={"code": "module and_gate(input a, b, output y); initial $display(\"VT_CASE|1\"); assign y = a & b; endmodule"},
    )
    assert spoof1.status_code == 400

    spoof2 = client.post(
        "/api/challenges/and-gate/submit",
        json={"code": "module and_gate(input a, b, output y); initial $finish; assign y = a & b; endmodule"},
    )
    assert spoof2.status_code == 400

    # Real passing submission generates downloadable VCD + JSON waveform
    ch = client.get("/api/challenges/and-gate").json()
    sub = client.post(
        "/api/challenges/and-gate/submit",
        json={"code": ch["editorial"]["referenceSolution"], "standard": "2005"},
    )
    assert sub.status_code == 200
    sub_body = sub.json()
    assert sub_body["status"] == "passed"
    assert sub_body["score"] == 100.0
    sub_id = sub_body["submissionId"]

    me_subs = client.get("/api/challenges/submissions/me")
    assert me_subs.status_code == 200
    mine = [s for s in me_subs.json()["submissions"] if s["id"] == sub_id]
    assert len(mine) == 1
    assert mine[0]["hasWaveform"] is True

    ch_subs = client.get("/api/challenges/and-gate/submissions")
    assert ch_subs.status_code == 200
    assert any(s["id"] == sub_id and s["hasWaveform"] is True for s in ch_subs.json()["submissions"])

    wf_json = client.get(f"/api/challenges/submissions/{sub_id}/waveform")
    assert wf_json.status_code == 200
    assert len(wf_json.json()["waveform"]["signals"]) >= 1

    wf_raw = client.get(f"/api/challenges/submissions/{sub_id}/waveform?raw=true")
    assert wf_raw.status_code == 200
    assert "$enddefinitions" in wf_raw.text


def test_leetcode_bookmarks_notes_structured_cases_and_rtl_metrics(client):
    _require_sim()

    # Bookmark toggle + persistence
    bm1 = client.post("/api/challenges/and-gate/bookmark")
    assert bm1.status_code == 200 and bm1.json()["bookmarked"] is True

    ch_list = client.get("/api/challenges").json()
    assert "dailyChallengeSlug" in ch_list and "streakDays" in ch_list
    and_item = next(c for c in ch_list["challenges"] if c["slug"] == "and-gate")
    assert and_item["bookmarked"] is True

    # Personal notes save + persistence
    note_res = client.put("/api/challenges/and-gate/note", json={"note": "Use continuous assign y = a & b."})
    assert note_res.status_code == 200
    ch_detail = client.get("/api/challenges/and-gate").json()
    assert ch_detail["bookmarked"] is True
    assert ch_detail["userNote"] == "Use continuous assign y = a & b."
    assert len(ch_detail["relatedProblems"]) >= 1

    # Structured interactive sample case execution with real Icarus Verilog
    run_cases = client.post(
        "/api/challenges/and-gate/run",
        json={
            "code": ch_detail["editorial"]["referenceSolution"],
            "standard": "2005",
            "structured_cases": [
                {"inputs": {"a": "0", "b": "1"}, "expected": {"y": "0"}},
                {"inputs": {"a": "1", "b": "1"}, "expected": {"y": "1"}},
            ],
        },
    )
    assert run_cases.status_code == 200
    rb = run_cases.json()
    assert rb["success"] is True
    assert len(rb["caseResults"]) == 2
    assert all(c["status"] == "pass" for c in rb["caseResults"])

    # Graded submission returns deterministic RTL structural metrics
    sub = client.post(
        "/api/challenges/and-gate/submit",
        json={"code": ch_detail["editorial"]["referenceSolution"], "standard": "2005"},
    )
    assert sub.status_code == 200
    sb = sub.json()
    assert sb["rtlMetrics"]["combBlocks"] >= 1
    assert sb["rtlMetrics"]["flipFlopSignals"] == 0


def test_notes_pdf_export_upload_extract_and_user_isolation(client):
    # 1. Generate a real PDF from Study Notes
    exp_res = client.post(
        "/api/notes/export-pdf",
        json={
            "title": "Sequential Logic",
            "notes": [
                {
                    "title": "Flip-Flop Rule",
                    "tag": "RTL Pattern",
                    "body": "Use non-blocking <= inside posedge clk blocks.",
                    "code": "always @(posedge clk) q <= d;",
                }
            ],
            "scratchpad": "Check setup and hold margins.",
        },
    )
    assert exp_res.status_code == 200
    assert exp_res.headers["content-type"].startswith("application/pdf")
    pdf_bytes = exp_res.content
    assert pdf_bytes.startswith(b"%PDF-1.4")

    # 2. Reject invalid non-PDF uploads
    bad_res = client.post(
        "/api/notes/pdf",
        files={"file": ("evil.pdf", b"not a real pdf binary", "application/pdf")},
    )
    assert bad_res.status_code == 400

    # 3. Upload valid PDF, verify page count + text extraction + retrieval
    up_res = client.post(
        "/api/notes/pdf",
        files={"file": ("seq_notes.pdf", pdf_bytes, "application/pdf")},
    )
    assert up_res.status_code == 200
    info = up_res.json()
    att_id = info["id"]
    assert info["filename"] == "seq_notes.pdf"
    assert info["pageCount"] >= 1
    assert "Flip-Flop Rule" in info["extractedText"]

    dl_res = client.get(f"/api/notes/pdf/{att_id}")
    assert dl_res.status_code == 200
    assert dl_res.content == pdf_bytes

    # 4. Ownership isolation: another user cannot fetch or delete the PDF
    rb = client.post(
        "/api/auth/register",
        json={"email": "pdfother@example.com", "username": "pdfother", "password": "password123"},
    )
    assert rb.status_code == 201
    other_headers = {"Authorization": f"Bearer {rb.json()['accessToken']}"}
    assert client.get(f"/api/notes/pdf/{att_id}", headers=other_headers).status_code == 404
    assert client.delete(f"/api/notes/pdf/{att_id}", headers=other_headers).json()["deleted"] is False

    # 5. Owner deletes cleanly
    del_res = client.delete(f"/api/notes/pdf/{att_id}")
    assert del_res.status_code == 200 and del_res.json()["deleted"] is True
    assert client.get(f"/api/notes/pdf/{att_id}").status_code == 404

    # 6. FlateDecode compressed stream extraction + /Pages /Count + Unicode export sanitization
    import zlib
    from app.services.pdf_utils import extract_pdf_metadata_and_text, generate_notes_pdf

    comp_stream = zlib.compress(b"BT /F1 12 Tf 1 0 0 1 50 700 Tm (Compressed Verilog Pipeline) Tj ET")
    fake_flate_pdf = (
        b"%PDF-1.5\n"
        b"1 0 obj << /Type /Pages /Count 3 /Kids [2 0 R] >> endobj\n"
        b"2 0 obj << /Length " + str(len(comp_stream)).encode() + b" /Filter /FlateDecode >>\nstream\n"
        + comp_stream
        + b"\nendstream\nendobj\n%%EOF"
    )
    meta_flate = extract_pdf_metadata_and_text(fake_flate_pdf)
    assert meta_flate["pageCount"] == 3
    assert "Compressed Verilog Pipeline" in meta_flate["extractedText"]

    multi_notes = [
        {"title": f"Rule {i} — Timing → FF", "tag": "Concept", "body": "• Keep t_comb ≤ T_clk - t_setup"}
        for i in range(18)
    ]
    multi_pdf = generate_notes_pdf("MultiPage Notes", multi_notes, "Scratchpad ✓")
    multi_meta = extract_pdf_metadata_and_text(multi_pdf)
    assert multi_meta["pageCount"] >= 2
    assert "t_comb <= T_clk - t_setup" in multi_meta["extractedText"]


def test_all_16_lessons_have_detailed_study_notes(client):
    lessons_res = client.get("/api/lessons")
    assert lessons_res.status_code == 200
    lessons = lessons_res.json()["lessons"]
    assert len(lessons) == 16

    for item in lessons:
        det_res = client.get(f"/api/lessons/{item['slug']}")
        assert det_res.status_code == 200
        notes = det_res.json()["content"].get("detailed_notes")
        assert isinstance(notes, dict), f"Missing detailed_notes for {item['slug']}"
        assert notes.get("title")
        assert len(notes.get("summary_bullets", [])) >= 4
        assert len(notes.get("table_headers", [])) >= 2
        assert len(notes.get("table_rows", [])) >= 3
        assert len(notes.get("design_checklist", [])) >= 3
        assert notes.get("annotated_template", "").strip()

