# Deployment Guide — Sightline

Sightline supports two practical deployment paths: **Single-VPS Docker Compose** (fastest launch) or **Split Managed Hosting** (static frontend + Node API + Python engine + managed PostgreSQL & Redis).

## 1. Prerequisites
- Docker & Docker Compose v2 (or Node 18+, Python 3.12, PostgreSQL 16, Redis 7)
- Domain with HTTPS (Caddy, Nginx + Certbot, or Cloudflare Tunnel)
- Environment secrets generated from `.env.example`

## 2. Required Production Environment Variables
Copy `.env.example` → `.env` and populate **every** secret before starting:
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_SECRET` — min 32 random bytes (`openssl rand -hex 32`)
- `ENCRYPTION_KEY` — 64 hex chars / 32 bytes for AES-256-GCM key vault (`openssl rand -hex 32`)
- `ENGINE_AUTH_TOKEN` — shared internal secret between `backend` and `engine`
- `APP_URL` — public frontend URL (e.g. `https://app.yourdomain.com`)
- `API_URL` — public backend URL (e.g. `https://api.yourdomain.com`)
- `ALLOWED_ORIGINS` — comma-separated CORS allowlist (never `*` in production)
- `COOKIE_DOMAIN` / `COOKIE_SECURE=true`

### Optional External Provider Credentials
- **AI / LLM:** `OPENAI_API_KEY`, `OPENAI_BASE_URL` (any OpenAI-compatible provider), `RANKER_MODEL`, `REWRITER_MODEL`, `META_MODEL`. Without `OPENAI_API_KEY`, set `GEO_EVAL_MOCK=1` only for demo/testing (responses are labeled `mock`).
- **Razorpay Billing:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_MODE=live` (defaults to `sandbox` when unset). Configure webhook URL: `https://api.yourdomain.com/api/billing/webhooks/razorpay`.
- **Data Collectors:** `BRAVE_API_KEY`, `SERPBASE_API_KEY`, `SERPLY_API_KEY`, `GOANYAPI_API_KEY`, `MONID_API_KEY`, `TYPESAFE_API_KEY` (optional experimental Jev).
- **Email (verification/reset):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`. Without SMTP, links are written to structured server logs in non-production environments.

## 3. Option A — Docker Compose (VPS)
```bash
cp .env.example .env
# Edit .env with strong random secrets and domain URLs
docker compose up -d --build
docker compose exec backend npx prisma migrate deploy
docker compose exec backend node dist/prisma/seed.js
```
Verify health:
- `GET http://localhost:8080/health` (frontend Nginx + proxy)
- `GET http://localhost:4000/api/health` (backend + DB + Redis + engine status)
- `engine` is intentionally **not** exposed on a host port; check via backend health response.

Reverse proxy HTTPS with Caddy (recommended) or Nginx in front of port `8080` (frontend) and `/api/*` (proxied to `backend:4000`). Ensure `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` headers are forwarded safely (`TRUST_PROXY=1`).

## 4. Option B — Managed Platform Split
- **Frontend:** Vercel / Cloudflare Pages / Netlify — build `frontend/` (`npm run build`, output `dist/`), set `VITE_API_URL=https://api.yourdomain.com`.
- **Backend:** Render / Railway / Fly.io — build `backend/Dockerfile`, run `npx prisma migrate deploy && node dist/server.js`.
- **Engine:** Render / Railway / Fly.io private service — build `engine/Dockerfile`, keep private network only, configure `ENGINE_URL` & `ENGINE_AUTH_TOKEN` on backend.
- **Database & Queue:** Managed PostgreSQL 16 (Neon / Supabase / RDS / Render PG) + Managed Redis 7 (Upstash / Redis Cloud).

## 5. Backups & Monitoring
- **PostgreSQL Backups:** Daily `pg_dump -Fc` encrypted and pushed to object storage (S3/R2/B2) with 30-day retention; test restores monthly.
- **Health Checks:** Monitor `GET /api/health` (returns JSON status of `db`, `redis`, `engine`, `billingMode`, `llmConfigured`).
- **Logs & Errors:** JSON stdout logs ready for Loki/Datadog/Axiom; optional `SENTRY_DSN` hook documented in `backend/src/config/env.ts`.
- **Zero-Downtime Migrations:** Run `prisma migrate deploy` prior to rolling container traffic; keep schema changes backward-compatible across deploys.
