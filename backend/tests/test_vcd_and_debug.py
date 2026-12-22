"""Tests for VCD parser, Debugging Assistant, and Sandbox input validation."""

import json

import pytest

from app.sandbox.runner import validate_source_files
from app.services.debug_assistant import analyze_compile_and_rtl
from app.services.vcd_parser import parse_vcd


SAMPLE_VCD = """$date
   Dec 19 2026
$end
$version
   Icarus Verilog
$end
$timescale
   1ns
$end
$scope module tb_top $end
$var wire 1 ! clk $end
$var reg 4 " count [3:0] $end
$scope module dut $end
$var wire 1 # overflow $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
$dumpvars
0!
b0000 "
0#
$end
#5
1!
b1 "
#10
0!
bx "
z#
#15
1!
b1111 "
0#
"""


def test_vcd_parser_handles_scalar_vector_scopes_and_xz():
    parsed = parse_vcd(SAMPLE_VCD)
    assert parsed["timescale"] == "1ns"
    assert parsed["endTime"] == 15
    assert len(parsed["signals"]) == 3

    by_name = {s["fullName"]: s for s in parsed["signals"]}
    assert by_name["tb_top.clk"]["width"] == 1
    assert by_name["tb_top.count"]["width"] == 4
    assert by_name["tb_top.dut.overflow"]["scope"] == "tb_top.dut"

    count_tr = by_name["tb_top.count"]["transitions"]
    assert count_tr[0] == {"time": 0, "value": "0000"}
    assert count_tr[1] == {"time": 5, "value": "0001"}
    assert count_tr[2] == {"time": 10, "value": "xxxx"}
    assert count_tr[3] == {"time": 15, "value": "1111"}


def test_debug_assistant_explains_compiler_and_rtl_issues():
    files = [
        {
            "path": "bad_seq.v",
            "content": "module bad_seq(input clk, input d, output reg q);\n  always @(posedge clk) begin\n    q = d;\n  end\nendmodule\n",
        }
    ]
    diags = analyze_compile_and_rtl(
        files,
        compile_stderr="bad_seq.v:3: error: q is not a valid l-value for procedural assignment.",
    )
    titles = [d["title"] for d in diags]
    assert any("wire vs reg" in t for t in titles)
    assert any("Blocking Assignment" in t for t in titles)


def test_sandbox_rejects_traversal_and_forbidden_system_paths():
    with pytest.raises(ValueError):
        validate_source_files([{"path": "../escape.v", "content": "module m; endmodule"}])

    with pytest.raises(ValueError):
        validate_source_files([{"path": "hack.v", "content": 'initial $fopen("/etc/passwd", "r");'}])

    with pytest.raises(ValueError):
        validate_source_files([{"path": "hack2.v", "content": 'initial $system("id");'}])


def test_scoped_ai_debug_assistant_patches_only_target_code_file(client, monkeypatch):
    bad_rtl = (
        "module seq_err(input wire clk, input wire d, output wire q);\n"
        "  always @(posedge clk) begin\n"
        "    q = d;\n"
        "  end\n"
        "endmodule\n"
    )
    res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "seq_err.v",
            "target_file_content": bad_rtl,
            "compile_stderr": "seq_err.v:3: error: q is not a valid l-value for procedural assignment.",
            "user_question": "Fix this error in seq_err.v",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["targetFile"] == "seq_err.v"
    assert body["editScope"] == "single-active-code-file-only"
    assert body["hasPatch"] is True
    assert "output reg q" in body["patchedContent"]
    assert "q <= d;" in body["patchedContent"]
    assert "--- a/seq_err.v" in body["unifiedDiff"]

    # Reject non-HDL / traversal target files strictly
    for forbidden in ("../backend/app/main.py", ".env", "circuit.json", "/etc/passwd"):
        bad_req = client.post(
            "/api/debug/assist",
            json={"target_file_path": forbidden, "target_file_content": "x"},
        )
        assert bad_req.status_code == 400

    # Verify optional external LLM integration path and clean fallback
    import app.services.debug_assistant as da_mod

    monkeypatch.setattr(
        da_mod,
        "_call_external_llm",
        lambda **_kw: {
            "explanation": "AI fixed output declaration.",
            "summary": "Convert wire to reg",
            "patchedContent": "module m(output reg q); endmodule\n",
        },
    )
    llm_res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "m.v",
            "target_file_content": "module m(output wire q); endmodule\n",
            "provider": "openai",
            "model": "gpt-4o-mini",
            "api_key": "sk-test",
        },
    )
    assert llm_res.status_code == 200
    assert llm_res.json()["providerUsed"] == "openai:gpt-4o-mini"
    assert "output reg q" in llm_res.json()["patchedContent"]


