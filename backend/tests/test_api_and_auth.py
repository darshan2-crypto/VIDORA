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
