import { useState } from 'react';
import { Alert, Badge, CodeBlock, Loading, PageHeader, Provenance } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Collectors() {
  const meta = useResource('/collectors/meta');
  const configs = useResource('/collectors/configs');
  const observations = useResource('/collectors/observations');
  const { post, put } = useOrgApi();
  const [collector, setCollector] = useState('serp');
  const [engine, setEngine] = useState('brave');
  const [queries, setQueries] = useState('');
  const [targetDomain, setTargetDomain] = useState('');
  const [fixture, setFixture] = useState('');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setResult(null);
    try {
      const res = await post('/collectors/run', {
        collector, engine,
        queries: queries.split('\n').map((s) => s.trim()).filter(Boolean),
        target_domain: targetDomain || undefined,
        fixture: fixture || undefined,
      });
      setResult(res);
      await observations.reload();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function saveConfig() {
    setError('');
    try {
      await put(`/collectors/configs/${collector}`, {
        engine, queries: queries.split('\n').map((s) => s.trim()).filter(Boolean),
        targetDomain: targetDomain || undefined, fixtureMode: Boolean(fixture),
      });
      await configs.reload();
    } catch (err: any) { setError(err.message); }
  }

  if (meta.loading || configs.loading) return <Loading />;
  if (meta.error) return <Alert kind="error">{meta.error}</Alert>;

  return (
    <div>
      <PageHeader title="Collectors" subtitle="SERP, page and AI Overview collectors with daily budgets, provider key vault and clearly labeled fixture mode." provenance="external" />
      {error && <div className="mb-5"><Alert kind="error">{error}</Alert></div>}
      <form onSubmit={run} className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label className="label">Collector</label><select className="input" value={collector} onChange={(e) => { setCollector(e.target.value); setFixture(''); }}>
            {(meta.data?.collectors || ['serp', 'page', 'ai_overview']).map((c: string) => <option key={c}>{c}</option>)}
          </select></div>
          <div><label className="label">Provider engine</label><select className="input" value={engine} onChange={(e) => setEngine(e.target.value)}>
            {(meta.data?.engines || ['brave', 'serpbase', 'serply', 'goanyapi', 'monid']).map((c: string) => <option key={c}>{c}</option>)}
          </select></div>
          <div><label className="label">Fixture (test mode)</label>
            <select className="input" value={fixture} onChange={(e) => setFixture(e.target.value)}>
              <option value="">Live provider</option>
              {(meta.data?.fixtures?.[collector] || []).map((f: string) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">Queries (one per line)</label><textarea className="input text-sm" rows={3} value={queries} onChange={(e) => setQueries(e.target.value)} placeholder="best running shoes" /></div>
          <div><label className="label">Target domain</label><input className="input" value={targetDomain} onChange={(e) => setTargetDomain(e.target.value)} placeholder="example.com" /></div>
        </div>
        <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy}>{busy ? 'Running…' : 'Run collector'}</button><button type="button" className="btn-secondary" onClick={saveConfig}>Save configuration</button></div>
      </form>

      {result && (
        <div className="card mt-6">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Collector output</h2><Provenance value={result.mode} /></div>
          <CodeBlock title="Observations">{JSON.stringify(result.result, null, 2).slice(0, 5000)}</CodeBlock>
        </div>
      )}

      <div className="card mt-6">
        <h2 className="font-semibold">Saved configurations</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {(configs.data?.configs || []).map((c: any) => <Badge key={c.id}>{c.collector}: {c.engine} · budget {c.dailyBudget}/day</Badge>)}
        </div>
        <p className="mt-3 text-xs text-ink/55">Configured provider keys: {(configs.data?.credentialStatus || []).map((k: any) => `${k.provider.replace('_api_key', '')} (${k.masked})`).join(', ') || 'none yet'}</p>
      </div>

      <div className="card mt-6">
        <h2 className="font-semibold">Recent observations</h2>
        {!observations.data?.observations?.length ? <p className="prose-muted mt-2">No observations recorded yet.</p> : (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {observations.data.observations.slice(0, 20).map((o: any) => (
              <li key={o.id} className="flex items-center justify-between py-2">
                <span>{o.collector} · <Provenance value={o.payload?.fixture ? 'fixture' : 'external'} /> · {o.payload?.query || o.payload?.url || 'observation'}</span>
                <span className="text-xs text-ink/50">{formatDate(o.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
