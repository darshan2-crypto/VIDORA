"""API tests for Auth, Ownership Isolation, Projects, Files, Circuits, and Lessons."""

import io
import zipfile


def test_health_and_curriculum_seeded(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    # Verify all 12 required SQLAlchemy/Alembic tables exist
    from app.database.session import Base
    expected_tables = {
        "users",
        "profiles",
        "user_settings",
        "projects",
        "project_files",
        "simulations",
        "simulation_results",
        "lessons",
        "challenges",
        "challenge_submissions",
        "learning_progress",
        "password_reset_tokens",
    }
    assert expected_tables.issubset(set(Base.metadata.tables.keys()))

    lessons = client.get("/api/lessons").json()["lessons"]
    assert len(lessons) == 16

    challenges = client.get("/api/challenges").json()["challenges"]
    assert len(challenges) == 12
    # Ensure private testbench path/code is never exposed on challenge detail
    ch_detail = client.get(f"/api/challenges/{challenges[0]['slug']}").json()
    assert "private_testbench_path" not in ch_detail
    assert "tb_challenge" not in ch_detail.get("starterCode", "")


def test_auth_lifecycle_and_project_ownership_isolation(client):
    # Register user A
    ra = client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "username": "alice", "password": "password123"},
    )
    assert ra.status_code == 201
    token_a = ra.json()["accessToken"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # Register user B
    rb = client.post(
        "/api/auth/register",
        json={"email": "bob@example.com", "username": "bob", "password": "password123"},
    )
    assert rb.status_code == 201
    headers_b = {"Authorization": f"Bearer {rb.json()['accessToken']}"}

    # Alice creates a project from template
    cp = client.post(
        "/api/projects",
        headers=headers_a,
        json={"name": "Alice Adder", "project_type": "rtl", "template": "half_adder"},
    )
    assert cp.status_code == 201
    proj_id = cp.json()["id"]
    assert len(cp.json()["files"]) == 2

    # Bob must NOT be able to view, update, or delete Alice's project
    assert client.get(f"/api/projects/{proj_id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/projects/{proj_id}", headers=headers_b).status_code == 404

    # Alice duplicates, updates, adds file, exports ZIP, and imports ZIP
    dup = client.post(f"/api/projects/{proj_id}/duplicate", headers=headers_a)
    assert dup.status_code == 201
    assert "(Copy)" in dup.json()["name"]

    nf = client.post(
        f"/api/projects/{proj_id}/files",
        headers=headers_a,
        json={"path": "notes.md", "content": "# Notes", "language": "markdown"},
    )
    assert nf.status_code == 201
    file_id = nf.json()["id"]

    uf = client.put(
        f"/api/projects/{proj_id}/files/{file_id}",
        headers=headers_a,
        json={"content": "# Updated Notes"},
    )
    assert uf.status_code == 200
    assert uf.json()["content"] == "# Updated Notes"

    exp = client.get(f"/api/projects/{proj_id}/export", headers=headers_a)
    assert exp.status_code == 200
    zf = zipfile.ZipFile(io.BytesIO(exp.content))
    assert "half_adder.v" in zf.namelist()

    imp = client.post(
        "/api/projects/import",
        headers=headers_a,
        files={"file": ("alice_export.zip", exp.content, "application/zip")},
    )
    assert imp.status_code == 201
    assert imp.json()["fileCount"] >= 2

    # Password recovery flow
    rec = client.post("/api/auth/recover-request", json={"email": "alice@example.com"})
    assert rec.status_code == 200
    reset_tok = rec.json()["devResetToken"]
    rst = client.post("/api/auth/recover-reset", json={"token": reset_tok, "new_password": "newpassword123"})
    assert rst.status_code == 200
    relogin = client.post("/api/auth/login", json={"identifier": "alice", "password": "newpassword123"})
    assert relogin.status_code == 200


def test_lesson_progress_and_dashboard_stats(client):
    r = client.post(
        "/api/auth/register",
        json={"email": "student@example.com", "username": "student1", "password": "password123"},
    )
    headers = {"Authorization": f"Bearer {r.json()['accessToken']}"}

    dash0 = client.get("/api/users/dashboard", headers=headers).json()
    assert dash0["recentProjects"] == []
    assert dash0["learningProgress"]["completedLessons"] == 0

    lessons = client.get("/api/lessons", headers=headers).json()["lessons"]
    prog = client.post(
        f"/api/lessons/{lessons[0]['id']}/progress",
        headers=headers,
        json={"status": "completed", "quiz_score": 100},
    )
    assert prog.status_code == 200

    dash1 = client.get("/api/users/dashboard", headers=headers).json()
    assert dash1["learningProgress"]["completedLessons"] == 1


def test_visual_circuit_api_validate_simulate_export(client):
    nodes = [
        {"id": "a", "data": {"label": "A", "componentType": "INPUT_SWITCH", "value": "1"}},
        {"id": "b", "data": {"label": "B", "componentType": "INPUT_SWITCH", "value": "0"}},
        {"id": "g", "data": {"label": "XOR1", "componentType": "XOR"}},
        {"id": "l", "data": {"label": "Y", "componentType": "LED"}},
    ]
    edges = [
        {"id": "e1", "source": "a", "sourceHandle": "out", "target": "g", "targetHandle": "a"},
        {"id": "e2", "source": "b", "sourceHandle": "out", "target": "g", "targetHandle": "b"},
        {"id": "e3", "source": "g", "sourceHandle": "out", "target": "l", "targetHandle": "in"},
    ]
    sim = client.post("/api/circuits/simulate", json={"nodes": nodes, "edges": edges, "ticks": 6})
    assert sim.status_code == 200
    body = sim.json()
    assert body["valid"] is True
    assert body["finalStates"]["l.value"] == "1"
    assert len(body["waveform"]["signals"]) >= 3

    exp = client.post("/api/circuits/export-verilog", json={"nodes": nodes, "edges": edges, "module_name": "xor_demo"})
    assert exp.status_code == 200
    assert "module xor_demo" in exp.json()["verilog"]
    assert "^" in exp.json()["verilog"]

    # Cycle detection
    cyc_nodes = [
        {"id": "n1", "data": {"label": "NOT1", "componentType": "NOT"}},
        {"id": "n2", "data": {"label": "NOT2", "componentType": "NOT"}},
    ]
    cyc_edges = [
        {"id": "c1", "source": "n1", "sourceHandle": "out", "target": "n2", "targetHandle": "a"},
        {"id": "c2", "source": "n2", "sourceHandle": "out", "target": "n1", "targetHandle": "a"},
    ]
    val = client.post("/api/circuits/validate", json={"nodes": cyc_nodes, "edges": cyc_edges}).json()
    assert val["valid"] is False
    assert any(e["code"] == "COMBINATIONAL_CYCLE" for e in val["errors"])

    # 4:1 MUX + 4:2 Priority Encoder Verilog export
    adv_nodes = [
        {"id": "s0", "data": {"label": "SEL0", "componentType": "INPUT_SWITCH", "value": "0"}},
        {"id": "s1", "data": {"label": "SEL1", "componentType": "INPUT_SWITCH", "value": "1"}},
        {"id": "c1", "data": {"label": "ONE", "componentType": "CONST_ONE"}},
        {"id": "m4", "data": {"label": "MUX4", "componentType": "MUX"}},
        {"id": "enc", "data": {"label": "ENC1", "componentType": "ENCODER"}},
        {"id": "out1", "data": {"label": "Y", "componentType": "LED"}},
    ]
    adv_edges = [
        {"id": "e1", "source": "s0", "sourceHandle": "out", "target": "m4", "targetHandle": "s0"},
        {"id": "e2", "source": "s1", "sourceHandle": "out", "target": "m4", "targetHandle": "s1"},
        {"id": "e3", "source": "c1", "sourceHandle": "out", "target": "m4", "targetHandle": "i2"},
        {"id": "e4", "source": "m4", "sourceHandle": "out", "target": "out1", "targetHandle": "in"},
    ]
    exp4 = client.post("/api/circuits/export-verilog", json={"nodes": adv_nodes, "edges": adv_edges, "module_name": "mux4_adv"})
    assert exp4.status_code == 200
    vcode = exp4.json()["verilog"]
    assert "module mux4_adv" in vcode
    assert "?" in vcode
    assert "enc1_valid =" in vcode


def test_circuit_chained_dff_export_safety_and_zip_validation(client):
    # Chained DFFs must take 2 posedges (no same-cycle race-through)
    dff_nodes = [
        {"id": "in_sw", "data": {"label": "input", "componentType": "INPUT_SWITCH", "value": "1"}},
        {"id": "clk", "data": {"label": "clk", "componentType": "CLOCK", "period": 2}},
        {"id": "ff1", "data": {"label": "FF1", "componentType": "DFF"}},
        {"id": "ff2", "data": {"label": "FF2", "componentType": "DFF"}},
        {"id": "disp", "data": {"label": "1st_disp", "componentType": "OUTPUT_DISPLAY"}},
    ]
    dff_edges = [
        {"id": "e1", "source": "in_sw", "sourceHandle": "out", "target": "ff1", "targetHandle": "d"},
        {"id": "e2", "source": "clk", "sourceHandle": "out", "target": "ff1", "targetHandle": "clk"},
        {"id": "e3", "source": "ff1", "sourceHandle": "q", "target": "ff2", "targetHandle": "d"},
        {"id": "e4", "source": "clk", "sourceHandle": "out", "target": "ff2", "targetHandle": "clk"},
        {"id": "e5", "source": "ff1", "sourceHandle": "q", "target": "disp", "targetHandle": "in0"},
        {"id": "e6", "source": "ff2", "sourceHandle": "q", "target": "disp", "targetHandle": "in3"},
    ]
    sim = client.post("/api/circuits/simulate", json={"nodes": dff_nodes, "edges": dff_edges, "ticks": 6})
    assert sim.status_code == 200
    assert sim.json()["valid"] is True
    sig_map = {s["name"]: s["transitions"] for s in sim.json()["waveform"]["signals"]}
    assert "FF1" in sig_map and "FF1.qn" in sig_map and "FF2" in sig_map
    # First posedge captures FF1; second posedge captures FF2
    ff1_rise = next(t["time"] for t in sig_map["FF1"] if t["value"] == "1")
    ff2_rise = next(t["time"] for t in sig_map["FF2"] if t["value"] == "1")
    assert ff2_rise > ff1_rise

    # Verilog export sanitizes reserved keyword "in" and numeric-leading "1st_disp"
    exp = client.post("/api/circuits/export-verilog", json={"nodes": dff_nodes, "edges": dff_edges, "module_name": "chain_dff"})
    assert exp.status_code == 200
    verilog = exp.json()["verilog"]
    assert "output wire [3:0] p_1st_disp" in verilog
    assert "input wire p_input" in verilog

    # Invalid output->output direction triggers validation error
    bad_val = client.post(
        "/api/circuits/validate",
        json={
            "nodes": dff_nodes[:2],
            "edges": [{"id": "bad", "source": "in_sw", "sourceHandle": "out", "target": "clk", "targetHandle": "out"}],
        },
    )
    assert bad_val.status_code == 200
    assert any(e["code"] == "INVALID_DIRECTION" for e in bad_val.json()["errors"])

    # ZIP import with duplicate normalized file paths is rejected cleanly
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("rtl/top.v", "module top; endmodule\n")
        zf.writestr("rtl\\top.v", "module top; endmodule\n")
    zip_res = client.post(
        "/api/projects/import",
        files={"file": ("dup.zip", buf.getvalue(), "application/zip")},
    )
    assert zip_res.status_code == 400


def test_production_database_url_and_cors_normalization():
    from app.config import Settings
    from app.database.session import normalize_database_url

    assert normalize_database_url("postgres://u:p%40w@db.host:5432/vidora") == "postgresql+psycopg://u:p%40w@db.host:5432/vidora"
    assert normalize_database_url("postgresql://u:pw@db.host/vidora") == "postgresql+psycopg://u:pw@db.host/vidora"
    assert normalize_database_url("sqlite:///./verilogtutor.db") == "sqlite:///./verilogtutor.db"

    st = Settings(frontend_url="https://vidora.vercel.app/", cors_origins="http://localhost:5174")
    assert "https://vidora.vercel.app" in st.cors_origin_list
    assert "http://localhost:5174" in st.cors_origin_list


def test_tailscale_private_cors_origins_only(client):
    # Allowed private Tailscale CGNAT, MagicDNS, and HTTPS Cloudflare Quick Tunnel origins
    for allowed_origin in [
        "http://100.64.10.25:5174",
        "http://100.127.255.1:5174",
        "https://vidora-host.tail1234.ts.net",
        "http://vidora-host.tail1234.ts.net:5174",
        "https://vidora-demo.trycloudflare.com",
    ]:
        res = client.get("/api/health", headers={"Origin": allowed_origin})
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == allowed_origin

    # Unauthorized external or out-of-range origins must NOT receive ACAO header
    for blocked_origin in [
        "https://public-attacker.example",
        "http://vidora-demo.trycloudflare.com",
        "http://100.63.1.1:5174",
        "http://100.128.1.1:5174",
        "http://192.168.1.50:5174",
    ]:
        res = client.get("/api/health", headers={"Origin": blocked_origin})
        assert res.status_code == 200
        assert "access-control-allow-origin" not in res.headers


def test_no_duplicate_openapi_routes():
    import warnings
    from app.main import app

    app.openapi_schema = None
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        spec = app.openapi()
    dup_warns = [str(w.message) for w in caught if "Duplicate Operation ID" in str(w.message)]
    assert dup_warns == []
    assert "/api/notes/pdf" in spec["paths"]
    assert "/api/notes/export-pdf" in spec["paths"]


def test_remote_access_gate_and_owner_controls(client, tmp_path, monkeypatch):
    from app.services import access_control as ac

    access_file = tmp_path / ".vidora.access.json"
    pub_file = tmp_path / ".vidora.public_url"
    restart_file = tmp_path / ".vidora.tunnel_restart"
    log_file = tmp_path / "cloudflared-tunnel.log"
    pub_file.write_text("https://vidora-team-demo.trycloudflare.com\n", encoding="utf-8")
    monkeypatch.setattr(ac, "_access_file_path", lambda: access_file)
    monkeypatch.setattr(ac, "_public_url_file_path", lambda: pub_file)
    monkeypatch.setattr(ac, "_tunnel_restart_file_path", lambda: restart_file)
    monkeypatch.setattr(ac, "_tunnel_log_file_path", lambda: log_file)

    # 1. Localhost Main Host Owner has full control and sees public URL
    owner_st = client.get("/api/access/status")
    assert owner_st.status_code == 200
    owner_data = owner_st.json()
    assert owner_data["isOwnerHost"] is True
    assert owner_data["allowed"] is True
    assert owner_data["publicUrl"] == "https://vidora-team-demo.trycloudflare.com"

    # 2. Remote laptop arriving via Cloudflare Tunnel starts blocked (APPROVAL_REQUIRED) and cannot modify owner config
    cf_headers = {
        "Cf-Connecting-Ip": "198.51.100.24",
        "X-Forwarded-For": "198.51.100.24",
        "X-Forwarded-Host": "vidora-team-demo.trycloudflare.com",
        "X-Vidora-Device-Id": "remote-laptop-alpha01",
    }
    rem_st = client.get("/api/access/status", headers=cf_headers)
    assert rem_st.status_code == 200
    assert rem_st.json()["isOwnerHost"] is False
    assert rem_st.json()["allowed"] is False
    assert rem_st.json()["accessCode"] == "APPROVAL_REQUIRED"

    assert client.get("/api/projects", headers=cf_headers).status_code == 403
    assert client.put("/api/access/config", headers=cf_headers, json={"remote_access_enabled": False}).status_code == 403

    # Remote laptop sends labeled request; Owner approves it from main laptop
    req_res = client.post("/api/access/request", headers=cf_headers, json={"label": "Teammate Lab Laptop"})
    assert req_res.status_code == 200
    assert req_res.json()["allowed"] is False

    owner_after_req = client.get("/api/access/status").json()
    assert any(d["deviceId"] == "remote-laptop-alpha01" and d["label"] == "Teammate Lab Laptop" for d in owner_after_req["devices"])

    app_res = client.post("/api/access/devices/remote-laptop-alpha01/decision", json={"action": "approve"})
    assert app_res.status_code == 200

    # Remote laptop polls status -> gets signed deviceToken -> accesses projects cleanly
    rem_ok = client.get("/api/access/status", headers=cf_headers)
    assert rem_ok.status_code == 200 and rem_ok.json()["allowed"] is True
    dev_tok = rem_ok.json()["deviceToken"]
    assert dev_tok

    authed_cf = {**cf_headers, "X-Vidora-Device-Token": dev_tok}
    assert client.get("/api/projects", headers=authed_cf).status_code == 200

    # 3. Owner sets passcode -> remote laptop must unlock with valid passcode even if approved previously
    cfg_pw = client.put("/api/access/config", json={"new_passcode": "vlsi2026", "require_passcode": True})
    assert cfg_pw.status_code == 200 and cfg_pw.json()["requirePasscode"] is True
    assert client.get("/api/projects", headers=authed_cf).status_code == 403

    bad_unlock = client.post("/api/access/unlock", headers=cf_headers, json={"passcode": "wrongpw"})
    assert bad_unlock.status_code == 403

    good_unlock = client.post("/api/access/unlock", headers=cf_headers, json={"passcode": "vlsi2026"})
    assert good_unlock.status_code == 200 and good_unlock.json()["allowed"] is True
    authed_cf["X-Vidora-Device-Token"] = good_unlock.json()["deviceToken"]
    assert client.get("/api/projects", headers=authed_cf).status_code == 200

    # 4. Owner Pause All Remote -> immediately blocks remote laptop while localhost owner continues normally
    pause_res = client.put("/api/access/config", json={"remote_access_enabled": False})
    assert pause_res.status_code == 200 and pause_res.json()["remoteAccessEnabled"] is False
    paused_hit = client.get("/api/projects", headers=authed_cf)
    assert paused_hit.status_code == 403 and paused_hit.json()["accessCode"] == "REMOTE_PAUSED"
    assert client.get("/api/projects").status_code == 200

    # 5. Re-enable global remote access, then revoke specific laptop
    client.put("/api/access/config", json={"remote_access_enabled": True})
    client.post("/api/access/devices/remote-laptop-alpha01/decision", json={"action": "revoke"})
    revoked_hit = client.get("/api/projects", headers=authed_cf)
    assert revoked_hit.status_code == 403 and revoked_hit.json()["accessCode"] == "DEVICE_REVOKED"

    # 6. Stale Unauthorized tunnel log hides dead URL; Owner-only tunnel restart clears URL & sets trigger flag
    log_file.write_text("https://vidora-team-demo.trycloudflare.com\nUnauthorized: Tunnel not found\n", encoding="utf-8")
    assert client.get("/api/access/status").json()["publicUrl"] == ""
    assert client.post("/api/access/tunnel/restart", headers=cf_headers).status_code == 403
    rot_res = client.post("/api/access/tunnel/restart")
    assert rot_res.status_code == 200 and rot_res.json()["tunnelRestarting"] is True
    assert restart_file.exists()


def test_public_hosting_mode_and_spa_serving(client, tmp_path, monkeypatch):
    from app.config import get_settings

    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>VIDORA SPA</body></html>", encoding="utf-8")
    (dist_dir / "favicon.svg").write_text("<svg></svg>", encoding="utf-8")
    (dist_dir / "assets" / "app.js").write_text("console.log('vidora');", encoding="utf-8")

    cfg = get_settings().model_copy(
        update={
            "remote_access_gate_enabled": False,
            "serve_frontend_dist": True,
            "frontend_dist_dir": str(dist_dir),
        }
    )
    monkeypatch.setattr("app.services.access_control.get_settings", lambda: cfg)
    monkeypatch.setattr("app.main.get_settings", lambda: cfg)

    hf_headers = {
        "X-Forwarded-For": "203.0.113.55",
        "X-Forwarded-Host": "user-vidora.hf.space",
    }
    st = client.get("/api/access/status", headers=hf_headers)
    assert st.status_code == 200
    st_json = st.json()
    assert st_json["isOwnerHost"] is False
    assert st_json["allowed"] is True
    assert st_json["accessCode"] == "PUBLIC_HOSTING"

    # Public cloud mode does not lock visitors behind laptop-approval middleware,
    # while keeping owner-only endpoints strictly forbidden.
    assert client.get("/api/projects", headers=hf_headers).status_code == 200
    assert client.put("/api/access/config", json={"remote_access_enabled": False}).status_code == 403
    assert client.post("/api/access/tunnel/restart").status_code == 403

    # SPA routes and static assets
    assert client.get("/").status_code == 200
    assert "VIDORA SPA" in client.get("/dashboard").text
    assert "VIDORA SPA" in client.get("/playground/proj-123").text

    asset_res = client.get("/assets/app.js")
    assert asset_res.status_code == 200
    assert "vidora" in asset_res.text
    assert "immutable" in asset_res.headers.get("cache-control", "")

    assert client.get("/favicon.svg").status_code == 200
    assert client.get("/assets/missing.js").status_code == 404
    assert client.get("/api/nonexistent-route").status_code == 404
    assert "/{full_path:path}" not in client.get("/openapi.json").json()["paths"]


def test_blank_project_creation_and_custom_verilog_execution(client):
    # Blank project via explicit template="blank"
    blank_explicit = client.post(
        "/api/projects",
        json={"name": "Blank Explicit", "project_type": "rtl", "template": "blank"},
    )
    assert blank_explicit.status_code == 201
    b1 = blank_explicit.json()
    assert b1["topModule"] == ""
    assert len(b1["files"]) == 1
    assert b1["files"][0]["path"] == "main.v"
    assert b1["files"][0]["content"] == ""

    # Blank project when template is omitted
    blank_omitted = client.post(
        "/api/projects",
        json={"name": "Blank Omitted", "project_type": "rtl"},
    )
    assert blank_omitted.status_code == 201
    b2 = blank_omitted.json()
    assert b2["topModule"] == ""
    assert len(b2["files"]) == 1
    assert b2["files"][0]["content"] == ""

    # Optional templates remain supported
    tpl_proj = client.post(
        "/api/projects",
        json={"name": "Optional Counter", "project_type": "rtl", "template": "counter"},
    )
    assert tpl_proj.status_code == 201
    assert len(tpl_proj.json()["files"]) >= 2

    # Check whether Icarus Verilog is available in current test environment
    health = client.get("/api/health").json()
    if not health.get("simulatorAvailable"):
        return

    # 1. Custom combinational AND gate compile without template (project_id omitted)
    and_compile = client.post(
        "/api/simulations/compile",
        json={
            "top_module": "and_gate",
            "standard": "2005",
            "files": [
                {
                    "path": "main.v",
                    "content": "module and_gate(input a, input b, output y);\n  assign y = a & b;\nendmodule\n",
                }
            ],
        },
    )
    assert and_compile.status_code == 200
    assert and_compile.json()["result"]["success"] is True

    # 2. Invalid Verilog code produces genuine compiler error
    bad_compile = client.post(
        "/api/simulations/compile",
        json={
            "top_module": "bad_mod",
            "standard": "2005",
            "files": [
                {
                    "path": "main.v",
                    "content": "module bad_mod(input a, output y);\n  assign y = a &\nendmodule\n",
                }
            ],
        },
    )
    assert bad_compile.status_code == 200
    assert bad_compile.json()["status"] == "compile_error"
    assert bad_compile.json()["result"]["success"] is False
    assert len(bad_compile.json()["result"]["diagnostics"]) >= 1

    # 3. Multi-module + sequential DFF + testbench + VCD generation without project_id
    multi_run = client.post(
        "/api/simulations/run",
        json={
            "top_module": "tb_custom",
            "standard": "2005",
            "files": [
                {
                    "path": "dut.v",
                    "content": (
                        "module dff_sync(input clk, input rst, input d, output reg q);\n"
                        "  always @(posedge clk) begin\n"
                        "    if (rst) q <= 1'b0;\n"
                        "    else q <= d;\n"
                        "  end\n"
                        "endmodule\n"
                        "module up_down_cnt #(parameter W=4) (input clk, input rst, input up, output reg [W-1:0] cnt);\n"
                        "  always @(posedge clk) begin\n"
                        "    if (rst) cnt <= 0;\n"
                        "    else if (up) cnt <= cnt + 1'b1;\n"
                        "    else cnt <= cnt - 1'b1;\n"
                        "  end\n"
                        "endmodule\n"
                    ),
                },
                {
                    "path": "tb_custom.v",
                    "content": (
                        "`timescale 1ns/1ps\n"
                        "module tb_custom;\n"
                        "  reg clk = 0, rst = 1, d = 0, up = 1;\n"
                        "  wire q;\n"
                        "  wire [3:0] cnt;\n"
                        "  dff_sync u_dff(.clk(clk), .rst(rst), .d(d), .q(q));\n"
                        "  up_down_cnt #(.W(4)) u_cnt(.clk(clk), .rst(rst), .up(up), .cnt(cnt));\n"
                        "  always #5 clk = ~clk;\n"
                        "  initial begin\n"
                        "    $dumpfile(\"dump.vcd\");\n"
                        "    $dumpvars(0, tb_custom);\n"
                        "    #12 rst = 0; d = 1;\n"
                        "    #20 up = 0;\n"
                        "    #10 $display(\"Q=%b CNT=%d\", q, cnt);\n"
                        "    #5 $finish;\n"
                        "  end\n"
                        "endmodule\n"
                    ),
                },
            ],
        },
    )
    assert multi_run.status_code == 200
    mr_json = multi_run.json()
    assert mr_json["status"] == "completed"
    assert mr_json["result"]["success"] is True
    assert "Q=1" in mr_json["result"]["simStdout"]
    assert mr_json["result"]["hasWaveform"] is True


def test_basic_combinational_and_sequential_verilog_suite(client):
    health = client.get("/api/health").json()
    if not health.get("simulatorAvailable"):
        return

    comb_code = """
`timescale 1ns/1ps
module gates7(input a, b, output y_and, y_or, y_not, y_nand, y_nor, y_xor, y_xnor);
  assign y_and  = a & b;
  assign y_or   = a | b;
  assign y_not  = ~a;
  assign y_nand = ~(a & b);
  assign y_nor  = ~(a | b);
  assign y_xor  = a ^ b;
  assign y_xnor = ~(a ^ b);
endmodule

module half_sub(input a, b, output diff, borrow);
  assign diff = a ^ b;
  assign borrow = (~a) & b;
endmodule

module full_sub(input a, b, bin, output diff, bout);
  assign diff = a ^ b ^ bin;
  assign bout = ((~a) & b) | (bin & ~(a ^ b));
endmodule

module demux1to4(input d, input [1:0] sel, output reg [3:0] y);
  always @(*) begin
    y = 4'b0000;
    case (sel)
      2'b00: y[0] = d;
      2'b01: y[1] = d;
      2'b10: y[2] = d;
      2'b11: y[3] = d;
    endcase
  end
endmodule

module enc4to2(input [3:0] in, output reg [1:0] out);
  always @(*) begin
    if (in[3]) out = 2'b11;
    else if (in[2]) out = 2'b10;
    else if (in[1]) out = 2'b01;
    else out = 2'b00;
  end
endmodule

module cmp4(input [3:0] a, b, output eq, gt, lt);
  assign eq = (a == b);
  assign gt = (a > b);
  assign lt = (a < b);
endmodule

module alu4 #(parameter W = 4) (input [W-1:0] a, b, input [1:0] op, output reg [W-1:0] y);
  localparam [1:0] OP_ADD = 2'b00, OP_SUB = 2'b01, OP_AND = 2'b10, OP_OR = 2'b11;
  always @(*) begin
    case (op)
      OP_ADD: y = a + b;
      OP_SUB: y = a - b;
      OP_AND: y = a & b;
      OP_OR:  y = a | b;
    endcase
  end
endmodule

module tb_comb;
  reg a, b, bin, d;
  reg [1:0] sel, op;
  reg [3:0] enc_in, x, z;
  wire y_and, y_or, y_not, y_nand, y_nor, y_xor, y_xnor, hd, hb, fd, fb, eq, gt, lt;
  wire [3:0] dm_y, alu_y;
  wire [1:0] enc_out;

  gates7 u_g(a, b, y_and, y_or, y_not, y_nand, y_nor, y_xor, y_xnor);
  half_sub u_hs(a, b, hd, hb);
  full_sub u_fs(a, b, bin, fd, fb);
  demux1to4 u_dm(d, sel, dm_y);
  enc4to2 u_en(enc_in, enc_out);
  cmp4 u_cm(x, z, eq, gt, lt);
  alu4 u_alu(x, z, op, alu_y);

  initial begin
    $dumpfile("dump.vcd");
    $dumpvars(0, tb_comb);
    a = 1; b = 0; bin = 1; d = 1; sel = 2'b10; enc_in = 4'b0100; x = 4'd6; z = 4'd3; op = 2'b00;
    #5;
    if (y_and !== 0 || y_or !== 1 || y_not !== 0 || y_nand !== 1 || y_nor !== 0 || y_xor !== 1 || y_xnor !== 0) $fatal(1);
    if (hd !== 1 || hb !== 0 || fd !== 0 || fb !== 0) $fatal(1);
    if (dm_y !== 4'b0100 || enc_out !== 2'b10 || !gt || eq || lt || alu_y !== 4'd9) $fatal(1);
    op = 2'b01; #5;
    if (alu_y !== 4'd3) $fatal(1);
    $display("COMB_ALL_PASS");
    $finish;
  end
endmodule
"""

    seq_code = """
`timescale 1ns/1ps
module ff_pack(input clk, rst_async, s, r, j, k, t, output reg q_sr, q_jk, q_t);
  always @(posedge clk or posedge rst_async) begin
    if (rst_async) begin
      q_sr <= 0; q_jk <= 0; q_t <= 0;
    end else begin
      if (s && !r) q_sr <= 1'b1;
      else if (!s && r) q_sr <= 1'b0;

      case ({j, k})
        2'b10: q_jk <= 1'b1;
        2'b01: q_jk <= 1'b0;
        2'b11: q_jk <= ~q_jk;
        default: q_jk <= q_jk;
      endcase

      if (t) q_t <= ~q_t;
    end
  end
endmodule

module ring_and_johnson(input clk, rst, output reg [3:0] ring, output reg [3:0] johnson);
  always @(posedge clk) begin
    if (rst) begin
      ring <= 4'b0001;
      johnson <= 4'b0000;
    end else begin
      ring <= {ring[2:0], ring[3]};
      johnson <= {johnson[2:0], ~johnson[3]};
    end
  end
endmodule

module tb_seq;
  reg clk = 0, rst_async = 1, s = 1, r = 0, j = 1, k = 1, t = 1, rst = 1;
  wire q_sr, q_jk, q_t;
  wire [3:0] ring, johnson;
  ff_pack u_ff(clk, rst_async, s, r, j, k, t, q_sr, q_jk, q_t);
  ring_and_johnson u_rj(clk, rst, ring, johnson);

  always #5 clk = ~clk;
  initial begin
    $dumpfile("dump.vcd");
    $dumpvars(0, tb_seq);
    #3 rst_async = 0;
    #9 rst = 0;
    #20;
    if (q_sr !== 1'b1 || ring === 4'b0000 || johnson === 4'b0000) $fatal(1);
    $display("SEQ_ALL_PASS ring=%b johnson=%b", ring, johnson);
    $finish;
  end
endmodule
"""

    for name, code, expected in [
        ("tb_comb", comb_code, "COMB_ALL_PASS"),
        ("tb_seq", seq_code, "SEQ_ALL_PASS"),
    ]:
        res = client.post(
            "/api/simulations/run",
            json={
                "top_module": name,
                "standard": "2005",
                "files": [{"path": f"{name}.v", "content": code}],
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "completed"
        assert body["result"]["success"] is True
        assert expected in body["result"]["simStdout"]
        assert body["result"]["hasWaveform"] is True


def test_blank_template_listing_and_full_zip_export_extraction(client, tmp_path):
    import json as _json

    # 1. Verify /api/templates exposes "Blank Project" first and keeps all 8 starter templates intact
    tpl_res = client.get("/api/templates")
    assert tpl_res.status_code == 200
    tpls = tpl_res.json()["templates"]
    assert tpls[0]["id"] == "blank"
    assert tpls[0]["name"] == "Blank Project"
    tpl_ids = {t["id"] for t in tpls}
    for req_id in (
        "blank",
        "basic_module",
        "testbench",
        "half_adder",
        "full_adder",
        "multiplexer",
        "counter",
        "shift_register",
        "fsm",
    ):
        assert req_id in tpl_ids

    # 2. Create project with nested folders, asset, doc, config metadata
    cp = client.post(
        "/api/projects",
        json={
            "name": "Vidora Folder Export",
            "description": "Full archive preservation test",
            "project_type": "rtl",
            "top_module": "tb_mux2",
            "language_standard": "2005",
            "files": [
                {
                    "path": "rtl/mux2.v",
                    "language": "verilog",
                    "is_entrypoint": False,
                    "content": "module mux2(input a, b, sel, output y); assign y = sel ? b : a; endmodule\n",
                },
                {
                    "path": "tb/tb_mux2.v",
                    "language": "verilog",
                    "is_entrypoint": True,
                    "content": (
                        "`timescale 1ns/1ps\nmodule tb_mux2;\n  reg a=0, b=1, sel=0;\n  wire y;\n"
                        "  mux2 dut(.a(a), .b(b), .sel(sel), .y(y));\n"
                        "  initial begin\n"
                        "    $dumpfile(\"dump.vcd\"); $dumpvars(0, tb_mux2);\n"
                        "    #5 sel = 1; #5 $finish;\n"
                        "  end\nendmodule\n"
                    ),
                },
                {
                    "path": "assets/pinout.txt",
                    "language": "text",
                    "is_entrypoint": False,
                    "content": "PIN A -> SW0\nPIN Y -> LED0\n",
                },
                {
                    "path": "docs/notes.md",
                    "language": "markdown",
                    "is_entrypoint": False,
                    "content": "# MUX2 Design Notes\n",
                },
            ],
        },
    )
    assert cp.status_code == 201
    proj = cp.json()
    proj_id = proj["id"]

    # Attach simulation & VCD artifact when simulator is available
    health = client.get("/api/health").json()
    if health.get("simulatorAvailable"):
        sim = client.post(
            "/api/simulations/run",
            json={
                "project_id": proj_id,
                "top_module": "tb_mux2",
                "standard": "2005",
                "files": [{"path": f["path"], "content": f["content"]} for f in proj["files"] if f["path"].endswith(".v")],
            },
        )
        assert sim.status_code == 200
        assert sim.json()["result"]["hasWaveform"] is True

    # 3. Export ZIP, extract archive to disk via tmp_path, and verify structure & contents
    exp = client.get(f"/api/projects/{proj_id}/export")
    assert exp.status_code == 200
    assert "application/zip" in exp.headers.get("content-type", "")

    extract_dir = tmp_path / "extracted_project"
    with zipfile.ZipFile(io.BytesIO(exp.content), "r") as zf:
        zf.extractall(extract_dir)
        names = set(zf.namelist())

    assert "vidora.project.json" in names
    assert "config/project.settings.json" in names
    assert "rtl/mux2.v" in names
    assert "tb/tb_mux2.v" in names
    assert "assets/pinout.txt" in names
    assert "docs/notes.md" in names

    assert (extract_dir / "rtl" / "mux2.v").read_text(encoding="utf-8").startswith("module mux2")
    assert (extract_dir / "tb" / "tb_mux2.v").read_text(encoding="utf-8").startswith("`timescale 1ns/1ps")
    assert "PIN A -> SW0" in (extract_dir / "assets" / "pinout.txt").read_text(encoding="utf-8")
    assert "# MUX2 Design Notes" in (extract_dir / "docs" / "notes.md").read_text(encoding="utf-8")

    manifest = _json.loads((extract_dir / "vidora.project.json").read_text(encoding="utf-8"))
    assert manifest["app"] == "VIDORA"
    assert manifest["format"] == "vidora-project-v1"
    assert manifest["topModule"] == "tb_mux2"

    settings_cfg = _json.loads((extract_dir / "config" / "project.settings.json").read_text(encoding="utf-8"))
    assert settings_cfg["languageStandard"] == "2005"

    if health.get("simulatorAvailable"):
        assert "resources/latest_simulation.json" in names
        assert "resources/dump.vcd" in names
        assert "$enddefinitions" in (extract_dir / "resources" / "dump.vcd").read_text(encoding="utf-8")

    # 4. Re-import extracted ZIP -> preserves exact 4 project files & folder paths cleanly
    imp = client.post(
        "/api/projects/import",
        files={"file": ("Vidora_Folder_Export.zip", exp.content, "application/zip")},
    )
    assert imp.status_code == 201
    imported_paths = sorted(f["path"] for f in imp.json()["files"])
    assert imported_paths == ["assets/pinout.txt", "docs/notes.md", "rtl/mux2.v", "tb/tb_mux2.v"]

    # 5. Export & re-import a Blank Project cleanly
    blank_cp = client.post("/api/projects", json={"name": "Empty From Template", "project_type": "rtl", "template": "blank"})
    assert blank_cp.status_code == 201
    blank_exp = client.get(f"/api/projects/{blank_cp.json()['id']}/export")
    assert blank_exp.status_code == 200
    with zipfile.ZipFile(io.BytesIO(blank_exp.content), "r") as zf_blank:
        assert "vidora.project.json" in zf_blank.namelist()
        assert "main.v" in zf_blank.namelist()
        assert zf_blank.read("main.v") == b""
