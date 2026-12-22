import { PageHeader } from '../components/ui';

export default function Legal() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <PageHeader title="Privacy, Terms & Security" subtitle="Plain-language commitments about your data, our scoring and what Sightline does not do." />
      <div className="space-y-8 text-sm leading-relaxed text-ink/80">
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">Privacy &amp; data</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>We store account details, workspace data, saved audits, findings, drafts and reports needed to provide the service.</li>
            <li>Provider API keys you add are encrypted at rest with AES-256-GCM, masked in the UI, and injected only into internal engine calls. Raw keys are never returned to your browser.</li>
            <li>Public anonymous audits are retained only with a claim token until claimed into an account.</li>
            <li>Export or delete your account from Settings. Deleting a user cascades to their sessions and tokens.</li>
          </ul>
        </section>
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">Terms of use</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Analyze only websites you own or are authorized to assess.</li>
            <li>Paid plans are billed monthly through Razorpay where enabled; entitlements activate only after server-side signature verification.</li>
            <li>Optimization drafts and JSON-LD are suggestions for your review. Sightline never publishes changes to your site.</li>
          </ul>
        </section>
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">Security controls</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>All outbound crawl fetches pass through SSRF-guarded URL normalization: private, loopback, link-local, cloud-metadata and non-HTTP(S) targets are blocked, DNS resolution is checked, redirects are re-validated, and response size, depth and timeouts are bounded.</li>
            <li>Session tokens are HttpOnly cookies with server-side hashed session records and revocation on logout.</li>
            <li>Workspace isolation is enforced on every database query via the authenticated membership; role-based access gates write operations.</li>
            <li>Razorpay webhooks require a valid HMAC over the raw body and deduplicate event IDs.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

export function Methodology() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <PageHeader title="Scoring & provenance" subtitle="What our numbers mean — and what they do not." />
      <div className="space-y-8 text-sm leading-relaxed text-ink/80">
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">Provenance labels</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li><strong>Observed crawl</strong>: computed directly from HTTP responses, HTML structure, robots.txt, llms.txt and sitemap data we actually fetched.</li>
            <li><strong>Heuristic estimate</strong>: deterministic rules over observed content (AEO/GEO readiness, subtopic overlap, drift classification). Useful for prioritization, not a prediction of search or AI visibility.</li>
            <li><strong>AI assessment</strong>: produced by a language model (Ranker / Rewriter / prompt meta-optimizer) when a provider key is configured.</li>
            <li><strong>External provider</strong>: data received from a configured collector such as a SERP API.</li>
            <li><strong>Offline mock / Fixture</strong>: clearly marked test responses used when no live credentials are configured.</li>
          </ul>
        </section>
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">What we never claim</h2>
          <p>
            Our SEO, AEO and GEO readiness scores are <strong>not</strong> real Google rankings, AI Overview citations,
            referral traffic measurements or competitor traffic estimates. When a page returns a bot challenge or cannot be
            verified, we mark it <em>unverifiable</em> instead of inventing a score.
          </p>
        </section>
        <section className="card">
          <h2 className="text-lg font-semibold text-ink">Upstream core</h2>
          <p>
            The analysis core preserves upstream <strong>eGEOagents v2.5.4</strong> (MIT), including the 10-feature Analyzer,
            Ranker, Rewriter, Indexer, fidelity verification, evaluation harness and monitoring substrate. See
            <code className="mx-1 rounded bg-ink/5 px-1.5 py-0.5">engine/UPSTREAM_LICENSE_eGEOagents.txt</code>.
          </p>
        </section>
      </div>
    </div>
  );
}
