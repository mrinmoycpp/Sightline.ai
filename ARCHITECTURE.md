# System Architecture — Sightline

## 1. High-Level Topology

```mermaid
flowchart LR
    User["Browser / Visitor"] --> Frontend["Frontend (React + Vite + TS + Tailwind)"]
    Frontend -->|"REST JSON / HttpOnly Cookie"| Backend["Backend API (Node.js + Express + TS + Prisma)"]
    Backend --> PG[("PostgreSQL 16")]
    Backend --> Redis[("Redis 7 / BullMQ")]
    Backend -->|"Internal HTTP + X-Engine-Token"| Engine["AI & Audit Engine (Python 3.12 + FastAPI)"]
    Backend --> Razorpay["Razorpay Billing API & Webhooks"]
    Engine -->|"SSRF-Guarded HTTP(S) w/ DNS Pinning"| TargetWeb["Public Target Websites"]
    Engine -->|"Optional (when keys configured)"| LLM["OpenAI-Compatible LLM API"]
    Engine -->|"Optional (when keys configured)"| Collectors["SERP / AI Overview APIs"]
```

## 2. Service Responsibilities

### 2.1 `frontend/` — React + TypeScript + Vite + Tailwind CSS
- **Routing:** React Router v6 (`/` marketing landing, `/analyze/:id` public report, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/pricing`, `/legal/*`, `/app/*` authenticated SaaS workspace).
- **State & Fetching:** TanStack Query v5 for server state, optimistic updates, polling for async audit/batch jobs.
- **Design System:** Custom editorial intelligence tokens (light + dark themes via CSS variables & Tailwind), `Newsreader` serif headings + `Inter` sans UI + `JetBrains Mono` data/code, subtle 1px hairline borders, forest-emerald accent (`#0D6E52` light / `#34D399` dark), status badges (`pass`/`partial`/`fail`/`unverifiable`), provenance chips (`Observed`/`External`/`AI`/`Heuristic`).
- **Visualizations:** Recharts for real persisted score trends, feature breakdown bars, evaluation win-rate/rank-delta charts, collector observation timelines.
- **Zero-secret guarantee:** Only talks to `backend/` API; never holds provider keys or makes entitlement decisions solely in UI.

### 2.2 `backend/` — Node.js + Express + TypeScript + Prisma
- **Auth & Sessions:** `bcryptjs` password hashing (12 rounds), signed JWT stored in `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie (also accepts `Authorization: Bearer` for API clients), database-backed refresh/session revocation (`sessions` table), email verification & password reset tokens stored hashed (SHA-256).
- **Multi-Tenant Isolation:** Every authenticated query is scoped by `organizationId` derived strictly from verified membership (`memberships` table) — never trusting raw client-supplied tenant IDs without role verification (`owner`, `admin`, `editor`, `viewer`).
- **Entitlement Enforcement:** Server-side middleware checks `Plan` limits and monthly `UsageRecord` counters against PostgreSQL before running audits, optimizations, batch jobs, competitor scrapes, evaluations, collector runs, or white-label PDF exports.
- **Secrets Vault:** Provider API keys (`OPENAI_API_KEY`, `BRAVE_API_KEY`, `SERPBASE_API_KEY`, `SERPLY_API_KEY`, `GOANYAPI_API_KEY`, `MONID_API_KEY`, `TYPESAFE_API_KEY`) encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY`, never returned verbatim to the browser (only masked suffix + configured boolean).
- **Billing (Razorpay):** Plan catalog from DB, checkout/order/subscription creation, HMAC-SHA256 payment & webhook signature verification (raw body check), idempotent webhook event log (`webhook_events`), subscription lifecycle transitions, cancellation, failed payment handling, billing history. Supports explicit `sandbox` mode when live Razorpay keys are absent.
- **Background Jobs:** BullMQ backed by Redis when `REDIS_URL` is configured and reachable, persisting every job's lifecycle (`queued`, `running`, `completed`, `failed`, `cancelled`) and progress in PostgreSQL `background_jobs`. Includes an in-process async queue runner fallback for isolated tests or local environments where Redis isn't started (clearly surfaced in `/healthz`).
- **Public Free Audit Gateway:** Rate-limited (`express-rate-limit` + daily salted IP hash counter, no raw IP persisted), 1-hour cache on `(normalizedUrl, query)`, claim token returned so signing up seamlessly attaches the anonymous audit to the new user's organization.
- **Structured Logging & Audit Trail:** Pino-style structured JSON logger, request IDs, and `activity_logs` recording auth, billing, crawl, optimization, key changes, and workspace events.

### 2.3 `engine/` — Python 3.12 + FastAPI + E-GEO v2.5.4 Core
- **Reused/Adapted Core (`engine/egeo_core/`):** Faithfully integrates the MIT-licensed `eGEOagents` v2.5.4 modules:
  - `agents.py` (`Analyzer`, `Ranker`, `Rewriter`, `Indexer`, 10 `GEO_FEATURES`)
  - `fidelity.py` (exact invariant checker, Unicode/locale/Indian numbers, 44 EN+ES claim & urgency terms, tables, code fences, 80–160% length)
  - `sections.py` (lossless ATX splitter, Unicode combining-mark `count_words`)
  - `section_rewriter.py` (`section_rewriter_*.txt`, mock no-op)
  - `pipeline.py` (frontmatter-preserving `analyze → rank → rewrite → fidelity gate (max 1 repair) → rank → index`)
  - `geo_eval.py` & `llm_client.py` (evaluation harness, meta-optimizer, `OpenAICompatibleClient` & `MockClient`)
  - `runtimes.py` (`python` in-process, `claude-code` descriptor-only)
  - `url_audit.py` (SSRF-safe `guarded_fetch` w/ DNS pinning, bot challenge detection, 7 deterministic checks, `html_to_markdown`, non-content section skipper)
  - `workspace.py`, `substrate_lint.py`, `decide.py`, `loop.py` (deterministic workspace config validator, substrate linter, outcome ledger folding, 7/14/28d grading, priority ranking)
  - `sources.py`, `jev.py`, `judge.py`, `gaps.py` (kept with explicit `experimental` disclosure matching upstream v4 validation failure)
  - `collectors/` (`serp.py` with 5 engines, `page.py`, `ai_overview.py`, `_common.py`, fixture JSONs)
  - `prompts/` & `geo-output/schema/` templates
- **New SaaS Modules (`engine/sightline/`):**
  - `crawler.py` — SSRF-safe multi-page crawler (respects `robots.txt`, parses `sitemap.xml` / sitemap indexes, same-origin restriction, redirect revalidation, DNS pinning, byte & page limits, crawl-trap filtering, deduplicates canonical URLs, measures links, images, headings, OG tags, canonicals, indexability, duplicate titles/descriptions).
  - `seo_engine.py` — technical & on-page SEO scorer, issue prioritizer (severity × impact × effort), broken link checker (internal/external bounded sample), sitemap health report, drift diffing (`baseline` vs `current` → Critical/Warning/Info).
  - `aeo_engine.py` — question-based heading/content detector, direct-answer block evaluator, FAQ opportunity extractor, conversational intent matcher, entity/structure signals, generated FAQ & direct-answer suggestions.
  - `geo_engine.py` — combines E-GEO 10-feature `Analyzer`, AI crawler policy matrix (search vs training vs user fetchers), `llms.txt` status, E-E-A-T/authority/freshness/citation-readiness signals, transparent rubric with explicit methodology notes and veto flags.
  - `schema_studio.py` — Draft-07 validated JSON-LD builder for 11 schema types (`Organization`, `LocalBusiness`, `Product`, `Service`, `Article`, `FAQPage`, `BreadcrumbList`, `WebSite`, `SoftwareApplication`, `HowTo`, `Review`) with retired Google feature annotations.
  - `competitor_engine.py` — side-by-side multi-domain crawl & ✅/❌ subtopic coverage matrix, technical/schema/content-depth comparison, question gap brief (no fabricated traffic/rankings).
  - `report_builder.py` — generates clean print-grade PDF reports (via `reportlab`), CSV exports, JSON exports, and Markdown briefs with optional white-label organization branding.
  - `api.py` — FastAPI internal service authenticated via `X-Engine-Token` (constant-time `hmac.compare_digest`).

## 3. Data Model Overview (PostgreSQL + Prisma)
Normalized models with UUID primary keys, `createdAt`/`updatedAt`, foreign keys, tenant indexes, and cascade rules:
- **Identity & Tenancy:** `User`, `Session`, `VerificationToken`, `Organization`, `Membership`, `Invitation`, `ActivityLog`
- **Websites & Auditing:** `Website`, `AuditRun`, `CrawledPage`, `AuditFinding`, `SeoScore`, `AeoAssessment`, `GeoAssessment`, `DriftBaseline`
- **Optimization & Batch:** `OptimizationJob`, `OptimizationVersion`, `BatchJob`
- **Competitors & Schema:** `Competitor`, `CompetitorSnapshot`, `SchemaDocument`
- **Evaluation:** `EvaluationDataset`, `EvaluationRun`
- **Monitoring / Substrate:** `MonitoringWorkspace`, `MonitoringSignal`, `MonitoringObservation`, `MonitoringDecision`, `MonitoringOutcome`, `WorkspaceLogEntry`
- **Collectors & Providers:** `CollectorConfig`, `CollectorObservation`, `ProviderCredential`, `RuntimeConfig`
- **Billing & Jobs:** `Plan`, `Subscription`, `Payment`, `WebhookEvent`, `UsageRecord`, `BackgroundJob`, `Report`

## 4. Security Boundaries
- `engine/` has **no public port** in Docker Compose (only reachable on internal Docker network from `backend/` with `X-Engine-Token`).
- All external website fetches pass through `url_audit.guarded_fetch` (global IP check, IPv4-mapped IPv6 unwrapping, redirect hop revalidation, DNS-pinned sockets, 10s timeout, 2MB cap, HTML/XML/text content-type checks).
- Customer HTML/text rendered in React uses strict JSX escaping (zero `dangerouslySetInnerHTML` on scraped content).
- Fetched content passed to LLMs is delimited as untrusted data (prompt-injection boundary).
- Every mutation to a user's workspace requires authenticated membership + role check; external website publishing is never performed automatically.