def test_dumpvars_mismatch_auto_fix_and_auto_vcd_fallback(client):
    # 1. Mismatched $dumpvars(0, tb_counter4) inside module tb_top (plus leftover dummy reg)
    broken_tb = (
        "`timescale 1ns/1ps\n"
        "module tb_top;\n"
        "    reg clk = 0;\n"
        "    reg tb_counter4;\n"
        "    always #5 clk = ~clk;\n"
        "    initial begin\n"
        '        $dumpfile("counter4.vcd");\n'
        "        $dumpvars(0, tb_counter4);\n"
        "        #20 $finish;\n"
        "    end\n"
        "endmodule\n"
    )
    assist_res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_top.v",
            "target_file_content": broken_tb,
            "compile_stderr": "tb_top.v:8: error: Unable to bind wire/reg/memory `tb_counter4'",
            "user_question": "Fix waveform not generating",
        },
    )
    assert assist_res.status_code == 200
    data = assist_res.json()
    assert data["hasPatch"] is True
    assert "$dumpvars(0, tb_top);" in data["patchedContent"]
    assert "reg tb_counter4;" not in data["patchedContent"]
    assert any("$dumpvars" in d["title"] for d in data["diagnostics"])

    # 2. Testbench without $dumpfile / $dumpvars still captures real multi-signal VCD via auto-VCD helper
    no_vcd_tb = (
        "`timescale 1ns/1ps\n"
        "module tb_auto;\n"
        "    reg a = 0;\n"
        "    wire y;\n"
        "    assign y = ~a;\n"
        "    initial begin\n"
        "        #5 a = 1;\n"
        "        #5 $finish;\n"
        "    end\n"
        "endmodule\n"
    )
    sim_res = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_auto",
            "standard": "2005",
            "files": [{"path": "tb_auto.v", "content": no_vcd_tb}],
        },
    )
    assert sim_res.status_code == 200
    sim_body = sim_res.json()
    assert sim_body["result"]["success"] is True
    assert sim_body["waveform"] is not None
    sig_names = {s["name"] for s in sim_body["waveform"]["signals"]}
    assert {"a", "y"}.issubset(sig_names)


def test_enhanced_ai_modes_and_simulator_os_switcher(client):
    dut_code = (
        "`timescale 1ns/1ps\n"
        "module reg_acc(input wire clk, input wire rst_n, input wire [3:0] d, output reg [3:0] q);\n"
        "  always @(posedge clk) begin\n"
        "    if (!rst_n) q <= 4'd0;\n"
        "    else        q <= q + d;\n"
        "  end\n"
        "endmodule\n"
    )

    # 1. Explain Line-by-Line mode (never edits DUT)
    ex = client.post(
        "/api/debug/assist",
        json={"target_file_path": "reg_acc.v", "target_file_content": dut_code, "assist_mode": "explain"},
    )
    assert ex.status_code == 200
    assert "Line-by-Line Walkthrough" in ex.json()["explanation"]
    assert ex.json()["hasPatch"] is False

    # 2. Generate Testbench mode (emits runnable TB in generatedCodeBlock, keeps dut.v untouched)
    tb = client.post(
        "/api/debug/assist",
        json={"target_file_path": "reg_acc.v", "target_file_content": dut_code, "assist_mode": "testbench"},
    )
    assert tb.status_code == 200
    tb_body = tb.json()
    assert tb_body["hasPatch"] is False
    assert "module tb_reg_acc;" in tb_body["generatedCodeBlock"]
    assert "$dumpfile" in tb_body["generatedCodeBlock"]

    # 3. Waveform Analyzer & Socratic Coach modes
    wf = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "reg_acc.v",
            "target_file_content": dut_code,
            "assist_mode": "waveform",
            "waveform_summary": {
                "timescale": "1ps",
                "endTime": 50000,
                "signals": [
                    {"name": "clk", "width": 1, "transitionCount": 10, "lastValue": "1"},
                    {"name": "q", "width": 4, "transitionCount": 1, "lastValue": "xxxx"},
                ],
            },
        },
    )
    assert wf.status_code == 200
    assert "Unknown 'X' Warning" in wf.json()["explanation"]

    soc = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "submission.v",
            "target_file_content": dut_code,
            "assist_mode": "socratic",
            "challenge_context": {"title": "Accumulator", "failedCases": ["reset_zero"]},
        },
    )
    assert soc.status_code == 200
    assert "reset_zero" in soc.json()["explanation"]

    # 4. Simulator OS runtime switcher + capability inspection
    st = client.get("/api/simulator/status")
    assert st.status_code == 200
    st_body = st.json()
    assert "availableModes" in st_body and "hostOs" in st_body
    orig_mode = st_body["configuredMode"]

    bad_cfg = client.put("/api/simulator/config", json={"simulator_mode": "solaris"})
    assert bad_cfg.status_code == 422

    try:
        sw = client.put("/api/simulator/config", json={"simulator_mode": "wsl", "wsl_distro": "Ubuntu"})
        assert sw.status_code == 200
        assert sw.json()["configuredMode"] == "wsl"
    finally:
        client.put("/api/simulator/config", json={"simulator_mode": orig_mode})


