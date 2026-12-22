import { useState } from 'react';
import { Alert, Badge, Empty, Loading, PageHeader, Provenance } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Competitors() {
  const { data, error, loading, reload } = useResource('/competitors');
  const { post, del } = useOrgApi();
  const [url, setUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [result, setResult] = useState<any>(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault(); setActionError('');
    try { await post('/competitors', { url }); setUrl(''); await reload(); }
    catch (err: any) { setActionError(err.message); }
  }

  async function compare() {
    setBusy(true); setActionError('');
    try {
      const res = await post('/competitors/compare', { targetUrl });
      setResult(res.result);
      await reload();
    } catch (err: any) { setActionError(err.message); }
    finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;
  const competitors = data?.competitors || [];

  return (
    <div>
      <PageHeader title="Competitor Intelligence" subtitle="Observed side-by-side crawls of your target and competitor domains. Subtopic overlap is deterministic term matching, not traffic or ranking data." provenance="heuristic" />
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={add} className="card space-y-3">
          <h2 className="font-semibold">Add competitor domain</h2>
          <div className="flex gap-2"><input className="input flex-1" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://competitor.com" required /><button className="btn-primary">Add</button></div>
          {competitors.length === 0 ? <p className="text-xs text-ink/55">Requires a paid plan with competitor slots.</p> : (
            <ul className="divide-y divide-ink/10 text-sm">
              {competitors.map((c: any) => (
                <li key={c.id} className="flex items-center justify-between py-2">
                  <span>{c.domain}</span>
                  <button className="text-xs text-red-700 hover:underline" onClick={async () => { await del(`/competitors/${c.id}`); await reload(); }}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </form>
        <div className="card space-y-3">
          <h2 className="font-semibold">Compare domains</h2>
          <label className="label" htmlFor="target">Your target URL</label>
          <input id="target" className="input" value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} placeholder="https://yoursite.com" required />
          <button className="btn-primary" disabled={busy || !competitors.length} onClick={compare}>{busy ? 'Crawling…' : 'Run comparison'}</button>
          <p className="text-xs text-ink/55">Latest snapshot: {competitors[0]?.snapshots?.[0] ? formatDate(competitors[0].snapshots[0].createdAt) : 'none'}</p>
        </div>
      </div>

      {result && (
        <div className="mt-6 space-y-6">
          <div className="card">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Domain comparison</h2><Provenance value="observed_crawl + heuristic_subtopic_overlap" /></div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ink/10 text-xs uppercase text-ink/50"><tr><th className="py-2 pr-4">Domain</th><th>SEO</th><th>AEO</th><th>GEO</th></tr></thead>
                <tbody className="divide-y divide-ink/10">
                  {(result.domains || []).map((d: any, i: number) => (
                    <tr key={i}><td className="py-2 pr-4 font-medium">{d.url} <Badge>{d.role}</Badge></td><td>{d.scores?.seo ?? '—'}</td><td>{d.scores?.aeo ?? '—'}</td><td>{d.scores?.geo ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <h2 className="font-semibold">Subtopic coverage gaps</h2>
            <p className="prose-muted mt-1">Deterministic term overlap. Verify each topic against the observed source page before writing.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(result.subtopic_matrix || []).filter((r: any) => r.gap_for_target).slice(0, 30).map((r: any) => <Badge key={r.term} tone="warn">{r.term}</Badge>)}
            </div>
          </div>
          <div className="card">
            <h2 className="font-semibold">Question opportunities</h2>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {(result.question_opportunities || []).map((q: any, i: number) => <li key={i}>{q.question} <span className="text-xs text-ink/50">(observed on {q.observed_on})</span></li>)}
            </ul>
          </div>
        </div>
      )}
      {!result && competitors.length === 0 && <div className="mt-6"><Empty title="No comparison yet" description="Add a competitor domain and run a side-by-side observed crawl." /></div>}
    </div>
  );
}
