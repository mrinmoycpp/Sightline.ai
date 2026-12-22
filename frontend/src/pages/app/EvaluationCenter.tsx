import { useState } from 'react';
import { Alert, CodeBlock, Loading, PageHeader, Provenance } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function EvaluationCenter() {
  const datasets = useResource('/evaluations/datasets');
  const history = useResource('/evaluations/history');
  const { post } = useOrgApi();
  const [dataset, setDataset] = useState('geo_smoke.jsonl');
  const [limit, setLimit] = useState(2);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true); setError(''); setResult(null);
    try { const res = await post('/evaluations/run', { dataset, limit }); setResult(res.result); await history.reload(); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault(); setError('');
    try { await post('/evaluations/datasets', { name, content }); setName(''); setContent(''); await datasets.reload(); }
    catch (err: any) { setError(err.message); }
  }

  async function optimizePrompts() {
    setBusy(true); setError('');
    try { const res = await post('/evaluations/optimize-prompts', { dataset, iters: 1 }); setResult(res.result); await history.reload(); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (datasets.loading || history.loading) return <Loading />;
  return (
    <div>
      <PageHeader title="Evaluation Center" subtitle="Run deterministic evaluation datasets through the upstream Ranker/Rewriter harness and review prompt optimization results." provenance="ai_assessment" />
      {error && <div className="mb-5"><Alert kind="error">{error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={upload} className="card space-y-3">
          <h2 className="font-semibold">Import JSONL dataset</h2>
          <div><label className="label">Dataset name (.jsonl)</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="my_dataset.jsonl" required /></div>
          <div><label className="label">JSONL content (one JSON object per line)</label><textarea className="input font-mono text-xs" rows={5} value={content} onChange={(e) => setContent(e.target.value)} placeholder='{"query":"q","candidates":[{"id":"a","title":"A","description":"desc"}]}' required /></div>
          <button className="btn-secondary">Import</button>
        </form>
        <div className="card space-y-3">
          <h2 className="font-semibold">Run evaluation</h2>
          <div><label className="label">Dataset</label><select className="input" value={dataset} onChange={(e) => setDataset(e.target.value)}>
            {(datasets.data?.datasets || []).map((d: any) => <option key={d.name} value={d.name}>{d.name}</option>)}
          </select></div>
          <div><label className="label">Row limit</label><input className="input" type="number" min={1} max={100} value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></div>
          <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy} onClick={run}>{busy ? 'Running…' : 'Run evaluation'}</button><button className="btn-secondary" disabled={busy} onClick={optimizePrompts}>Optimize prompts</button></div>
          <p className="text-xs text-ink/55">Without OPENAI_API_KEY the engine uses clearly labeled offline mock mode. Live models require a configured key.</p>
        </div>
      </div>

      {result && (
        <div className="card mt-6">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Latest result</h2><Provenance value={result.provenance} /></div>
          <CodeBlock title="Metrics">{JSON.stringify(result, null, 2).slice(0, 6000)}</CodeBlock>
        </div>
      )}

      <div className="card mt-6">
        <h2 className="font-semibold">Run history</h2>
        {!history.data?.runs?.length ? <p className="prose-muted mt-2">No evaluation runs yet.</p> : (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {history.data.runs.map((r: any) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span>{r.kind} · {r.datasetName} <Provenance value={r.mode} /></span>
                <span className="text-xs text-ink/50">{formatDate(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
