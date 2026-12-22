import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Empty, Loading, PageHeader, Provenance, severityTone } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Audits() {
  const { data, error, loading, reload } = useResource('/audits');
  const { post } = useOrgApi();
  const navigate = useNavigate();
  const [url, setUrl] = useState('');
  const [maxPages, setMaxPages] = useState(1);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function run(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setActionError('');
    try {
      const res = await post('/audits/run', { url, max_pages: maxPages });
      setUrl('');
      await reload();
      navigate(`/app/audits/${res.audit.id}`);
    } catch (err: any) { setActionError(err.message); }
    finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div>
      <PageHeader title="Audits & Drift" subtitle="SSRF-safe crawls with observed SEO checks, heuristic AEO/GEO readiness and drift baselines." provenance="observed" />
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}
      <form onSubmit={run} className="card mb-6">
        <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
          <div><label className="label" htmlFor="audit-url">Website URL</label><input id="audit-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" required /></div>
          <div><label className="label" htmlFor="pages">Max pages</label><input id="pages" className="input" type="number" min={1} max={250} value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} /></div>
          <div className="flex items-end"><button className="btn-primary w-full" disabled={busy}>{busy ? 'Running…' : 'Run audit'}</button></div>
        </div>
        <p className="mt-2 text-xs text-ink/55">Deeper crawls and additional websites require the matching plan. Bot-challenged pages are marked unverifiable.</p>
      </form>

      {!data?.audits?.length ? <Empty title="No saved audits" description="Run your first audit above to store observed findings and track drift." /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ink/10 text-xs uppercase tracking-wider text-ink/50">
              <tr><th className="py-3 pr-4">URL</th><th className="py-3 pr-4">Date</th><th className="py-3 pr-4">SEO</th><th className="py-3 pr-4">AEO</th><th className="py-3 pr-4">GEO</th><th className="py-3 pr-4">Kind</th><th className="py-3">Open</th></tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {data.audits.map((a: any) => (
                <tr key={a.id} className="hover:bg-paper">
                  <td className="py-3 pr-4 font-medium">{a.url}</td>
                  <td className="py-3 pr-4 text-ink/60">{formatDate(a.createdAt)}</td>
                  <td className="py-3 pr-4 tabular-nums">{a.scores?.seo ?? '—'}</td>
                  <td className="py-3 pr-4 tabular-nums">{a.scores?.aeo ?? '—'}</td>
                  <td className="py-3 pr-4 tabular-nums">{a.scores?.geo ?? '—'}</td>
                  <td className="py-3 pr-4"><Badge>{a.kind}</Badge></td>
                  <td className="py-3"><Link to={`/app/audits/${a.id}`} className="font-medium text-forest hover:underline">Details →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-6"><DriftPanel /></div>
    </div>
  );
}

function DriftPanel() {
  const { data } = useResource('/audits?limit=50');
  const { post } = useOrgApi();
  const [baselineId, setBaselineId] = useState('');
  const [currentId, setCurrentId] = useState('');
  const [drift, setDrift] = useState<any>(null);
  const [error, setError] = useState('');
  const audits = data?.audits || [];

  async function setBaseline() {
    if (!currentId) return;
    setError('');
    try {
      const res = await post(`/audits/${currentId}/baseline`);
      setBaselineId(res.baseline.id);
    } catch (err: any) { setError(err.message); }
  }

  async function compare() {
    if (!baselineId || !currentId) return;
    setError('');
    try {
      const res = await post('/audits/compare', { baselineId, currentId });
      setDrift(res.drift);
    } catch (err: any) { setError(err.message); }
  }

  return (
    <div className="card">
      <h2 className="font-semibold">Baseline &amp; drift comparison</h2>
      <p className="prose-muted mt-1">Classify changes between a saved baseline snapshot and a newer audit.</p>
      {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div><label className="label">Newer audit</label><select className="input" value={currentId} onChange={(e) => setCurrentId(e.target.value)}><option value="">Select audit…</option>{audits.map((a: any) => <option key={a.id} value={a.id}>{a.url} · {formatDate(a.createdAt)}</option>)}</select></div>
        <div><label className="label">Baseline ID</label><input className="input" value={baselineId} onChange={(e) => setBaselineId(e.target.value)} placeholder="Created baseline ID" /></div>
        <div className="flex items-end gap-2"><button className="btn-secondary" onClick={setBaseline} disabled={!currentId}>Save as baseline</button><button className="btn-primary" onClick={compare} disabled={!baselineId || !currentId}>Compare</button></div>
      </div>
      {drift && (
        <div className="mt-5">
          <Provenance value="heuristic" />
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            {Object.entries(drift.counts || {}).map(([k, v]) => <Badge key={k} tone={severityTone(k)}>{k}: {String(v)}</Badge>)}
          </div>
          <div className="mt-3 divide-y divide-ink/10 text-sm">
            {(drift.changes || []).map((c: any, i: number) => (
              <div key={i} className="py-2"><Badge tone={severityTone(c.severity)}>{c.type}</Badge> <span className="ml-2">{c.title || c.detail || JSON.stringify(c)}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
