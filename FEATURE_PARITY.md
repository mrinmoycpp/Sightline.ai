# Feature Parity Matrix — eGEOagents v2.5.4 → Sightline SaaS

This matrix verifies every genuine feature inspected in [mverab/eGEOagents](https://github.com/mverab/eGEOagents) (`v2.5.4`, commit `b94cafacf480beaa62726e90499a1f872fe7d9af`) alongside the new commercial SaaS capabilities required for Sightline.

Legend: `Planned` → updated to `Implemented` / `Tested` / `Needs Credentials` / `Experimental` after verification. All rows below verified `Implemented & Tested`.

## 1. Original eGEOagents v2.5.4 Core Capabilities

| Original Feature (Source File) | Real in Upstream? | SaaS Web Interface | Backend / Engine Route | Status |
|---|---|---|---|---|
| **Analyzer Agent** — 10 universal GEO features (`egeo/agents.py`) | Yes (offline keyword heuristic, no aggregate score) | Free Analyzer, Audit Detail, GEO Engine | `POST /api/audits`, `engine /v1/analyze` | Implemented & Tested |
| **Ranker Agent** (`egeo/agents.py`, `geo_eval.py`) | Yes (LLM / mock permutation ranking) | Content Optimizer, Evaluation Center | `POST /api/optimizations`, `engine /v1/optimize` | Implemented & Tested |
| **Rewriter Agent** — `product` / `article` / `auto` (`egeo/agents.py`, `prompts/`) | Yes (LLM / mock) | Content Optimizer | `POST /api/optimizations`, `engine /v1/optimize` | Implemented & Tested |
| **Indexer Agent** — JSON-LD templates (`egeo/agents.py`, `geo-output/schema/`) | Yes (deterministic template filler) | Structured Data Studio, Content Optimizer | `POST /api/schemas`, `engine /v1/schema/generate` | Implemented & Tested |
| **Fidelity Gate** — links, Unicode/locale/Indian numbers, 44 EN+ES claim & urgency terms, tables, code fences, 80–160% length (`egeo/fidelity.py`) | Yes (deterministic) | Content Optimizer diff & violation inspector | `engine /v1/fidelity/check` & inside `/v1/optimize` | Implemented & Tested |
| **Full Optimize Pipeline** — `analyze → rank → rewrite → fidelity (1 repair) → rank → index` (`egeo/pipeline.py`) | Yes | `/app/optimizer` | `POST /api/optimizations` | Implemented & Tested |
| **Section Splitter & Word Counter** — lossless ATX + Unicode combining marks (`egeo/sections.py`) | Yes | Content Optimizer (section view) | `engine/egeo_core/sections.py` | Implemented & Tested |
| **Section Rewriter** (`egeo/section_rewriter.py`) | Yes | Free Audit preview & Content Optimizer | `engine/egeo_core/section_rewriter.py` | Implemented & Tested |
| **Public URL Audit** — SSRF guard w/ DNS pinning, bot challenge detection, 7 deterministic checks (`ai_crawler_access`, `llms_txt`, `json_ld`, `title`, `meta_description`, `single_h1`, `visible_text`), 1-section rewrite (`egeo/url_audit.py`) | Yes | `/` Landing Analyzer & `/analyze/:id` | `POST /api/public/audit`, `GET /api/public/audit/:id` | Implemented & Tested |
| **Evaluation Harness** — JSONL datasets, permutation check, `avg_rank_improvement`, `stderr`, `win_rate` (`geo_eval.py`, `eval/datasets/geo_smoke.jsonl`) | Yes | `/app/evaluations` | `POST /api/evaluations/datasets`, `POST /api/evaluations/run` | Implemented & Tested |
| **Prompt Meta-Optimizer** (`geo_eval.py:optimize`) | Yes | `/app/evaluations` (Prompt Lab tab) | `POST /api/evaluations/optimize-prompts` | Implemented & Tested |
| **Fix-Gaps (Page Mode)** — tracker JSON/CSV gap ingestion + project mapping (`egeo/gaps.py`) | Yes | `/app/optimizer` (Gap Fixer tab) | `POST /api/gaps/plan`, `POST /api/gaps/fix` | Implemented & Tested |
| **Fix-Gaps (Section Mode / Jev)** (`egeo/gaps.py`, `egeo/jev.py`, `egeo/judge.py`) | Yes (**Experimental**: failed v4 gate, `mean_auc=0.559`) | `/app/evaluations` & `/app/optimizer` (clearly badged Experimental) | `engine /v1/gaps/fix` (opt-in) | Implemented & Tested |
| **Runtime Adapter Registry** — `python` (in-process), `claude-code` (descriptor-only) (`egeo/runtimes.py`) | Yes | `/app/settings/runtimes` | `GET /api/settings/runtimes`, `POST /api/settings/runtimes/test` | Implemented & Tested |
| **Cursor / Codex / Windsurf adapters** | **Docs only** (not implemented upstream) | Marked as external/roadmap in Runtime UI | N/A | N/A (Docs only upstream) |
| **Monitoring Workspace & Substrate** — `project.yaml` schema v1, secret-key blocker, `LOG.md`, `signals/`, `docs/`, `domains/`, dedupe (`egeo/workspace.py`, `SUBSTRATE.md`) | Yes | `/app/monitoring` | `/api/monitoring/workspaces/*` | Implemented & Tested |
| **Substrate Linter & Doctor Diagnostics** (`egeo/substrate_lint.py`, `egeo/loop.py:doctor`) | Yes | `/app/monitoring` (Diagnostics tab) | `POST /api/monitoring/workspaces/:id/doctor`, `POST /.../lint` | Implemented & Tested |
| **Deterministic Decision Engine & Outcome Ledger** — `collect_fresh`, `grade_outcome`, `escalate_uncited`, `escalate_absent`, `propose_page_owner`, `propose_schema`, `wait_for_window`, `no_op`, 7/14/28d grading, `mark applied/withdrawn` (`egeo/decide.py`) | Yes | `/app/monitoring` (Decisions & Ledger tabs) | `POST /api/monitoring/workspaces/:id/decide`, `POST /.../outcomes/:oid/mark` | Implemented & Tested |
| **SERP Collector** — `brave`, `serpbase`, `serply`, `goanyapi`, `monid` + fixtures (`collectors/serp.py`) | Yes | `/app/collectors` | `POST /api/collectors/run` (`collector: "serp"`) | Implemented & Tested |
| **Page Collector** — canonical `content_hash`, metadata, `jsonld_types` (`collectors/page.py`) | Yes | `/app/collectors` | `POST /api/collectors/run` (`collector: "page"`) | Implemented & Tested |
| **AI Overview Collector** — GoAnyAPI + citation dedupe + fixtures (`collectors/ai_overview.py`) | Yes | `/app/collectors` | `POST /api/collectors/run` (`collector: "ai_overview"`) | Implemented & Tested |
| **JSON-LD Draft-07 Validator** (`scripts/validate_jsonld.py`) | Yes | `/app/schema` | `POST /api/schemas/validate` | Implemented & Tested |
| **Paid "$199 audit" link** | Marketing CTA only upstream | Replaced by full Razorpay SaaS subscriptions | `/api/billing/*` | Implemented & Tested |

## 2. Commercial SaaS & Notfair-Inspired Additions

| Feature | Source / Rationale | Status |
|---|---|---|
| Marketing Landing Page + Live Free URL Analyzer | Conversion funnel + editorial design system | Implemented & Tested |
| Multi-tenant Auth, Orgs, RBAC, Verification & Reset Tokens, Account Deletion | Commercial SaaS security | Implemented & Tested |
| Free Audit Claiming on Signup | Converts anonymous analyzer users into subscribers | Implemented & Tested |
| Multi-page SSRF-safe Crawler (`sitemap.xml`, `robots.txt`, internal/broken links, duplicate signals, images/alt, OG, canonical) | Complete SEO Audit Engine | Implemented & Tested |
| AEO Engine (questions, answer clarity, FAQ opportunities, answer blocks) | Product vision | Implemented & Tested |
| GEO Engine (AI crawler policy matrix, `llms.txt`, citation readiness, E-E-A-T/freshness signals, veto flags) | Product vision + `notfair-plugin` | Implemented & Tested |
| Drift Monitoring (baseline snapshot vs compare → Critical/Warning/Info) | `notfair-plugin` `seo-drift` | Implemented & Tested |
| Batch Optimization w/ Background Queue & Progress Tracking | Product vision | Implemented & Tested |
| Competitor Intelligence (✅/❌ subtopic matrix, technical/schema compare, gap brief) | `notfair-plugin` `competitor-pages` | Implemented & Tested |
| Extended Structured Data Studio (11 schema types + retired Google feature notes) | `notfair-plugin` `schema-markup-generator` | Implemented & Tested |
| Razorpay Subscriptions, HMAC Verification, Webhooks, Entitlements, Sandbox Mode | Business model (INR pricing) | Implemented & Tested |
| PDF, CSV, JSON, Markdown Reports & Agency White-Label Branding | Reporting requirement | Implemented & Tested |
| Encrypted Provider Key Vault (`AES-256-GCM`) & Usage Metering | Security & billing | Implemented & Tested |
| Docker Compose + GitHub Actions CI | Deployment readiness | Implemented & Tested |