def test_vcd_aliases_comments_indexed_signals_and_security_guards(client):
    from app.services.debug_assistant import _validate_llm_base_url
    from app.services.vcd_parser import parse_vcd

    vcd_text = (
        "$timescale 1ns $end\n"
        "$scope module top $end\n"
        "$var wire 1 ! clk $end\n"
        "$var wire 1 ! clk_alias $end\n"
        "$var wire 1 \" bus[2] $end\n"
        "$var real 64 # analog $end\n"
        "$upscope $end\n"
        "$enddefinitions $end\n"
        "$comment initial marker $end\n"
        "#0\n"
        "0!\n"
        "1\"\n"
        "r0.0 #\n"
        "#10\n"
        "1!\n"
        "r1.25 #\n"
    )
    parsed = parse_vcd(vcd_text)
    by_name = {s["name"]: s for s in parsed["signals"]}
    assert "clk" in by_name and "clk_alias" in by_name
    assert by_name["clk"]["transitions"] == by_name["clk_alias"]["transitions"]
    assert "bus[2]" in by_name
    assert by_name["analog"]["transitions"][-1]["value"] == "1.25"

    # SSRF / URL scheme validation
    for bad_url in ["file:///etc/passwd", "http://127.0.0.1:11434/v1", "http://169.254.169.254/latest"]:
        with pytest.raises(ValueError):
            _validate_llm_base_url(bad_url, "openai")

    # Arbitrary binary execution blocked on simulator config endpoint
    bad_bin = client.put("/api/simulator/config", json={"simulator_mode": "native", "iverilog_path": "python"})
    assert bad_bin.status_code == 400


def test_enhanced_ai_live_compiler_static_fixes_math_and_providers(client):
    # 1. AI provider status + connection check
    st = client.get("/api/ai/status")
    assert st.status_code == 200
    st_body = st.json()
    assert "presets" in st_body and "groq" in st_body["presets"] and "gemini" in st_body["presets"]

    chk = client.post("/api/ai/test", json={"provider": "builtin"})
    assert chk.status_code == 200
    assert chk.json()["ok"] is True

    bad_chk = client.post("/api/ai/test", json={"provider": "openai", "base_url": "file:///etc/passwd"})
    assert bad_chk.status_code == 400

    # 2. Live static dataflow + incomplete sensitivity + comb <= repair WITHOUT compile_stderr
    buggy_comb = (
        "module bad_mux(input a, input b, input sel, output wire y);\n"
        "  always @(a) begin\n"
        "    if (sel) y <= a;\n"
        "    else y <= b;\n"
        "  end\n"
        "endmodule\n"
    )
    fix_res = client.post(
        "/api/debug/assist",
        json={"target_file_path": "bad_mux.v", "target_file_content": buggy_comb, "assist_mode": "debug"},
    )
    assert fix_res.status_code == 200
    fix_body = fix_res.json()
    assert fix_body["hasPatch"] is True
    assert "output reg y" in fix_body["patchedContent"]
    assert "always @(*)" in fix_body["patchedContent"]
    assert "y = a" in fix_body["patchedContent"]

    # 3. Optimize mode + free-form line/synthesis asks
    opt_res = client.post(
        "/api/debug/assist",
        json={"target_file_path": "bad_mux.v", "target_file_content": fix_body["patchedContent"], "assist_mode": "optimize"},
    )
    assert opt_res.status_code == 200
    assert "Optimization Report" in opt_res.json()["explanation"]

    gen_res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "new_cnt.v",
            "target_file_content": "",
            "user_question": "Write a 4-bit counter module in Verilog",
        },
    )
    assert gen_res.status_code == 200
    assert "module counter_4bit" in (gen_res.json().get("generatedCodeBlock") or gen_res.json().get("patchedContent") or "")

    # 4. Learning Hub AI calculator (Fmax + truth table + clog2) & multi-turn history
    tt_res = client.post(
        "/api/lessons/combinational-logic/assist",
        json={"question": "truth table for a & ~b"},
    )
    assert tt_res.status_code == 200
    assert "0 | 1 | 0" in tt_res.json()["answer"] and "1 | 0 | 1" in tt_res.json()["answer"]

    fmax_res = client.post(
        "/api/lessons/sequential-logic/assist",
        json={"question": "calculate fmax tcq=1 tcomb=4 tsetup=1"},
    )
    assert fmax_res.status_code == 200
    assert "166.67 MHz" in fmax_res.json()["answer"]

    follow_res = client.post(
        "/api/lessons/sequential-logic/assist",
        json={
            "question": "show code example",
            "history": [
                {"role": "user", "content": "Explain non-blocking <= vs blocking ="},
                {"role": "assistant", "content": "**Blocking (=) vs Non-Blocking (<=)**\nUse <= in sequential blocks."},
            ],
        },
    )
    assert follow_res.status_code == 200
    assert "<=" in (follow_res.json()["codeSnippet"] + follow_res.json()["answer"])

    # 5. Learning Hub enforces ONLY Offline AI, Gemini, DeepSeek, ChatGPT (OpenAI), & fixes Gemini URL bug
    import app.services.debug_assistant as da_mod

    seen_calls = []

    class _FakeResp:
        def __init__(self, payload):
            self._payload = json.dumps(payload).encode("utf-8")

        def read(self):
            return self._payload

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=25):
        seen_calls.append({"url": req.full_url, "headers": dict(req.header_items())})
        if "generativelanguage.googleapis.com" in req.full_url:
            return _FakeResp({"candidates": [{"content": {"parts": [{"text": json.dumps({"answer": "Gemini OK", "codeSnippet": "", "followUpQuestions": []})}]}}]})
        return _FakeResp({"choices": [{"message": {"content": json.dumps({"answer": "LLM OK", "codeSnippet": "", "followUpQuestions": []})}}]})

    import urllib.request
    monkeypatch_mod = __import__("pytest").MonkeyPatch()
    monkeypatch_mod.setattr(urllib.request, "urlopen", _fake_urlopen)
    try:
        # Gemini with directory base URL must still resolve full :generateContent URL
        gem = da_mod._call_json_llm("gemini", "gemini-2.0-flash", "https://generativelanguage.googleapis.com/v1beta", "k-gem", "sys", "usr")
        assert gem["answer"] == "Gemini OK"
        assert ":generateContent" in seen_calls[-1]["url"]

        # DeepSeek and ChatGPT (openai alias) in Learning Hub
        ds = client.post("/api/lessons/intro-digital-design/assist", json={"question": "hi", "provider": "deepseek", "api_key": "k-ds"})
        assert ds.status_code == 200 and ds.json()["providerUsed"].startswith("deepseek:")
        cg = client.post("/api/lessons/intro-digital-design/assist", json={"question": "hi", "provider": "openai", "api_key": "k-oa"})
        assert cg.status_code == 200 and cg.json()["providerUsed"].startswith("openai:")

        # Disallowed Learning Hub providers like 'ollama'/'groq' stay strictly on built-in offline engine
        ol = client.post("/api/lessons/intro-digital-design/assist", json={"question": "what is wire vs reg?", "provider": "ollama"})
        assert ol.status_code == 200 and ol.json()["providerUsed"] == "builtin-rtl-tutor"

        # Greeting 'hi' uses conversational greeting (no Wikipedia noise), and typos resolve cleanly
        hi_res = client.post("/api/lessons/intro-digital-design/assist", json={"question": "hi"})
        assert hi_res.status_code == 200
        assert hi_res.json()["providerUsed"] == "builtin-rtl-tutor"
        assert "VIDORA AI" in hi_res.json()["answer"]

        typo_res = client.post(
            "/api/lessons/sequential-logic/assist",
            json={"question": "bloking vs nonbloking in vertilog"},
        )
        assert typo_res.status_code == 200
        assert "Non-Blocking" in typo_res.json()["answer"]

        # DeepSeek reasoner omits response_format and reads reasoning_content fallback cleanly
        captured_bodies = []

        def _fake_urlopen_reasoner(req, timeout=25):
            captured_bodies.append(json.loads(req.data.decode("utf-8")))
            return _FakeResp(
                {
                    "choices": [
                        {
                            "message": {
                                "content": "",
                                "reasoning_content": json.dumps(
                                    {"answer": "Reasoned R1 OK", "codeSnippet": "", "followUpQuestions": []}
                                ),
                            }
                        }
                    ]
                }
            )

        monkeypatch_mod.setattr(urllib.request, "urlopen", _fake_urlopen_reasoner)
        r1 = da_mod._call_json_llm("deepseek", "deepseek-reasoner", "", "k-ds", "sys", "usr")
        assert r1["answer"] == "Reasoned R1 OK"
        assert "response_format" not in captured_bodies[-1]
    finally:
        monkeypatch_mod.undo()

    # 6. Train AI custom knowledge CRUD + persistence into Offline AI answers
    tr_add = client.post(
        "/api/ai/training",
        json={
            "topic": "reset convention rule",
            "answer": "Always clear synchronous registers using active-low !rst_n.",
            "codeSnippet": "always @(posedge clk) if (!rst_n) q <= 1'b0;",
        },
    )
    assert tr_add.status_code == 200
    tr_id = tr_add.json()["item"]["id"]

    tr_list = client.get("/api/ai/training")
    assert tr_list.status_code == 200
    assert any(x["id"] == tr_id for x in tr_list.json()["items"])

    trained_ask = client.post(
        "/api/lessons/sequential-logic/assist",
        json={"question": "what is our reset convention rule?"},
    )
    assert trained_ask.status_code == 200
    assert trained_ask.json()["providerUsed"] == "builtin-trained-ai"
    assert "!rst_n" in trained_ask.json()["answer"]

    tr_del = client.delete(f"/api/ai/training/{tr_id}")
    assert tr_del.status_code == 200
    assert all(x["id"] != tr_id for x in tr_del.json()["items"])


