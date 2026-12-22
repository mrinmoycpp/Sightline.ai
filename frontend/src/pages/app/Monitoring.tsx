import { useState } from 'react';
import { Alert, Badge, CodeBlock, Loading, PageHeader, Provenance } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Monitoring() {
  const { data, error, loading, reload } = useResource('/monitoring/workspaces');
  const { get, post, del } = useOrgApi();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  async function create(e: React.FormEvent) {
    e.preventDefault(); setErrorMsg('');
    try { await post('/monitoring/workspaces', { name }); setName(''); await reload(); }
    catch (err: any) { setErrorMsg(err.message); }
  }

  async function open(id: string) {
    setSelected(id); setErrorMsg('');
    try { setDetail(await get(`/monitoring/workspaces/${id}`)); }
    catch (err: any) { setErrorMsg(err.message); }
  }

  async function action(id: string, path: string, body: any = {}) {
    setErrorMsg('');
    try {
      const url = `/monitoring/workspaces/${id}/${path}`;
      setStatus(path === 'ledger' || path === 'timeline' ? await get(url) : await post(url, body));
      await open(id);
    } catch (err: any) { setErrorMsg(err.message); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div>
      <PageHeader title="GEO Monitoring" subtitle="Upstream monitoring substrate: workspace bootstrap, doctor checks, deduplicated signals, decisions and outcome ledger." provenance="observed" />
      {errorMsg && <div className="mb-5"><Alert kind="error">{errorMsg}</Alert></div>}
      <form onSubmit={create} className="card mb-6 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><label className="label" htmlFor="ws-name">New monitoring workspace</label><input id="ws-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Brand visibility watch" required /></div>
        <button className="btn-primary">Create workspace</button>
      </form>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card lg:col-span-1">
          <h2 className="font-semibold">Workspaces</h2>
          {!data?.workspaces?.length ? <p className="prose-muted mt-2">No monitoring workspaces. Requires a paid plan.</p> : (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {data.workspaces.map((w: any) => (
                <li key={w.id} className="py-2"><button className={`text-left font-medium hover:text-forest ${selected === w.id ? 'text-forest' : ''}`} onClick={() => open(w.id)}>{w.name}</button>
                  <div className="text-xs text-ink/50">{formatDate(w.createdAt)} · {w._count?.signals ?? 0} signals</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card lg:col-span-2">
          {!selected ? <p className="prose-muted">Select a workspace to inspect signals, run doctor checks and manage decisions.</p> : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary text-xs" onClick={() => action(selected, 'doctor')}>Run doctor</button>
                <button className="btn-secondary text-xs" onClick={() => action(selected, 'decide', { dry_run: true })}>Dry-run decision</button>
                <button className="btn-secondary text-xs" onClick={() => action(selected, 'ledger')}>View ledger</button>
                <button className="btn-secondary text-xs" onClick={() => action(selected, 'timeline')}>Timeline</button>
                <button className="btn-secondary text-xs" onClick={async () => { await del(`/monitoring/workspaces/${selected}`); setSelected(null); setDetail(null); await reload(); }}>Delete</button>
              </div>
              {status && <CodeBlock title="Action result">{JSON.stringify(status, null, 2).slice(0, 5000)}</CodeBlock>}
              {detail && (
                <div className="space-y-3 text-sm">
                  <div className="flex items-center gap-2"><Badge>Signals</Badge> {detail.signals?.length ?? 0} <Badge>Decisions</Badge> {detail.decisions?.length ?? 0} <Badge>Outcomes</Badge> {detail.outcomes?.length ?? 0} <Provenance value="observed" /></div>
                  {(detail.signals || []).slice(0, 6).map((s: any) => (
                    <div key={s.id} className="rounded-lg border border-ink/10 px-3 py-2 text-xs">
                      <span className="font-mono text-ink/50">{s.fingerprint.slice(0, 12)}</span> · {formatDate(s.createdAt)}
                      <pre className="mt-1 overflow-x-auto text-ink/70">{JSON.stringify(s.payload)}</pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
