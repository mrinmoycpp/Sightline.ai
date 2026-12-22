# Project Requirements — Sightline (AI SEO + AEO + GEO SaaS Platform)

> Independent commercial SaaS implementation powered in part by the MIT-licensed [eGEOagents v2.5.4](https://github.com/mverab/eGEOagents) core engine and informed by the UX, epistemic-hygiene, and safety patterns of [notfair-plugin](https://github.com/nowork-studio/notfair-plugin).

## 1. Product Vision & Business Model

**Tagline:** *Make Your Website Visible to Search Engines and AI.*
**Subheading:** *Understand how your business appears across search engines and AI-powered answer platforms. Audit, optimize and monitor your visibility from one workspace.*

**Acquisition funnel:**
```
Public Landing Page → Paste URL → Free SEO/AEO/GEO Analysis → Actionable Preview Report
→ Signup (Audit auto-claimed to Account) → Razorpay Subscription → Full Multi-Page Audit
→ AI Content Optimization & Fidelity Validation → Batch Optimization & Competitor Intelligence
→ Structured Data Studio → Evaluation Center → GEO Monitoring Loop → Exportable Reports
```

## 2. Target Users
- **Small & Mid-Size Business Owners** — nontechnical URL paste, clear prioritized fixes, copy-paste schema/rewrites.
- **Marketing Agencies** — multi-workspace client separation, white-label reports, team RBAC, bulk audits.
- **SEO / GEO Consultants** — evidence-backed audits, evaluation datasets, drift baselines, citation tracking.
- **Web Developers** — JSON-LD studio, `robots.txt` / `llms.txt` checks, technical SEO diagnostics, JSON/CSV exports.

## 3. Core Functional Requirements

### 3.1 Epistemic Hygiene & Honesty Guarantees
Every score, metric, and finding MUST declare its provenance badge:
- `observed` — directly observed via crawling, HTTP response, `robots.txt`, HTML, or JSON-LD parsing.
- `external` — obtained from a configured third-party provider (Brave, Serpbase, Serply, GoAnyAPI, Monid).
- `ai_assessment` — produced by a configured LLM provider (or explicitly marked `mock` when `GEO_EVAL_MOCK=1`).
- `heuristic` — deterministic keyword/structure signal (e.g. eGEOagents 10-feature `Analyzer`).

Strict prohibitions:
- Never fabricate search rankings, AI citations, traffic estimates, or competitor data.
- Never show an aggregate score from the offline `Analyzer` heuristic as if it predicts LLM citations.
- Distinguish AI **search crawlers** (`OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`) from **training crawlers** (`GPTBot`, `ClaudeBot`, `Google-Extended`).
- Flag check states accurately: `pass`, `partial`, `fail`, `unverifiable`, `not_applicable`.
- Flag bot challenges (Cloudflare, PerimeterX, DataDome, Incapsula) instead of scoring challenge HTML.

### 3.2 Feature Modules
1. **Public Landing Page** — hero + live URL analyzer, SEO/AEO/GEO explainer, how it works, feature tour, live interactive report preview (real sample data clearly labeled), agency benefits, configurable pricing plans, FAQ, legal pages, footer.
2. **Free Website Analyzer** — SSRF-safe crawl, `robots.txt` + `sitemap.xml` discovery, metadata, headings, canonical, indexability, links, images/alt, JSON-LD, Open Graph, readability, AEO readiness, GEO 10-feature breakdown, 7 eGEOagents deterministic checks, transparent scores with methodology breakdown, optional 1-section fidelity-checked rewrite preview, claimable into user account upon signup.
3. **Authentication & RBAC** — signup, login, logout, HttpOnly secure session cookie + Bearer fallback, email verification token flow, password reset token flow, profile update, account deletion, multi-organization/workspace support, roles (`owner`, `admin`, `editor`, `viewer`).
4. **Customer Dashboard** — persisted historical SEO/AEO/GEO score trend chart, latest audit summary, priority action list, monitoring status, competitor count, recent activity feed, plan usage meters, subscription badge.
5. **SEO Audit Engine** — single-page and multi-page audits, technical/on-page/metadata/heading/canonical/robots/sitemap/internal links/broken links/images/structured data/indexability/duplicate signals/content quality, severity × impact × effort prioritization.
6. **AEO Engine** — question-based content detection, answer clarity, concise answer blocks, FAQ opportunities, conversational intent, entity relationships, direct-answer readiness, copy-ready FAQ/answer block generation & schema suggestions.
7. **GEO Engine** — 10 universal E-GEO features (`ranking_emphasis`, `user_intent`, `competitive_diff`, `social_proof`, `narrative`, `authority`, `usps`, `urgency`, `scannable`, `factual`), AI crawler policy audit, `llms.txt` readiness, factual/citation/freshness/E-E-A-T signals, explicit external-provider gate for real AI citations.
8. **AI Content Optimizer (E-GEO Pipeline)** — analyze → rank (before) → rewrite (`product` / `article` / `auto`) → deterministic fidelity gate (links, Unicode/locale/Indian numbers, 44 EN+ES claim & urgency terms, tables, code blocks, 80–160% length, max 1 repair) → rank (after) → JSON-LD indexer; side-by-side diff, accept/reject, export Markdown/HTML. Never auto-publishes.
9. **Batch Optimization** — multi-URL selection, background job processing via queue, per-page progress tracking, priority sorting, fidelity pass/reject badges, batch export.
10. **Competitor Intelligence** — domain/URL comparison, ✅/❌ subtopic coverage matrix, technical SEO comparison, content depth/schema/freshness comparison, question opportunities, gap briefs, persisted snapshots with provenance labels.
11. **Structured Data Studio** — JSON-LD generation & Draft-07 envelope validation for `Organization`, `LocalBusiness`, `Product`, `Service`, `Article`, `FAQPage`, `BreadcrumbList`, `WebSite`, `SoftwareApplication`, `HowTo`, `Review`; notes retired Google rich-result features (`HowTo`, `Sitelinks Search Box`, `FAQ` eligibility nuance); live preview, copy, export.
12. **Evaluation Center** — JSONL evaluation dataset CRUD & import (pre-seeded with `geo_smoke.jsonl`), candidate permutation validation, baseline vs optimized evaluation (`n`, `avg_rank_improvement`, `stderr_rank_improvement`, `win_rate`), prompt meta-optimizer (`optimize-prompts`), mock/testing mode toggle clearly labeled, evaluation history & reports. Also documents experimental Jev section-mode validation results (`mean_auc=0.559`, gate failed in upstream v4).
13. **GEO Monitoring Workspace (Loop & Substrate)** — per-project isolated workspace backed by PostgreSQL + substrate export matching `SUBSTRATE.md` (`LOG.md`, `signals/`, `docs/`, `domains/`, `data/outcomes/ledger.jsonl`), project configuration with strict schema v1 validation & secret-key blocking, signal deduplication (`frequency` + append-only `timeline`), deterministic `decide` action ranking (`collect_fresh`, `grade_outcome`, `escalate_uncited`, `escalate_absent`, `propose_page_owner`, `propose_schema`, `wait_for_window`, `no_op`), `mark applied/withdrawn`, 7/14/28-day outcome grading, budget controls, dry-run mode, `substrate_lint`, `doctor` diagnostics, drift baseline/compare snapshots.
14. **Data Collectors** — UI & API for all 3 genuine eGEOagents collectors: `serp` (`brave`, `serpbase`, `serply`, `goanyapi`, `monid`), `page`, and `ai_overview` (`goanyapi`). Query management, fixture/mock testing mode, credential status (never returning secret values), daily budgets, raw JSONL observation history, error reporting.
15. **Runtime Management** — inspect `python` (in-process) and `claude-code` (descriptor-only, non-in-process), configure AI base URL/model/temperature/extra body, connectivity test, diagnostics.
16. **Reports & Exports** — downloadable PDF (generated cleanly server-side via ReportLab/PDF engine), CSV, JSON, and Markdown reports for audits, optimizations, competitors, evaluations, and monitoring; white-label org branding on Agency plan.
17. **Settings & Billing** — profile, workspace/team/invites, websites, AI model config, encrypted provider API keys, collector config, runtime settings, usage quotas, Razorpay subscription checkout/verification/webhooks/cancel/plan change/billing history, security audit log.

## 4. Subscription Plans (Configurable via DB)
| Feature | Free | Starter (₹1,999/mo) | Pro (₹4,999/mo) | Agency (₹12,999/mo) |
|---|---:|---:|---:|---:|
| Websites | 1 | 3 | 15 | Unlimited (100) |
| Crawl Depth / Audit | 1 page (preview) | 15 pages | 75 pages | 250 pages |
| Full Audits / mo | 3 | 25 | 100 | 500 |
| Optimization Credits / mo | 0 (1 preview) | 30 | 150 | 600 |
| Batch Optimization | — | — | Yes | Yes |
| Competitor Tracking | — | 2 competitors | 10 / site | 25 / site |
| Structured Data Studio | Basic preview | Full | Full | Full |
| Evaluation Center | — | Mock only | Full | Full |
| Monitoring Loop & Collectors | — | Basic | Full | Full |
| White-Label PDF Reports | — | Standard PDF | Standard PDF | White-Label PDF |
| Team Members / Workspaces | 1 / 1 | 2 / 1 | 5 / 3 | 25 / 20 |

Prices are seed defaults stored in the `plans` table and never hardcoded in frontend logic or entitlement checks.