def test_ai_sign_operator_syntax_and_multipass_fixes(client):
    # 1. Operator/sign typos (=<, =>, =!, if (x = y)) + missing signed + stray comma + missing ';' + cascading wire->reg
    broken_rtl = (
        "module sign_check(\n"
        "  input [7:0] temp,\n"
        "  input [7:0] thresh,\n"
        "  input en,\n"
        "  output wire active,\n"
        ");\n"
        "  always @(*) begin\n"
        "    if (en = 1'b1) begin\n"
        "      if (temp =< -5 || temp => thresh && temp =! 8'd0)\n"
        "        active = 1'b1;\n"
        "      else\n"
        "        active = 1'b0\n"
        "    end else begin\n"
        "      active = 1'b0;\n"
        "    end\n"
        "  end\n"
        "endmodule\n"
    )
    res = client.post(
        "/api/debug/assist",
        json={"target_file_path": "sign_check.v", "target_file_content": broken_rtl, "assist_mode": "debug"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["hasPatch"] is True
    patched = body["patchedContent"]
    assert "input signed [7:0] temp" in patched
    assert "output reg active" in patched
    assert "if (en == 1'b1)" in patched
    assert "temp <= -5" in patched
    assert "temp >= thresh" in patched
    assert "temp != 8'd0" in patched
    assert "active = 1'b0;" in patched
    assert "output reg active,\n);" not in patched

    # Patched file must now compile cleanly via /api/simulations/compile
    comp = client.post(
        "/api/simulations/compile",
        json={"top_module": "sign_check", "standard": "2005", "files": [{"path": "sign_check.v", "content": patched}]},
    )
    assert comp.status_code == 200
    assert comp.json()["result"]["success"] is True

    # 2. Missing 'assign' keyword on continuous module-level expression & missing ';' + missing 'end' before 'endmodule'
    broken_assign = (
        "module comb_gate(input wire a, input wire b, output wire y, output reg z);\n"
        "  y = a & b;\n"
        "  always @(*) begin\n"
        "    z = a ^ b;\n"
        "endmodule\n"
    )
    res2 = client.post(
        "/api/debug/assist",
        json={"target_file_path": "comb_gate.v", "target_file_content": broken_assign, "assist_mode": "debug"},
    )
    assert res2.status_code == 200
    b2 = res2.json()
    assert b2["hasPatch"] is True
    p2 = b2["patchedContent"]
    assert "assign y = a & b;" in p2
    assert p2.count("end\n") >= 1
    comp2 = client.post(
        "/api/simulations/compile",
        json={"top_module": "comb_gate", "standard": "2005", "files": [{"path": "comb_gate.v", "content": p2}]},
    )
    assert comp2.status_code == 200
    assert comp2.json()["result"]["success"] is True

    # 3. Parameterized ANSI port list separators (semicolons / missing commas) + declaration missing ';' above blank line
    bad_mult = (
        "module multiplier #(parameter WIDTH = 4)(\n"
        "    input  [WIDTH-1:0]   a,\n"
        "    input  [WIDTH-1:0]   b;\n"
        "    output [2*WIDTH-1:0] product;\n"
        ");\n"
        "    assign product = a * b;\n"
        "endmodule\n"
    )
    bad_mult_tb = (
        "`timescale 1ns/1ps\n"
        "module multiplier_tb;\n"
        "    parameter WIDTH = 4;\n"
        "    reg [WIDTH-1:0] a, b;\n"
        "    wire [2*WIDTH-1:0] product;\n"
        "    integer i, j, errors\n"
        "\n"
        "    multiplier #(WIDTH) dut (.a(a), .b(b), .product(product));\n"
        "    initial begin\n"
        "        a = 3; b = 5; #5;\n"
        "        $finish;\n"
        "    end\n"
        "endmodule\n"
    )
    fix_mult = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "design.v",
            "target_file_content": bad_mult,
            "context_files": [{"path": "tb_top.v", "content": bad_mult_tb}],
            "assist_mode": "debug",
        },
    )
    assert fix_mult.status_code == 200 and fix_mult.json()["hasPatch"] is True
    fixed_design = fix_mult.json()["patchedContent"]
    assert "input  [WIDTH-1:0]   b," in fixed_design
    assert "output [2*WIDTH-1:0] product\n);" in fixed_design

    fix_tb = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_top.v",
            "target_file_content": bad_mult_tb,
            "context_files": [{"path": "design.v", "content": fixed_design}],
            "assist_mode": "debug",
        },
    )
    assert fix_tb.status_code == 200 and fix_tb.json()["hasPatch"] is True
    fixed_tb = fix_tb.json()["patchedContent"]
    assert "integer i, j, errors;" in fixed_tb

    sim_fixed = client.post(
        "/api/simulations/run",
        json={
            "top_module": "multiplier_tb",
            "standard": "2005",
            "files": [
                {"path": "design.v", "content": fixed_design},
                {"path": "tb_top.v", "content": fixed_tb},
            ],
        },
    )
    assert sim_fixed.status_code == 200 and sim_fixed.json()["result"]["success"] is True

    # 4. Control header missing 'begin' (e.g. for loop without begin before indented block + matching end) & cross-file explanation
    full_adder_dut = (
        "`timescale 1ns/1ps\n"
        "module full_adder(input wire a, input wire b, input wire cin, output wire sum, output wire cout);\n"
        "  assign sum = a ^ b ^ cin;\n"
        "  assign cout = (a & b) | (cin & (a ^ b));\n"
        "endmodule\n"
    )
    broken_for_tb = (
        "`timescale 1ns/1ps\n"
        "module tb_full_adder;\n"
        "  reg a, b, cin;\n"
        "  wire sum, cout;\n"
        "  integer i;\n"
        "  integer errors = 0;\n"
        "  full_adder dut(.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));\n"
        "  initial begin\n"
        "    for (i = 0; i < 8; i = i + 1)\n"
        "      {a, b, cin} = i[2:0];\n"
        "      #10;\n"
        "      if ({cout, sum} !== (a + b + cin)) begin\n"
        "        errors = errors + 1;\n"
        "      end\n"
        "    end\n"
        "    $display(\"Total errors: %0d\", errors);\n"
        "    $finish;\n"
        "  end\n"
        "endmodule\n"
    )
    # Inspecting DUT when error is in TB points cleanly to TB
    dut_chk = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "full_adder.v",
            "target_file_content": full_adder_dut,
            "context_files": [{"path": "tb_full_adder.v", "content": broken_for_tb}],
            "assist_mode": "debug",
        },
    )
    assert dut_chk.status_code == 200
    assert "tb_full_adder.v" in dut_chk.json()["explanation"]

    # Auto-Fixing tb_full_adder.v inserts missing 'begin' on for loop so full simulation passes
    tb_fix = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_full_adder.v",
            "target_file_content": broken_for_tb,
            "context_files": [{"path": "full_adder.v", "content": full_adder_dut}],
            "assist_mode": "debug",
        },
    )
    assert tb_fix.status_code == 200 and tb_fix.json()["hasPatch"] is True
    fixed_fa_tb = tb_fix.json()["patchedContent"]
    assert "for (i = 0; i < 8; i = i + 1) begin" in fixed_fa_tb
    fa_sim = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_full_adder",
            "standard": "2005",
            "files": [
                {"path": "full_adder.v", "content": full_adder_dut},
                {"path": "tb_full_adder.v", "content": fixed_fa_tb},
            ],
        },
    )
    assert fa_sim.status_code == 200 and fa_sim.json()["result"]["success"] is True
    assert "Total errors: 0" in fa_sim.json()["result"]["simStdout"]

    # 5. Broader type & structural errors: procedural assign + elseif + case missing endcase + TB comma wire/reg + trailing inst comma
    bad_combo_rtl = (
        "module fsm_bad(input wire [1:0] sel, input wire a, output wire y);\n"
        "  always @(*) begin\n"
        "    if ((sel == 2'b00) && (a == 1'b1))\n"
        "      assign y = 1'b1;\n"
        "      #0;\n"
        "    end\n"
        "    elseif (sel == 2'b01) begin\n"
        "      case (sel)\n"
        "        2'b01: y = a;\n"
        "        default: y = 1'b0;\n"
        "    end\n"
        "  end\n"
        "endmodule\n"
    )
    bad_combo_tb = (
        "`timescale 1ns/1ps\n"
        "module tb_fsm_bad;\n"
        "  wire [1:0] sel;\n"
        "  wire a;\n"
        "  reg y;\n"
        "  fsm_bad dut(.sel(sel), .a(a), .y(y), );\n"
        "  initial begin\n"
        "    sel = 2'b01; a = 1'b1;\n"
        "    #5 $finish;\n"
        "  end\n"
        "endmodule\n"
    )
    r_fsm = client.post(
        "/api/debug/assist",
        json={"target_file_path": "fsm_bad.v", "target_file_content": bad_combo_rtl, "assist_mode": "debug"},
    )
    assert r_fsm.status_code == 200 and r_fsm.json()["hasPatch"] is True
    fixed_fsm = r_fsm.json()["patchedContent"]
    assert "else if (sel == 2'b01)" in fixed_fsm
    assert "assign y =" not in fixed_fsm
    assert "endcase" in fixed_fsm
    assert "output reg y" in fixed_fsm

    r_tb2 = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_fsm_bad.v",
            "target_file_content": bad_combo_tb,
            "context_files": [{"path": "fsm_bad.v", "content": fixed_fsm}],
            "assist_mode": "debug",
        },
    )
    assert r_tb2.status_code == 200 and r_tb2.json()["hasPatch"] is True
    fixed_tb2 = r_tb2.json()["patchedContent"]
    assert "reg [1:0] sel;" in fixed_tb2
    assert "reg a;" in fixed_tb2
    assert "wire y;" in fixed_tb2
    assert ".y(y), );" not in fixed_tb2

    sim_combo = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_fsm_bad",
            "standard": "2005",
            "files": [
                {"path": "fsm_bad.v", "content": fixed_fsm},
                {"path": "tb_fsm_bad.v", "content": fixed_tb2},
            ],
        },
    )
    assert sim_combo.status_code == 200 and sim_combo.json()["result"]["success"] is True


