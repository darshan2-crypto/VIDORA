# VIDORA — Private Team Access Setup Guide (Tailscale VPN)

Run **VIDORA** on one Windows host machine and allow authorized team members on any network (home Wi-Fi, office LAN, mobile hotspot) to collaborate privately using **Tailscale**.

- **Zero public website / zero router port forwarding**
- **Backend & SQLite database stay loopback-only (`127.0.0.1`)**
- **Vite proxies `/api` and `/ws` cleanly over TCP `5174` (or Tailscale Serve HTTPS)**

---

## Architecture Overview

```text
[Authorized Team PC]
  Browser -> http://<HOST_TAILSCALE_IP>:5174   (or https://<host>.<tailnet>.ts.net)
      │
      ▼  Encrypted WireGuard tunnel (Tailscale 100.64.0.0/10 only)
[Main Host PC Windows]
  Windows Firewall: TCP 5174 allowed ONLY on Tailscale adapter / 100.64.0.0/10
      │
      ▼
  Vite Server (0.0.0.0:5174)  ── proxies /api/* & /ws/* ──▶ FastAPI Backend (127.0.0.1:8001)
                                                                 │
                                                                 ▼
                                                        SQLite (backend/verilogtutor.db)
                                                        + WSL2 / Icarus Verilog Sandbox
```

Why this design is safe:
1. FastAPI (`127.0.0.1:8001`) and `backend/verilogtutor.db` do **not** listen on public interfaces and do **not** require open inbound firewall ports.
2. Frontend API calls use relative `/api/...` URLs (same origin), so switching between `localhost`, `100.x.y.z`, and `*.ts.net` requires zero source changes.
3. Team accounts use existing JWT registration/login (`/api/auth/register`, `/api/auth/login`), keeping each team member's projects separated in the database. (Optional: set `ALLOW_LOCAL_DEV_MODE=false` in `.env` so every remote visitor must sign in.)

---

## 1. Host PC Setup (Main Computer)

### Step A — Install Tailscale on Windows
1. Download the official Windows installer: https://tailscale.com/download/windows
2. Install Tailscale and click **Sign in** in the system tray icon.
3. Authenticate with your organization/team account (Google, Microsoft, GitHub, etc.).
4. Verify your private Tailscale IP (`100.x.y.z`) in PowerShell:
   ```powershell
   tailscale ip -4
   tailscale status
   ```

### Step B — Configure Windows Defender Firewall (TCP 5174 Private/Tailscale Only)
Do **not** disable Windows Firewall. Open PowerShell **as Administrator** in the project root and run:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\configure_tailscale_firewall.ps1
```
What this script configures cleanly:
- Allows inbound **TCP `5174` ONLY** from Tailscale's CGNAT subnet (`100.64.0.0/10`) and binds directly to the `Tailscale` interface when present.
- Keeps Wi-Fi / Ethernet Public traffic blocked, keeps backend port `8001` closed, and keeps database files unexposed.
- To revert later: `powershell -ExecutionPolicy Bypass -File .\scripts\configure_tailscale_firewall.ps1 -Remove`

Manual equivalent command (if preferred in an elevated PowerShell):
```powershell
New-NetFirewallRule -DisplayName "VIDORA Private Team Access (TCP 5174 - Tailscale Only)" `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5174 `
  -InterfaceAlias "Tailscale" -RemoteAddress "100.64.0.0/10" -Profile Any
```

---

## 2. Starting & Stopping VIDORA

### Start VIDORA
Double-click **`start-vidora.bat`** or run from Command Prompt / PowerShell:
```bat
start-vidora.bat
```
For faster production-built UI serving over remote links:
```bat
start-vidora.bat --preview
```
For non-interactive scripts (returns immediately without `pause`):
```bat
start-vidora.bat --no-pause
```

What `start-vidora.bat` checks and prints:
- Verifies Python `.venv`, FastAPI/Uvicorn/SQLAlchemy, Node.js, and `frontend/node_modules`.
- Detects already-running VIDORA processes cleanly so duplicate servers are not spawned.
- Starts FastAPI cleanly on `127.0.0.1:8001` (or next free `8001..8020`) and Vite cleanly on `0.0.0.0:5174`.
- Confirms both backend `/api/health` and frontend `/api/health` proxy respond before finishing.
- Displays your exact access URLs:
  - **Local URL**: `http://localhost:5174`
  - **Team Tailscale URL**: `http://<your-100.x.y.z-ip>:5174`

