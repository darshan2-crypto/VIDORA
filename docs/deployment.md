# Deployment Guide

## Docker Compose Deployment (PostgreSQL + Backend + Nginx Frontend)
1. Configure `.env` with a strong `SECRET_KEY` and PostgreSQL credentials (`ALLOW_LOCAL_DEV_MODE=false` for multi-user production; Docker Compose defaults `ALLOW_LOCAL_DEV_MODE=true` for zero-config single-user local runs).
2. Optional standalone worker image (`simulator/docker/Dockerfile.worker`):
   ```bash
   docker compose --profile worker-image build sim-worker
   ```
   By default `docker-compose.yml` runs `SIMULATOR_MODE=native` inside the `backend` container (which installs `iverilog`, executes as non-root `appuser`, drops all Linux capabilities, sets `no-new-privileges:true`, and does **not** mount the host Docker socket). For dedicated container-per-job isolation (`SIMULATOR_MODE=docker`), run the backend on a host with controlled Docker worker access rather than exposing `/var/run/docker.sock` inside untrusted containers.
3. Launch all services:
   ```bash
   docker compose up -d --build
   ```
4. The frontend Nginx proxy serves the React build on port `8080` (`client_max_body_size 12m`) and forwards `/api/*`, `/ws/*`, and `/docs` to the FastAPI backend.

## Cloud PaaS Deployment (Recommended: Vercel Frontend + Render Backend + Postgres)
VIDORA requires Icarus Verilog (`iverilog`, `vvp`) alongside FastAPI on the backend, so static/serverless-only hosts cannot run HDL simulations alone. Use the included production configuration:

1. **Backend + PostgreSQL on Render (`render.yaml`)**:
   - Create a Blueprint or Web Service on Render connected to your GitHub repo (`render.yaml` deploys `backend/Dockerfile` with `iverilog` + `vvp` + Alembic migrations + managed PostgreSQL `vidora-db`).
   - Wait for `https://<your-render-backend>.onrender.com/api/health` to return `{"status": "ok", "simulatorAvailable": true}`.
2. **Frontend SPA on Vercel (`frontend/vercel.json`) or Netlify (`frontend/public/_redirects`)**:
   - Set **Root Directory** to `frontend`.
   - **Build Command**: `npm run build` | **Output Directory**: `dist`.
   - Set **Environment Variable** `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com` (no trailing slash).
   - `frontend/vercel.json` (and `_redirects`) handles client-side route rewrites so refreshing `/dashboard`, `/playground/:id`, `/learn`, etc. serves `index.html` cleanly instead of `404`.
3. **Connect CORS on Render**:
   - Set `FRONTEND_URL=https://<your-vercel-app>.vercel.app` and `CORS_ORIGINS=https://<your-vercel-app>.vercel.app` on the Render backend service, and set `ALLOW_LOCAL_DEV_MODE=false` with a strong `SECRET_KEY` for multi-user public deployments.

## Optional Supabase Integration
To verify Supabase JWTs alongside local auth, set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_JWT_SECRET` in `.env` and point `DATABASE_URL` to your Supabase Postgres connection string.