def test_ask_ai_repairs_testbench_comma_decls_signs_loops_and_typos(client):
    from app.sandbox.runner import detect_simulator_capabilities

    if not detect_simulator_capabilities()["available"]:
        pytest.skip("Icarus Verilog simulator is not installed on host/WSL")

    dut_fa = (
        "`timescale 1ns/1ps\n"
        "module full_adder(input wire a, b, cin, output wire sum, cout);\n"
        "  assign {cout, sum} = a + b + cin;\n"
        "endmodule\n"
    )
    # 1. Testbench with: wrong module name typo, port name typo, comma reg declaration shared with outputs,
    # uninitialized always #5 clk oscillator, smart quotes, missing $dumpfile/$finish
    bad_tb = (
        "module tb_full_adder;\n"
        "  reg clk;\n"
        "  reg a, b, cin, sum, cout;\n"
        "  full_ader dut (.a(a), .b(b), .cin(cin), .summ(sum), .cout(cout));\n"
        "  always #5 clk = ~clk;\n"
        "  initial begin\n"
        "    a = 1'b1; b = 1'b1; cin = 1'b0;\n"
        "    #10;\n"
        "    $display(\u201csum=%b cout=%b\u201d, sum, cout);\n"
        "  end\n"
        "endmodule\n"
    )
    r_tb = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_full_adder.v",
            "target_file_content": bad_tb,
            "context_files": [{"path": "full_adder.v", "content": dut_fa}],
            "user_question": "correct testbench errors",
            "assist_mode": "debug",
        },
    )
    assert r_tb.status_code == 200 and r_tb.json()["hasPatch"] is True
    fixed_tb = r_tb.json()["patchedContent"]
    assert "full_adder dut" in fixed_tb
    assert ".sum(sum)" in fixed_tb
    assert "wire sum;" in fixed_tb
    assert "wire cout;" in fixed_tb
    assert "clk = 1'b0;" in fixed_tb
    assert '$dumpfile("dump.vcd");' in fixed_tb
    assert "$finish;" in fixed_tb
    sim_tb = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_full_adder",
            "standard": "2005",
            "files": [
                {"path": "full_adder.v", "content": dut_fa},
                {"path": "tb_full_adder.v", "content": fixed_tb},
            ],
        },
    )
    assert sim_tb.status_code == 200 and sim_tb.json()["result"]["success"] is True

    # 2. Signed comparison, unicode minus, spaced sign operator (= <), unsigned countdown loop, missing begin/else, SV for(int)
    bad_rtl = (
        "moduel signed_alu(input wire clk, rst_n, input wire [7:0] val, output wire [7:0] res, output wire neg_flag);\n"
        "  reg [3:0] k;\n"
        "  rge [7:0] res_q;\n"
        "  rge neg_q;\n"
        "  assign res = res_q;\n"
        "  assign neg_flag = neg_q;\n"
        "  always @(posedge clk negedge rst_n) begni\n"
        "    if (!rst_n)\n"
        "      res_q = 8'd0;\n"
        "      neg_q = 1'b0;\n"
        "    else begin\n"
        "      res_q = < val;\n"
        "      if (val < \u22125)\n"
        "        neg_q <= 1'b1;\n"
        "      else\n"
        "        neg_q <= 1'b0;\n"
        "    end\n"
        "  end\n"
        "  initial begin\n"
        "    for (k = 3; k >= 0; k = k - 1) res_q = res_q;\n"
        "    for (int i = 0; i < 4; i = i + 1) neg_q = neg_q;\n"
        "  end\n"
        "endmoduel\n"
    )
    r_rtl = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "signed_alu.v",
            "target_file_content": bad_rtl,
            "user_question": "fix sign error and syntax",
            "assist_mode": "debug",
        },
    )
    assert r_rtl.status_code == 200 and r_rtl.json()["hasPatch"] is True
    fixed_rtl = r_rtl.json()["patchedContent"]
    assert "module signed_alu" in fixed_rtl
    assert "endmodule" in fixed_rtl
    assert "signed [7:0] val" in fixed_rtl
    assert "integer k;" in fixed_rtl
    assert "integer i;" in fixed_rtl
    assert "posedge clk or negedge rst_n" in fixed_rtl
    assert "res_q <= val;" in fixed_rtl
    assert "< -5" in fixed_rtl
    cmp_rtl = client.post(
        "/api/simulations/compile",
        json={
            "top_module": "signed_alu",
            "standard": "2005",
            "files": [{"path": "signed_alu.v", "content": fixed_rtl}],
        },
    )
    assert cmp_rtl.status_code == 200 and cmp_rtl.json()["result"]["success"] is True, cmp_rtl.json()

    # 3. Exact user screenshot repro: tb_fsm_101 missing ';' on `always #5 clk = ~clk` (causing 16 cascading errors)
    # Must fix cleanly on `fix error` without returning Wikipedia "Fixer (person)"
    fsm_101_dut = (
        "`timescale 1ns/1ps\n"
        "module fsm_101(input wire clk, input wire rst_n, input wire din, output reg detected);\n"
        "  localparam [1:0] S_IDLE=2'd0, S_1=2'd1, S_10=2'd2, S_101=2'd3;\n"
        "  reg [1:0] state, next_state;\n"
        "  always @(posedge clk) if (!rst_n) state <= S_IDLE; else state <= next_state;\n"
        "  always @(*) begin\n"
        "    next_state = state;\n"
        "    case (state)\n"
        "      S_IDLE: next_state = din ? S_1 : S_IDLE;\n"
        "      S_1:    next_state = din ? S_1 : S_10;\n"
        "      S_10:   next_state = din ? S_101 : S_IDLE;\n"
        "      S_101:  next_state = din ? S_1 : S_10;\n"
        "      default: next_state = S_IDLE;\n"
        "    endcase\n"
        "    detected = (state == S_101);\n"
        "  end\n"
        "endmodule\n"
    )
    broken_fsm_tb = (
        "`timescale 1ns/1ps\n"
        "module tb_fsm_101;\n"
        "    reg clk = 0;\n"
        "    reg rst_n, din;\n"
        "    wire detected;\n"
        "    reg [6:0] stream = 7'b1011010;\n"
        "    integer i;\n"
        "    fsm_101 dut (.clk(clk), .rst_n(rst_n), .din(din), .detected(detected));\n"
        "    always #5 clk = ~clk\n"
        "\n"
        "    initial begin\n"
        '        $dumpfile("dump.vcd");\n'
        "        $dumpvars(0, tb_fsm_101);\n"
        "        rst_n = 0; din = 0;\n"
        "        @(posedge clk); #1;\n"
        "        rst_n = 1;\n"
        "        for (i = 6, i >= 0, i = i - 1) begin\n"
        "            din = stream[i]\n"
        "            @(posedge clk); #1;\n"
        '            $display("bit=%b -> detected=%b", din, detected);\n'
        "        end;\n"
        "        $finish;\n"
        "    end\n"
        "endmodule\n"
    )
    r_fsm_tb = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_fsm_101.v",
            "target_file_content": broken_fsm_tb,
            "context_files": [{"path": "fsm_101.v", "content": fsm_101_dut}],
            "user_question": "fix error",
            "assist_mode": "debug",
        },
    )
    assert r_fsm_tb.status_code == 200
    body_fsm_tb = r_fsm_tb.json()
    assert body_fsm_tb["hasPatch"] is True
    assert "wikipedia" not in body_fsm_tb["providerUsed"].lower()
    assert "always #5 clk = ~clk;" in body_fsm_tb["patchedContent"]
    assert "for (i = 6; i >= 0; i = i - 1) begin" in body_fsm_tb["patchedContent"]
    assert "din = stream[i];" in body_fsm_tb["patchedContent"]
    assert "end;" not in body_fsm_tb["patchedContent"]

    sim_fsm = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_fsm_101",
            "standard": "2005",
            "files": [
                {"path": "fsm_101.v", "content": fsm_101_dut},
                {"path": "tb_fsm_101.v", "content": body_fsm_tb["patchedContent"]},
            ],
        },
    )
    assert sim_fsm.status_code == 200 and sim_fsm.json()["result"]["success"] is True, sim_fsm.json()


