import { useParams, Link } from 'react-router-dom';
import { Alert, Badge, CodeBlock, Loading, PageHeader, Provenance, ScoreCard, severityTone } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useResource } from '../../lib/useResource';

export default function AuditDetail() {
  const { id } = useParams();
  const { data, error, loading } = useResource(`/audits/${id}`);
  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;
  const audit = data?.audit;
  const result = audit?.result || {};
  const seo = result.seo || {};
  return (
    <div>
      <PageHeader
        title={audit?.url || 'Audit'}
        subtitle={`${formatDate(audit?.createdAt)} · ${result.crawl?.pages_crawled ?? 1} page(s) crawled · ${audit?.kind}`}
        actions={<><Link to={`/app/optimize?auditId=${id}`} className="btn-primary">Optimize content</Link><Link to="/app/reports" className="btn-secondary">Export report</Link></>}
        provenance="observed"
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <ScoreCard label="SEO" score={seo.score} provenance="observed" />
        <ScoreCard label="AEO" score={result.aeo?.score} provenance="heuristic" />
        <ScoreCard label="GEO" score={result.geo?.score} provenance="heuristic" />
      </div>

      {result.crawl?.bot_challenge && <div className="mt-5"><Alert kind="error">Bot challenge detected — scores are marked unverifiable.</Alert></div>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="font-semibold">Crawl evidence</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <Row label="robots.txt" value={result.crawl?.robots?.exists ? 'Found' : 'Missing'} />
            <Row label="llms.txt" value={result.crawl?.llms_txt?.exists ? 'Found' : 'Missing'} />
            <Row label="Sitemap URLs" value={String(result.crawl?.sitemap?.urls?.length ?? 0)} />
            <Row label="Pages crawled" value={String(result.crawl?.pages_crawled ?? 0)} />
          </dl>
          <h3 className="mt-5 text-sm font-semibold">AI crawler policy</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(result.geo?.ai_crawler_policy || {}).map(([k, v]) => <Badge key={k} tone={v === 'allow' ? 'ok' : 'warn'}>{k}: {String(v)}</Badge>)}
          </div>
        </div>
        <div className="card">
          <h2 className="font-semibold">Upstream 10-feature GEO breakdown</h2>
          <p className="prose-muted mt-1">From the preserved eGEOagents Analyzer. Deterministic evidence features, not live AI rankings.</p>
          <div className="mt-3 space-y-2">
            {(result.geo?.egeo_features || []).map((f: any, i: number) => (
              <div key={i} className="flex items-center justify-between rounded-lg border border-ink/10 px-3 py-2 text-xs">
                <span>{f.name || f.label || f.key}</span>
                <span className="font-semibold tabular-nums text-forest">{typeof f.score === 'number' ? f.score : (f.present ? 'yes' : '—')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card mt-6">
        <h2 className="font-semibold">Prioritized findings</h2>
        <div className="mt-3 divide-y divide-ink/10">
          {(seo.findings || []).map((f: any, i: number) => (
            <div key={i} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={severityTone(f.severity)}>{f.severity}</Badge>
                <span className="font-medium text-sm">{f.title}</span>
                <Provenance value={f.provenance || 'observed'} />
              </div>
              {f.evidence && <p className="mt-1 text-xs text-ink/60">{f.evidence}</p>}
              {f.recommendation && <p className="mt-1 text-sm text-ink/75">{f.recommendation}</p>}
            </div>
          ))}
        </div>
      </div>

      <div className="card mt-6">
        <h2 className="font-semibold">Detailed observed checks</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(seo.checks || []).map((c: any) => (
            <div key={c.id} className="rounded-lg border border-ink/10 px-3 py-2 text-xs">
              <div className="flex items-center justify-between"><span className="font-medium">{c.label || c.id}</span><Badge tone={c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'danger' : 'warn'}>{c.status}</Badge></div>
              {c.evidence && <p className="mt-1 text-ink/55">{c.evidence}</p>}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <CodeBlock title="Raw observed crawl JSON (first 6,000 chars)">{JSON.stringify(result.crawl, null, 2).slice(0, 6000)}</CodeBlock>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between border-b border-ink/5 pb-1.5"><dt className="text-ink/60">{label}</dt><dd className="font-medium">{value}</dd></div>;
}
