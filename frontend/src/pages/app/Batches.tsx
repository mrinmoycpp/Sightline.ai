import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Alert, Badge, CodeBlock, Empty, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Batches() {
  const { data, error, loading, reload } = useResource('/batches');
  const { post } = useOrgApi();
  const [urls, setUrls] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setActionError('');
    try {
      const list = urls.split('\n').map((s) => s.trim()).filter(Boolean);
      await post('/batches', { urls: list });
      setUrls('');
      await reload();
    } catch (err: any) { setActionError(err.message); }
    finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div>
      <PageHeader title="Batch Jobs" subtitle="Queue crawl + fidelity-checked optimization across multiple public URLs. Progress is persisted in PostgreSQL." provenance="ai_assessment" />
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}
      <form onSubmit={submit} className="card space-y-3">
        <label className="label" htmlFor="batch-urls">URLs (one per line, max 50)</label>
        <textarea id="batch-urls" className="input font-mono text-xs" rows={5} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={'https://example.com/page-1\nhttps://example.com/page-2'} required />
        <button className="btn-primary" disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Queueing…</> : 'Queue batch'}</button>
      </form>
      <div className="mt-6 space-y-4">
        {!data?.batches?.length ? <Empty title="No batch jobs yet" description="Batch optimization requires a plan with batch credits." /> :
          data.batches.map((b: any) => (
            <div key={b.id} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">{b.type} <span className="font-mono text-xs text-ink/50">{b.id}</span></div>
                <div className="flex items-center gap-2"><Badge tone={b.status === 'completed' ? 'ok' : b.status === 'failed' ? 'danger' : 'warn'}>{b.status}</Badge><span className="text-xs text-ink/50">{formatDate(b.createdAt)}</span></div>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/10"><div className="h-full bg-forest transition" style={{ width: `${b.progress || 0}%` }} /></div>
              <p className="mt-2 text-xs text-ink/60">{b.progress || 0}% complete</p>
              {b.error && <p className="mt-2 text-xs text-red-700">{b.error}</p>}
              {b.result && <div className="mt-3"><CodeBlock title="Result">{JSON.stringify(b.result, null, 2).slice(0, 4000)}</CodeBlock></div>}
            </div>
          ))}
      </div>
    </div>
  );
}