def test_ocr_broken_rtl_and_testbench_full_repair_and_simulation(client):
    ocr_dut = (
        "module shift add multiplier\n"
        "input [3:0] a,\n"
        "input [3:0] b,\n"
        "output [7:0] product\n"
        "reg [7:0] prod reg;\n"
        "integer;\n"
        "always @* begin\n"
        "  prod reg = 8 bo;\n"
        "  for (i = 0; i < 4; i = i + 1) begin\n"
        "    if (b[i] == 1'bl) begin\n"
        "      prod reg = prod_reg + (a << i);\n"
        "    end\n"
        "  end\n"
        "end\n"
        "assign product = prod reg;\n"
        "endmodule\n"
    )
    ocr_tb = (
        "`timescale 1ns/1ps;\n"
        "module tb_shift_add multiplier;\n"
        "reg [3:0] a tb;\n"
        "reg [3:0] b tb;\n"
        "wire [7:0] product tb;\n"
        "shift add multiplier dut (\n"
        ".a(a tb),\n"
        "b(b tb),\n"
        ".product(product_tb)\n"
        '%0d", $time, a tb, b tb, product tb);\n'
        "initial beqin\n"
        '  $display("Header"); $display("--\n'
        "  a_tb = 4'b0010; b_tb = 4'b0011; #10;\n"
        '  $display("%0dns:\\E %b\\t %b\\t | %b\\t;\n'
        "  a tb = 4'b1111; b tb = 4'b1111; #10;\n"
        '  Sdisplay("%0dns:\\t %b\\t %b\\t | %b\\t // End sim\n'
        "  #10;\n"
        "  $stop:\n"
        "end\n"
        "endmodule\n"
    )

    dut_res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "mult.v",
            "target_file_content": ocr_dut,
            "context_files": [{"path": "tb_mult.v", "content": ocr_tb}],
            "user_question": "fix",
            "assist_mode": "debug",
        },
    )
    assert dut_res.status_code == 200
    dut_body = dut_res.json()
    assert dut_body["hasPatch"] is True
    fixed_dut = dut_body["patchedContent"]
    assert "module shift_add_multiplier (" in fixed_dut
    assert "reg [7:0] prod_reg;" in fixed_dut
    assert "integer i;" in fixed_dut
    assert "8'b0" in fixed_dut
    assert "1'b1" in fixed_dut
    assert "reg list;" not in fixed_dut

    tb_res = client.post(
        "/api/debug/assist",
        json={
            "target_file_path": "tb_mult.v",
            "target_file_content": ocr_tb,
            "context_files": [{"path": "mult.v", "content": fixed_dut}],
            "user_question": "fix",
            "assist_mode": "debug",
        },
    )
    assert tb_res.status_code == 200
    tb_body = tb_res.json()
    assert tb_body["hasPatch"] is True
    fixed_tb = tb_body["patchedContent"]
    assert "module tb_shift_add_multiplier;" in fixed_tb
    assert ".b(b_tb)," in fixed_tb
    assert ");" in fixed_tb
    assert "$stop;" in fixed_tb
    assert "reg list;" not in fixed_tb

    sim_res = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_shift_add_multiplier",
            "standard": "2005",
            "files": [
                {"path": "mult.v", "content": fixed_dut},
                {"path": "tb_mult.v", "content": fixed_tb},
            ],
        },
    )
    assert sim_res.status_code == 200
    sim_body = sim_res.json()
    assert sim_body["result"]["success"] is True, sim_body
    assert "11100001" in sim_body["result"]["simStdout"]
    assert sim_body["waveform"] is not None



