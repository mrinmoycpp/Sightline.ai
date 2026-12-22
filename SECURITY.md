# Security Architecture & Threat Controls — Sightline

## 1. SSRF & Web Crawling Protections
Because Sightline accepts arbitrary customer URLs, every outbound fetch (single-page audit, multi-page crawl, broken-link check, competitor crawl, `page` collector) goes through `egeo_core.url_audit.guarded_fetch`:
- **Scheme & Port Restriction:** Only `http` and `https` on ports `80` and `443`. Userinfo credentials (`user:pass@host`) rejected.
- **URL Validation:** Max length 2,048 chars, IDNA host normalization, rejects IP literals and malformed URLs.
- **DNS Resolution & IP Filtering:** Resolves all A/AAAA records; unwraps IPv4-mapped IPv6 (`::ffff:x.x.x.x`); rejects loopback, private (RFC 1918 / ULA), link-local (`169.254.0.0/16` incl. cloud metadata `169.254.169.254`), multicast, reserved, unspecified, and CGNAT ranges.
- **DNS Rebinding Mitigation:** Connects directly to the already-vetted IP address via `_PinnedHTTPConnection` / `_PinnedHTTPSConnection` while keeping the original `Host` header and TLS SNI hostname.
- **Redirect Revalidation:** Max 5 hops; every redirect `Location` is re-normalized and re-validated against the IP guard before fetching.
- **Resource Limits:** 10s per-request timeout, 2 MB max response body, explicit `text/html` / `application/xhtml+xml` / `text/plain` / `application/xml` content-type gating, crawl depth & max-page caps, same-origin enforcement during multi-page crawls, query-string crawl-trap normalization.

## 2. Authentication, Sessions & Tenant Isolation
- **Passwords:** Hashed with `bcryptjs` (cost factor 12). Never logged or returned.
- **Sessions:** Cryptographically signed JWTs in `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies + DB-persisted session records (`sessions` table) enabling immediate revocation on logout, password reset, or account deletion.
- **Email Verification & Password Reset:** Random 32-byte tokens stored SHA-256 hashed with strict expiry; single-use.
- **RBAC & Multi-Tenancy:** Every `/api/*` resource route validates membership in the target `organizationId` and checks role permissions (`owner` > `admin` > `editor` > `viewer`). Cross-tenant IDs always return `404` or `403`. Tested explicitly by automated cross-tenant isolation tests.
- **Privacy (Public Audits):** Raw visitor IPs are never stored in the DB; daily salted SHA-256 hashes enforce the per-IP daily quota.

## 3. Secrets & Provider API Keys
- Provider API keys stored per-organization in `provider_credentials` are encrypted using **AES-256-GCM** with a random 12-byte IV and authentication tag (`ENCRYPTION_KEY` from environment).
- Keys are **never** returned to the frontend — APIs expose only `{ provider, configured: true, last4: "••••abcd", updatedAt }`.
- Internal `backend → engine` calls require `X-Engine-Token` compared with constant-time equality (`hmac.compare_digest`). `engine` binds internally and has no published host port in Docker Compose.
- `workspace.validate_project_config` blocks accidental credential keys (`api_key`, `secret`, `token`, `password`, `credential`, `private_key`, `oauth`) in `project.yaml` without echoing their values.

## 4. Payment & Webhook Security
- Razorpay Checkout signatures verified with HMAC-SHA256 (`order_id|payment_id` or `payment_id|subscription_id`) using `crypto.timingSafeEqual`.
- Razorpay webhook payloads verified against the **raw request body** and `X-Razorpay-Signature` header using `RAZORPAY_WEBHOOK_SECRET`.
- Duplicate webhook deliveries are ignored idempotently via `webhook_events.eventId`.
- Plan entitlements are strictly verified in backend middleware against persisted `subscriptions` + `plans` + `usage_records`.

## 5. Prompt Injection, XSS & Safe AI Rewrites
- All fetched HTML, SERP results, and competitor pages are treated strictly as **untrusted data**, never instructions.
- React UI renders third-party strings exclusively via escaped JSX text nodes (`dangerouslySetInnerHTML` forbidden on crawled content).
- Rewritten copy passes `egeo_core.fidelity.check_fidelity` (blocks dropped/added links, altered numbers, added promotional/urgency claim terms, changed code blocks, shrunk tables, excessive length drift).
- Sightline **never** executes customer scripts and **never** auto-publishes edits to external websites.

## 6. Hardening & Operational Security
- `helmet` security headers, strict CORS allowlist from `ALLOWED_ORIGINS`, request-body size limits, `express-rate-limit` on auth and public audit routes, parameterized Prisma queries (no raw SQL interpolation), Zod input validation on every endpoint, structured audit logging (`activity_logs`).
- Known limitation: in sandbox/local mode without `ENCRYPTION_KEY` configured, the backend logs a loud startup warning and refuses to run in `NODE_ENV=production` without strong `JWT_SECRET`, `ENCRYPTION_KEY`, and `ENGINE_AUTH_TOKEN`.
