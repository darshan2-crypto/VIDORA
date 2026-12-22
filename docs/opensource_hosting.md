# Open-Source Public Hosting & GitHub Push Guide (VIDORA)

VIDORA ships with an all-in-one open-source root `Dockerfile` (Node 22 Vite frontend build + Python 3.12 FastAPI + Icarus Verilog `iverilog`/`vvp` + single-port SPA/API/WebSocket server) as well as a multi-container `docker-compose.yml` (PostgreSQL + Backend + Nginx).

Because VIDORA executes real HDL compilation and VCD simulation on the backend (`iverilog` + `vvp`), Docker-capable platforms give you the entire application (IDE, Circuit Designer, FSM Visualizer, Learning Hub, Challenges, and AI Debug Assistant) on one HTTPS URL.

---

## 1. Push Project Safely to GitHub

`.gitignore` is pre-configured to exclude `node_modules/`, `backend/.venv/`, `frontend/dist/`, `*.db`, `.env`, `.vidora.secret`, `.vidora.access.json`, and `logs/`.

1. Review staged files before committing (confirm zero secrets or local `.db` files appear):
   ```powershell
   cd VIDORA
   git status
   ```
2. Create an initial clean commit:
   ```powershell
   git add .
   git commit -m "Prepare VIDORA for open-source Docker and cloud hosting"
   ```
3. Create an empty repository on GitHub (for example `vidora-vlsi-studio`), then push `main`:
   ```powershell
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git branch -M main
   git push -u origin main
   ```

---

## 2. Option A — Free Public URL on Hugging Face Spaces (Docker SDK)

Hugging Face Spaces provides free persistent public HTTPS URLs (`https://<username>-<space>.hf.space`) for open-source Docker apps and runs containers natively on port `7860` as non-root UID `1000` (which our root `Dockerfile` matches out of the box).

### Steps
1. Go to https://huggingface.co/new-space
2. Set:
   - **Space name**: e.g. `vidora`
   - **License**: e.g. `mit` or `apache-2.0`
   - **Select the Space SDK**: **Docker** → **Blank**
   - **Visibility**: Public (or Private)
3. Clone or push your repo to the Space git remote (or add Space metadata at the top of `README.md` only when pushing to HF):
   ```yaml
   ---
   title: VIDORA VLSI Studio
   emoji: ⚡
   colorFrom: cyan
   colorTo: green
   sdk: docker
   app_port: 7860
   ---
   ```
   *(Important: if pushing directly from Windows without YAML frontmatter in `README.md`, set **App port: `7860`** in the Space Settings/README metadata so Hugging Face routes HTTPS traffic to port `7860`.)*
4. Push to Hugging Face Spaces:
   ```powershell
   git remote add space https://huggingface.co/spaces/<your-hf-username>/vidora
   git push space main
   ```
5. Wait 2–4 minutes for the Space Docker build (`iverilog` + Vite build) to complete.
   - Verify health: open `https://<your-hf-username>-vidora.hf.space/api/health` → confirms `"status":"ok"` and `"simulatorAvailable":true`.
   - Open `https://<your-hf-username>-vidora.hf.space/` cleanly in any browser anywhere.
6. Optional Space **Variables & Secrets**:
   - `SECRET_KEY`: set a long random hex string (`openssl rand -hex 32`)
   - `ALLOW_LOCAL_DEV_MODE`: `true` (public sandbox access; visitors can still click **Sign In / Register** for personal workspaces) or `false` (require login for every visitor)
   - `GEMINI_API_KEY` / `OPENAI_API_KEY` / `DEEPSEEK_API_KEY`: optional keys (built-in offline AI Debug Assistant & Lesson Tutor already work without paid keys)

---

## 3. Option B — Self-Hosted Open-Source PaaS (Coolify or Dokploy)

Both **Coolify** and **Dokploy** are open-source self-hosted alternatives to Vercel/Render that connect straight to your GitHub repo and issue free automatic **Let's Encrypt HTTPS** certificates via Traefik/Caddy.

### Single-Container Deploy (Root `Dockerfile`)
1. Connect your GitHub repository in Coolify / Dokploy.
2. Select **Build Pack: Dockerfile** (path: `Dockerfile`, context: `.`).
3. Set **Exposed Port**: `7860`.
4. Add a **Persistent Volume** mounted at `/app/data` (stores `verilogtutor.db`, `.vidora.secret`, and uploaded PDF/VCD `storage/` across redeploys), OR attach a PostgreSQL database and set:
   - `DATABASE_URL=postgresql+psycopg://<user>:<pass>@<host>:5432/<db>`
   - `SECRET_KEY=<random-64-hex>`
   - `ALLOW_LOCAL_DEV_MODE=false` (recommended when sharing publicly with accounts)
   - `REMOTE_ACCESS_GATE_ENABLED=false` (already defaulted in `Dockerfile`)
5. Assign your custom domain (for example `vidora.yourdomain.com`) — Coolify/Dokploy configures Let's Encrypt SSL automatically.

### Multi-Container Deploy (`docker-compose.yml`)
For separate **PostgreSQL + FastAPI Backend + Nginx Frontend** containers:
1. Choose **Build Pack: Docker Compose** pointing to `docker-compose.yml`.
2. Set `SECRET_KEY`, `POSTGRES_PASSWORD`, `ALLOW_LOCAL_DEV_MODE=false`, and `REMOTE_ACCESS_GATE_ENABLED=false` in the Compose environment variables.
3. Point your reverse proxy / domain at the `frontend` service port (`80` internal / `${FRONTEND_PORT:-8080}`).

---

## 4. Option C — 1-Click Render Free Docker Website (From GitHub)

`render.yaml` deploys the all-in-one root `Dockerfile` (`vidora` service with React UI + FastAPI + Icarus Verilog) directly on Render:

1. Open: `https://render.com/deploy?repo=https://github.com/darshan2-crypto/VIDORA`
2. Sign in with your GitHub account (`darshan2-crypto`), confirm service name (`vidora`), and click **Deploy Blueprint** / **Apply**.
3. Wait `3–5` minutes for the Docker build; Render opens a public website URL (`https://vidora-<id>.onrender.com`).

---

## 5. Option D — Open-Source Self-Hosted VPS with Caddy Auto-HTTPS

On any Ubuntu/Linux server with Docker and a domain (`vidora.yourdomain.com` pointing to your server IP):

```bash
git clone https://github.com/darshan2-crypto/VIDORA.git
cd VIDORA
export SECRET_KEY=$(openssl rand -hex 32)
export VIDORA_DOMAIN=vidora.yourdomain.com
docker compose -f deploy/docker-compose.prod.yml up -d
```

Caddy (`Apache-2.0`) automatically issues and renews a free Let's Encrypt HTTPS certificate and serves VIDORA cleanly over ports `80`/`443`.

---

## 6. Test the All-in-One Docker Image Locally

Before pushing to any cloud host, test the exact image locally with Docker Desktop:

```powershell
cd VIDORA
docker build -t vidora-allinone .
docker run --rm -p 7860:7860 --name vidora-test vidora-allinone
```

Then verify:
- Open `http://localhost:7860/` and refresh deep routes (`/dashboard`, `/learn`, `/challenges`).
- Check `http://localhost:7860/api/health` shows `"simulatorAvailable": true` and `"simulatorMode": "native"`.
- Run a Verilog simulation in **RTL Playground** and confirm VCD waveform rendering.
