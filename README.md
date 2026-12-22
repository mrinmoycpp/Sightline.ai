# Sightline — Transparent SEO, AEO & GEO SaaS Platform

Sightline helps businesses understand how their websites appear across search engines and AI-powered answer platforms. Audit, optimize and monitor your visibility from one workspace.

Built on the MIT-licensed [eGEOagents v2.5.4](https://github.com/mverab/eGEOagents) core engine, with epistemic-hygiene and safety patterns inspired by [notfair-plugin](https://github.com/nowork-studio/notfair-plugin).

## Architecture

```
Browser → Frontend (React + Vite + TS + Tailwind)
  → Backend API (Node.js + Express + TS + Prisma + PostgreSQL)
    → Engine API (Python 3.12 + FastAPI + eGEOagents v2.5.4 core)
```

- **Frontend:** `frontend/` — React Router, TanStack Query-ish patterns, Recharts, design system with light/dark themes
- **Backend:** `backend/` — Express + TypeScript, Prisma ORM, BullMQ/Redis, JWT sessions, RBAC, Razorpay billing
- **Engine:** `engine/` — Python 3.12 FastAPI service, eGEOagents v2.5.4 core (Analyzer, Ranker, Rewriter, Indexer, fidelity gate, URL audit, monitoring substrate, collectors)

## Features

- **Public free URL analyzer** — SSRF-safe single-page crawl, SEO/AEO/GEO scores with provenance labels, claimable report
- **Authentication & RBAC** — signup/login, email verification, password reset, multi-organization workspaces, roles (owner/admin/editor/viewer)
- **Customer dashboard** — persisted score trends, latest audit, priority actions, usage meters
- **SEO audit engine** — technical/on-page/media/structured-data findings with severity × impact × effort prioritization
- **AEO engine** — question-based content detection, answer clarity, FAQ opportunities, direct-answer readiness
- **GEO engine** — 10-feature eGEOagents Analyzer, AI crawler policy matrix, `llms.txt` readiness, E-E-A-T signals
- **AI content optimizer** — analyze → rank → rewrite → fidelity gate → rank → index; side-by-side diff, accept/reject, export
- **Batch optimization** — multi-URL background jobs with progress tracking
- **Competitor intelligence** — domain comparison, ✅/❌ subtopic coverage matrix, technical comparison, question gap briefs
- **Structured Data Studio** — 11 JSON-LD schema types with Draft-07 validation, retired Google feature notices
- **Evaluation Center** — JSONL dataset CRUD, rank-delta/win-rate metrics, prompt meta-optimizer, mock mode
- **GEO monitoring workspace** — project config, signals, decisions, outcome ledger, doctor/lint diagnostics, dry-run mode
- **Data collectors** — SERP (5 engines), Page, AI Overview; fixture mode, daily budgets, credential vault
- **Reports & exports** — PDF, CSV, JSON, Markdown with optional agency white-label branding
- **Razorpay billing** — sandbox by default, HMAC-verified webhooks, subscription lifecycle

## Provenance & Honesty

Every score, metric and finding carries a provenance badge:
- `observed` — directly observed via crawling/HTTP/robots/HTML parsing
- `heuristic` — deterministic keyword/structure signal
- `ai_assessment` — LLM-produced (or `mock` when `GEO_EVAL_MOCK=1`)
- `external` — third-party provider data
- `mock` / `fixture` — clearly labeled test data

We never fabricate rankings, citations, traffic, or competitor data. Bot-challenged pages are marked `unverifiable`, not scored.

## Prerequisites

- Node 18+, Python 3.12, PostgreSQL 16, Redis 7
- Docker & Docker Compose (for single-VPS deployment)

## Quick Start (Docker Compose)

```bash
# Clone and configure
cp .env.example .env
# Edit .env with strong secrets: POSTGRES_PASSWORD, JWT_SECRET,
# ENCRYPTION_KEY, ENGINE_AUTH_TOKEN, APP_URL, API_URL

# Start all services
docker compose up -d --build

# Run migrations and seed plans
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx tsx prisma/seed.ts
```

Verify health:
- `GET http://localhost:8080/health` (frontend)
- `GET http://localhost:4000/api/health` (backend + DB + Redis + engine)

## Local Development

### Backend

```bash
cd backend
cp ../../.env.example .env   # or create your own .env
npm install
npx prisma generate
npx prisma migrate dev
npm run typecheck
npm test
npm run dev   # starts on :4000
```

### Engine (Python)

```bash
cd engine
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
ENGINE_AUTH_TOKEN=dev-token GEO_EVAL_MOCK=1 \
  uvicorn sightline.api:app --host 127.0.0.1 --port 8001
```

### Frontend

```bash
cd frontend
npm install
VITE_API_PROXY=http://127.0.0.1:4000 npm run dev   # starts on :5173
```

## Testing

```bash
# Engine tests (Python pytest)
cd engine && python -m pytest -q

# Backend integration tests (Vitest + Supertest; requires PostgreSQL + Redis)
cd backend && npm test

# Frontend typecheck + production build
cd frontend && npm run typecheck && npm run build

# E2E browser journey (Playwright; requires running backend + engine)
cd frontend && npm run test:e2e
```

## CI

GitHub Actions CI (`.github/workflows/ci.yml`) runs on every push/PR:
1. Python engine unit & SSRF tests
2. Backend typecheck + integration tests
3. Frontend typecheck + production build
4. Playwright browser customer-journey tests
5. Docker Compose config validation

## Deployment

See `DEPLOYMENT.md` for single-VPS Docker Compose and split managed-hosting options.

Required production environment variables: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (32+ bytes), `ENCRYPTION_KEY` (32 bytes), `ENGINE_AUTH_TOKEN`, `APP_URL`, `API_URL`, `ALLOWED_ORIGINS`, `COOKIE_SECURE=true`.

## License

The Sightline application code is proprietary/commercial. The `engine/egeo/` core is a verbatim copy of MIT-licensed eGEOagents v2.5.4 — see `engine/UPSTREAM_LICENSE_eGEOagents.txt` for upstream attribution.