### Stop VIDORA
Double-click **`stop-vidora.bat`** or run:
```bat
stop-vidora.bat
```

---

## 3. Private HTTPS Access with Tailscale Serve (Recommended, No Public Funnel)

Instead of sharing a raw `http://100.x.y.z:5174` IP, you can expose private HTTPS strictly inside your tailnet:

1. Start VIDORA first (`start-vidora.bat`).
2. Run **Tailscale Serve** (private to your tailnet — never `tailscale funnel`):
   ```powershell
   tailscale serve --bg http://127.0.0.1:5174
   ```
3. Check the assigned private HTTPS URL:
   ```powershell
   tailscale serve status
   ```
   Team members open:
   ```text
   https://<your-machine>.<your-tailnet>.ts.net
   ```
4. Note: **Do NOT run `tailscale funnel`**. Funnel exposes the service to the public internet, whereas `tailscale serve` stays strictly private to authenticated devices on your Tailnet.

---

## 4. Adding Team Members (Remote Computers)

Each authorized team member needs to:
1. Receive an invite to your Tailscale network (from the **Tailscale Admin Console -> Users / Machines -> Share or Invite**), OR sign into the shared team Tailnet account if approved by your organization.
2. Install Tailscale on their own Windows/macOS/Linux laptop (`https://tailscale.com/download`) and sign into the same Tailnet.
3. Open their browser and navigate to your private URL printed by `start-vidora.bat`:
   - `http://<HOST_TAILSCALE_IP>:5174` (HTTP over WireGuard tunnel), or
   - `https://<host-name>.<tailnet-name>.ts.net` (when `tailscale serve` is active).
4. Optional strict access control (Tailscale ACLs):
   In the Tailscale Admin Console **Access controls**, restrict TCP `5174` / `443` on the host machine strictly to your verified engineering group (`group:vidora-team`).

---

## 5. Multi-User Account Isolation (Optional)

By default (`ALLOW_LOCAL_DEV_MODE=true`), visitors who do not log in share the default local developer workspace.
For private team collaboration where every engineer keeps separate projects:
1. Create a `.env` file at the repository root (copied from `.env.example`):
   ```env
   SECRET_KEY=<generate-a-long-random-secret>
   ALLOW_LOCAL_DEV_MODE=false
   ```
2. Restart VIDORA (`stop-vidora.bat` then `start-vidora.bat`).
3. Each team member registers once at `/auth` (or via **Sign In -> Register**). All projects, simulations, and notes remain scoped to each authenticated account inside `backend/verilogtutor.db`.

---

## 6. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Team member cannot reach `http://100.x.y.z:5174` (timeout) | Windows Firewall blocking `5174` or Tailscale disconnected on either PC | Verify `tailscale ping <peer>` works on both machines; re-run `scripts\configure_tailscale_firewall.ps1` as Admin; confirm VIDORA was started with `start-vidora.bat`. |
| `Blocked request. This host (...) is not allowed` in browser | Accessing via custom hostname other than `localhost`, IP, or `*.ts.net` | Add hostname to `VITE_ALLOWED_HOSTS` in `.env` and restart VIDORA (`stop-vidora.bat` -> `start-vidora.bat`). |
| Frontend opens, but `/api/...` fails or returns 502 | Backend stopped or Vite proxy target mismatch | Check `logs\backend.err.log` and `logs\frontend.err.log`; run `stop-vidora.bat` followed by `start-vidora.bat`. |
| Host PC went to sleep and disconnected team members | Windows power management suspended host | Set Windows Power Plan on the host machine to keep **Plugged in -> Sleep: Never** while acting as team server. |
| Forgot local vs remote URL after startup | Console window closed | Open `logs\` or re-run `start-vidora.bat` (it detects running servers without creating duplicates and prints all URLs). |
