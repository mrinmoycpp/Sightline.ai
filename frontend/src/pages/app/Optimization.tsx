import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Alert, Badge, CodeBlock, Empty, PageHeader, Provenance, ScoreCard } from '../../components/ui';
import { useOrgApi } from '../../lib/useResource';

export default function Optimization() {
  const [params] = useSearchParams();
  const [content, setContent] = useState('');
  const [query, setQuery] = useState('');
  const [schemaType, setSchemaType] = useState('Article');
  const [allowLossy, setAllowLossy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const { get, post } = useOrgApi();

  useEffect(() => {
    const auditId = params.get('auditId');
    if (!auditId) return;
    get(`/audits/${auditId}`).then((data) => {
      const page = data.audit?.result?.crawl?.pages?.[0];
      if (page) {
        setContent(`---\ntitle: ${(page.title || 'Untitled').replace(/:/g, ' - ')}\ndescription: ${(page.meta_description || '').replace(/:/g, ' - ')}\n---\n\n# ${page.title || 'Untitled'}\n\n${page.markdown || ''}`);
      }
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('auditId')]);

  async function run(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setResult(null); setJob(null);
    try {
      const res = await post('/optimizations', {
        content, query: query || undefined, schema_type: schemaType, allow_lossy: allowLossy,
      });
      setJob(res.job); setResult(res.result);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function decide(decision: 'accepted' | 'rejected') {
    if (!job) return;
    const res = await post(`/optimizations/${job.id}/decision`, { decision });
    setJob(res.job);
  }

  return (
    <div>
      <PageHeader
        title="Content Optimization"
        subtitle="Upstream Ranker → Rewriter → Indexer with fidelity checks. Drafts are never auto-published."
        provenance="ai_assessment"
      />
      {error && <div className="mb-5"><Alert kind="error">{error}</Alert></div>}
      <form onSubmit={run} className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label className="label" htmlFor="query">Target query (optional)</label><input id="query" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="best running shoes" /></div>
          <div><label className="label" htmlFor="schema">JSON-LD type</label>
            <select id="schema" className="input" value={schemaType} onChange={(e) => setSchemaType(e.target.value)}>
              {['Article', 'Product', 'Organization', 'LocalBusiness', 'Service', 'FAQPage', 'BreadcrumbList', 'WebSite', 'SoftwareApplication', 'HowTo', 'Review'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="flex items-end pb-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowLossy} onChange={(e) => setAllowLossy(e.target.checked)} /> Allow lossy rewrite</label></div>
        </div>
        <div>
          <label className="label" htmlFor="content">Markdown content with YAML frontmatter</label>
          <textarea id="content" className="input font-mono text-xs" rows={12} value={content} onChange={(e) => setContent(e.target.value)} required minLength={40}
            placeholder={'---\ntitle: Best Running Shoes\ndescription: Durable running shoes for daily training with 12mm drop and 280g weight.\n---\n\n# Best Running Shoes\n\nThese durable running shoes are built for daily training...'} />
        </div>
        <p className="text-xs text-ink/55">Fidelity verification checks that facts, URLs, numbers and named entities are preserved before a rewrite is accepted.</p>
        <button className="btn-primary" disabled={busy || content.length < 40}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Optimizing…</> : 'Generate reviewable draft'}</button>
      </form>

      {!result && !busy && <div className="mt-6"><Empty title="No draft generated yet" description="Paste a page with frontmatter above and run the fidelity-checked optimization pipeline." /></div>}

      {result && (
        <div className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <ScoreCard label="Rank before" score={result.rank_before} provenance={result.ranker_provenance} />
            <ScoreCard label="Rank after (assessment)" score={result.rank_after} provenance={result.ranker_provenance} note="Model assessment on the evaluation harness, not a live SERP position" />
            <div className="card">
              <div className="label">Fidelity</div>
              <div className="mt-3"><Badge tone={result.fidelity?.status === 'rejected' ? 'danger' : 'ok'}>{result.fidelity?.status || 'unknown'}</Badge></div>
              <p className="mt-2 text-xs text-ink/60">{result.fidelity?.violations?.length ? result.fidelity.violations.join('; ') : 'No fact or URL violations detected.'}</p>
            </div>
          </div>
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="font-semibold">Draft result</h2><p className="prose-muted mt-1">Manual review required. Nothing has been published to your site.</p></div>
              {job && <div className="flex gap-2">
                <button className="btn-secondary text-sm" onClick={() => decide('rejected')}>Reject</button>
                <button className="btn-primary text-sm" onClick={() => decide('accepted')}>Accept draft</button>
              </div>}
            </div>
            {job?.decision && <p className="mt-3 text-xs font-medium text-forest">Decision recorded: {job.decision}</p>}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div><div className="label">Rewritten title</div><p className="text-sm">{result.rewritten_title || '—'}</p><div className="label mt-4">Rewritten description</div><p className="text-sm">{result.rewritten_description || '—'}</p></div>
              <div><Provenance value={result.ranker_provenance} /><div className="mt-2 text-xs text-ink/60">Signals: {JSON.stringify(result.signals || {})}</div></div>
            </div>
          </div>
          {result.optimized_markdown && <CodeBlock title="Optimized Markdown">{result.optimized_markdown}</CodeBlock>}
          {result.schema_json && <CodeBlock title="Generated JSON-LD">{JSON.stringify(result.schema_json, null, 2)}</CodeBlock>}
        </div>
      )}
    </div>
  );
}
