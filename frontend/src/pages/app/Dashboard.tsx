import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Loader2, Radar } from 'lucide-react';
import { Alert, Badge, Empty, Loading, PageHeader, Provenance, ScoreCard, severityTone } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Dashboard() {
  const { data, error, loading, reload } = useResource('/dashboard');
  const { post } = useOrgApi();
  const [url, setUrl] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');

  async function runAudit(e: React.FormEvent) {
    e.preventDefault(); setRunning(true); setRunError('');
    try {
      await post('/audits/run', { url, max_pages: 1 });
      setUrl('');
      await reload();
    } catch (err: any) {
      setRunError(err.message);
    } finally { setRunning(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;
  const latest = data?.latest;
  const scores = latest?.scores;

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Observed crawl scores, prioritized findings and your plan usage."
        actions={<Link to="/analyzer" className="btn-secondary">Free single-page analyzer</Link>}
      />
      {runError && <div className="mb-5"><Alert kind="error">{runError}</Alert></div>}

      <form onSubmit={runAudit} className="card mb-6">
        <label className="label" htmlFor="dash-url">Run a new audit on your website</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input id="dash-url" className="input flex-1" placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} required />
          <button className="btn-primary" disabled={running}>
            {running ? <><Loader2 className="h-4 w-4 animate-spin" /> Crawling…</> : <>Run audit <ArrowRight className="h-4 w-4" /></>}
          </button>
        </div>
        <p className="mt-2 text-xs text-ink/55">Pages per audit and website count are enforced by your plan on the server.</p>
      </form>

      <div className="grid gap-4 sm:grid-cols-3">
        <ScoreCard label="SEO" score={scores?.seo} provenance="observed" note="Latest observed crawl" />
        <ScoreCard label="AEO" score={scores?.aeo} provenance="heuristic" note="Answer-readiness heuristic" />
        <ScoreCard label="GEO" score={scores?.geo} provenance="heuristic" note="Upstream 10-feature heuristic" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Prioritized fixes</h2>
            <Provenance value="observed" />
          </div>
          {!data?.priorities?.length ? (
            <p className="prose-muted mt-3">No verified findings yet. Run an audit to get a prioritized list backed by observed checks.</p>
          ) : (
            <div className="mt-3 divide-y divide-ink/10">
              {data.priorities.map((f: any, i: number) => (
                <div key={i} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={severityTone(f.severity)}>{f.severity}</Badge>
                    <span className="text-sm font-medium">{f.title}</span>
                    {f.priority_score !== undefined && <span className="text-xs text-ink/50">priority {Math.round(f.priority_score)}</span>}
                  </div>
                  {f.recommendation && <p className="mt-1 text-xs text-ink/70">{f.recommendation}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2 className="font-semibold">Workspace snapshot</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-ink/60">Plan</dt><dd className="font-semibold capitalize">{data?.plan}</dd></div>
            <div className="flex justify-between"><dt className="text-ink/60">Websites</dt><dd>{data?.counts?.websites ?? 0}</dd></div>
            <div className="flex justify-between"><dt className="text-ink/60">Competitors</dt><dd>{data?.counts?.competitors ?? 0}</dd></div>
            <div className="flex justify-between"><dt className="text-ink/60">Monitoring workspaces</dt><dd>{data?.counts?.monitoring ?? 0}</dd></div>
          </dl>
          <div className="mt-5 border-t border-ink/10 pt-4">
            <Link to="/app/billing" className="text-sm font-medium text-forest hover:underline">Manage plan &amp; usage →</Link>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="font-semibold">Score history</h2>
          {!data?.trend?.length ? <p className="prose-muted mt-2">Run audits over time to see score movement from observed data.</p> : (
            <div className="mt-3 divide-y divide-ink/10 text-sm">
              {data.trend.slice(-8).reverse().map((t: any) => (
                <div key={t.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{new URL(t.url).hostname}</div><div className="text-xs text-ink/50">{formatDate(t.date)}</div></div>
                  <div className="flex gap-3 tabular-nums"><span className="text-forest">SEO {t.seo ?? '—'}</span><span>AEO {t.aeo ?? '—'}</span><span>GEO {t.geo ?? '—'}</span></div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2 className="font-semibold">Recent activity</h2>
          {!data?.activity?.length ? <p className="prose-muted mt-2">Audit runs, key updates and payments will appear here.</p> : (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {data.activity.map((a: any) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <span>{a.action.replace(/_/g, ' ')}</span>
                  <span className="text-xs text-ink/50">{formatDate(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {!latest && <div className="mt-6"><Empty title="No audits yet" description="Enter a public URL above to see observed technical checks and prioritized fixes." action={<Radar className="h-6 w-6 text-forest" />} /></div>}
    </div>
  );
}
