# Implementation Plan — Sightline

## Phase 1: Research, Parity & Specifications *(Complete)*
- Cloned and audited `mverab/eGEOagents` (v2.5.4) and `nowork-studio/notfair-plugin` (v0.27.26) in isolated scratch directory.
- Verified local runtime availability (Node 18.19, Python 3.12.3, PostgreSQL 16.16, Redis 7.0.15).
- Wrote `PROJECT_REQUIREMENTS.md`, `ARCHITECTURE.md`, `FEATURE_PARITY.md`, `IMPLEMENTATION_PLAN.md`, `SECURITY.md`, `DEPLOYMENT.md`.

## Phase 2: Python AI / SEO / AEO / GEO Engine (`engine/`)
- Copy & adapt MIT-licensed `egeo_core` (`agents`, `fidelity`, `sections`, `section_rewriter`, `pipeline`, `url_audit`, `workspace`, `substrate_lint`, `decide`, `loop`, `sources`, `jev`, `judge`, `gaps`, `runtimes`, `geo_eval`, `llm_client`, `collectors`, `prompts`, `geo-output/schema`, `eval/datasets`, `SUBSTRATE.md`). Keep `NOTICE` / MIT attribution.
- Build `engine/sightline/`:
  - `crawler.py` (SSRF-safe multi-page crawler with DNS pinning, sitemap/robots discovery, broken link sampler, image/OG/canonical/duplicate checks).
  - `seo_engine.py`, `aeo_engine.py`, `geo_engine.py` (transparent scored engines with epistemic tags & veto rules).
  - `schema_studio.py` (11 schema types + Draft-07 validation + retired feature notices).
  - `competitor_engine.py` (side-by-side crawl & ✅/❌ subtopic matrix).
  - `drift_engine.py` (baseline snapshot diffing).
  - `report_builder.py` (PDF via `reportlab`, CSV, JSON, Markdown with white-label option).
  - `api.py` (FastAPI internal API with `X-Engine-Token` auth).
- Write & run `pytest` test suite covering SSRF, fidelity, SEO/AEO/GEO scoring, optimizer pipeline, collectors (fixtures), substrate/decide/lint, evaluation, schema validation, PDF builder.

## Phase 3: Node/Express Backend API + Prisma + PostgreSQL (`backend/`)
- Prisma schema with full normalized multi-tenant model + migration + seed script (plans: Free/Starter/Pro/Agency, default demo fixture disabled unless explicitly requested).
- Core middleware: CORS, Helmet, cookies, JWT auth, org/RBAC scoping, rate limiting, entitlement checks, AES-256-GCM secrets helper, structured logger, error handler.
- REST routes:
  - `/api/health`, `/api/plans`
  - `/api/public/audit` (POST/GET) + `/api/public/audit/:id/claim`
  - `/api/auth` (signup, login, logout, me, verify-email, forgot-password, reset-password, profile, delete-account)
  - `/api/orgs` (list/create/switch, members, invites)
  - `/api/websites` & `/api/audits` (single/multi-page, drift baselines/compare)
  - `/api/optimizations` & `/api/gaps` & `/api/batches`
  - `/api/competitors`
  - `/api/schemas`
  - `/api/evaluations` (datasets, import JSONL, run, optimize-prompts)
  - `/api/monitoring` (workspaces, project config, signals, decisions, outcomes/mark, lint, doctor, log, dry-run)
  - `/api/collectors` (configs, run serp/page/ai_overview, observations, budget)
  - `/api/settings` (keys encrypted vault, AI config, runtimes, test runtime)
  - `/api/billing` (checkout, verify, webhooks w/ HMAC, cancel, change-plan, history, usage)
  - `/api/reports` (generate/download PDF, CSV, JSON, Markdown)
- Background queue runner (BullMQ when Redis reachable + persistent Postgres `background_jobs` + safe in-process fallback).
- Write & run backend Vitest/Supertest integration tests (auth, tenant isolation, entitlement enforcement, Razorpay webhook HMAC, public audit + claim).

## Phase 4: React + TypeScript + Tailwind SaaS Frontend (`frontend/`)
- Design system (`index.css`, Tailwind tokens, light/dark toggle, editorial typography, reusable Card/Table/Badge/Button/Dialog/Toast/Tabs/EmptyState/ScoreRing/BarChart primitives).
- Public Marketing & Conversion Pages:
  - `/` Landing Page (hero + live URL analyzer, SEO/AEO/GEO explanation, how it works, feature grid, honest preview report, agency section, pricing cards, FAQ, footer).
  - `/analyze/:id` Shareable Free Audit Report (provenance chips, 7 eGEO checks, 10 GEO feature bars, SEO/AEO/GEO breakdown, optional rewritten section diff, upgrade & signup claim CTA).
  - `/pricing`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/legal/privacy`, `/legal/terms`.
- Authenticated App Shell (`/app/*`, responsive sidebar + topbar w/ workspace switcher, theme toggle, usage badge):
  - `/app` Dashboard (real persisted charts, latest audit, priorities, activity, usage).
  - `/app/audits` & `/app/audits/:id` (SEO/AEO/GEO tabs, issues, crawled pages, links, images, drift compare, export).
  - `/app/optimizer` (E-GEO single-page pipeline, side-by-side diff, fidelity badges, gap fixer page & experimental section mode, accept/reject/export).
  - `/app/batch` (multi-URL selector, queue progress, per-page results, CSV/JSON export).
  - `/app/competitors` (add/compare domains, ✅/❌ matrix, technical compare, question gaps).
  - `/app/schema` (11-type JSON-LD generator, validator, retired feature warnings, preview/copy/export).
  - `/app/evaluations` (dataset JSONL manager, evaluation runs, rank-delta/win-rate charts, prompt meta-optimizer, Jev v4 experimental disclosure).
  - `/app/monitoring` (workspace init, project charter/config, signals w/ dedupe, `decide` action queue, outcome ledger w/ mark applied/withdrawn, `doctor` & `lint`, append-only log, dry-run).
  - `/app/collectors` (SERP 5-engine, Page, AI Overview, query manager, fixture toggle, observations, budgets).
  - `/app/reports` (generated PDF/CSV/JSON/MD archive + white-label trigger).
  - `/app/settings` (tabs: Profile, Workspace & Team, Websites, Billing & Razorpay, API Keys Vault, AI & Runtimes, Security & Activity).
- Run `tsc --noEmit`, `vite build`, and Vitest component tests.

## Phase 5: Docker, CI/CD & Documentation
- Dockerfiles for `frontend/`, `backend/`, `engine/` + `docker-compose.yml` + Nginx SPA/API proxy config.
- `.github/workflows/ci.yml`, `.env.example`, `.gitignore`, comprehensive `README.md`.

## Phase 6: Final Verification & Feature Parity Audit
- Start PostgreSQL, Redis, Python engine, Node backend, and Vite frontend locally.
- Run end-to-end verification tests across all 24 acceptance criteria (signup, free audit, claim, billing sandbox, full audit, optimizer + fidelity, batch, competitors, schema, evaluation, collectors, monitoring, reports, cross-tenant isolation).
- Update `FEATURE_PARITY.md` with honest tested/credentials-required/incomplete statuses and commit cleanly to Git.
