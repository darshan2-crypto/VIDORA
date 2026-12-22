# VIDORA — Public HTTPS Access via Cloudflare Tunnel

Expose **VIDORA** cleanly over a valid public **`https://...`** URL (with zero `Not secure` warnings and zero router port forwarding) using **Cloudflare Tunnel (`cloudflared`)**.

---

## Service Port & Reverse-Proxy Architecture

VIDORA runs **two cooperating processes**, only **one** of which is exposed to the Cloudflare Tunnel:

```text
[Any Browser on the Internet]
  https://<random>.trycloudflare.com  (or https://vidora.yourdomain.com)
      │
      ▼  Cloudflare Edge (TLS 1.3 HTTPS + WebSocket Upgrade)
[cloudflared on Windows Host]
      │
      ▼  HTTP -> http://127.0.0.1:5174
[Vite Server (0.0.0.0:5174)]
   ├── Serves React UI & Monaco/Circuit/Waveform bundles
   ├── Proxies /api/* ──▶ FastAPI Backend (http://127.0.0.1:8001)
   └── Proxies /ws/*  ──▶ FastAPI WebSocket (ws://127.0.0.1:8001)
                                │
                                ▼
                       SQLite (backend/verilogtutor.db) + WSL2 / Icarus Verilog
```

Why this architecture works cleanly behind HTTPS:
1. **API & Authentication**: Frontend calls relative `/api/...` URLs and sends `Authorization: Bearer <JWT>` headers (stored in `localStorage`) — no cross-site cookie issues behind TLS termination.
2. **WebSockets**: `/ws/simulations/{sim_id}` upgrades automatically to `wss://` through Cloudflare -> Vite `/ws` proxy -> Uvicorn.
3. **Proxy Headers**: Uvicorn runs with `--proxy-headers --forwarded-allow-ips 127.0.0.1` cleanly trusting only the local proxy.
4. **No Exposed DB / Backend Ports**: Backend `127.0.0.1:8001` and `backend/verilogtutor.db` remain strictly loopback-only.
5. **Security Hardening in Public Mode**: `start-vidora-public.bat` automatically sets `APP_ENV=production` (disabling password-recovery debug tokens in `/api/auth/recover-request`), generates/loads a persistent 256-bit `SECRET_KEY` in untracked `.vidora.secret`, and serves built production assets via `vite preview`.

---

## Option A: Instant Public HTTPS URL (Quick Tunnel — No Cloudflare Account Needed)

### 1. Install `cloudflared` (one-time)
Run in Administrator PowerShell:
```powershell
winget install --exact --id Cloudflare.cloudflared
```
*(Or download the standalone official `cloudflared-windows-amd64.exe` without admin rights into `%LOCALAPPDATA%\cloudflared\cloudflared.exe`.)*

### 2. Launch VIDORA + Public HTTPS Tunnel
From the repository root (`VIDORA`), run:
```bat
start-vidora-public.bat
```
*(To require every public visitor to sign in / register instead of sharing guest mode, run `start-vidora-public.bat --require-auth`.)*

Look for the generated HTTPS URL printed by `cloudflared`:
```text
https://<random-words>.trycloudflare.com
```

### Manual Exact Commands (Equivalent Step-by-Step)
1. Terminal 1 — Build frontend once cleanly:
   ```powershell
   cd VIDORA\frontend
   $env:VITE_API_BASE_URL=""
   npm.cmd run build
   ```
2. Terminal 1 — Start hardened VIDORA backend & frontend preview (`5174` + `8001`):
   ```powershell
   cd VIDORA
   .\scripts\start_vidora_team.ps1 -PublicMode
   ```
3. Terminal 2 — Open the public HTTPS tunnel:
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:5174
   ```

---

## Option B: Permanent Custom Domain (`https://vidora.yourdomain.com`)

Quick Tunnels generate a new `*.trycloudflare.com` URL each time you restart `cloudflared`. For a permanent URL using a domain you manage on Cloudflare DNS:

1. Authenticate CLI once:
   ```powershell
   cloudflared tunnel login
   ```
2. Create and route a named tunnel:
   ```powershell
   cloudflared tunnel create vidora
   cloudflared tunnel route dns vidora vidora.yourdomain.com
   ```
3. Allow your custom domain in `.env`:
   ```env
   APP_ENV=production
   SECRET_KEY=<long-random-hex-string>
   ALLOW_LOCAL_DEV_MODE=false
   FRONTEND_URL=https://vidora.yourdomain.com
   CORS_ORIGINS=https://vidora.yourdomain.com
   VITE_ALLOWED_HOSTS=vidora.yourdomain.com,.trycloudflare.com,localhost,127.0.0.1
   ```
4. Start VIDORA (`start-vidora.bat --preview`) and run the named tunnel:
   ```powershell
   cloudflared tunnel run --url http://127.0.0.1:5174 vidora
   ```

---

## Testing from Another Internet Connection

1. Open the `https://...` URL on a **phone on mobile 4G/5G** (Wi-Fi turned off) or a **remote computer on another network**.
2. Confirm the **browser address bar shows the HTTPS padlock** with no `Not secure` warning.
3. Verify frontend routes (`/`, `/dashboard`, `/playground`, `/challenges`, `/learn`) load and refresh cleanly without `404`.
4. Verify API & simulation backend connectivity (`Run Simulation` in Playground compiles with Icarus Verilog and renders live VCD waveforms).
5. Verify authentication isolation (`/auth` Sign In / Register) and confirm direct `http://<your-public-ip>:8001` stays unreachable.
