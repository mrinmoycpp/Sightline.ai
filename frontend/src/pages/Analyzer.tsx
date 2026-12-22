import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, Loader2, ShieldCheck } from 'lucide-react';
import { api, post } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Alert, Badge, PageHeader, Provenance, ScoreCard, severityTone } from '../components/ui';

interface FreeReport {
  id: string;
  claimToken: string;
  url: string;
  domain: string;
  scores: { seo: number | null; aeo: number | null; geo: number | null; provenance?: Record<string, string> };
  report: any;
}

export default function Analyzer() {
  const { user } = useAuth();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FreeReport | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimMessage, setClaimMessage] = useState('');

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(''); setResult(null); setClaimMessage('');
    try {
      const data = await post<FreeReport>('/public/audit', { url: url.trim() });
      setResult(data);
    } catch (err: any) {
      setError(err.message || 'Unable to analyze this URL.');
    } finally {
      setLoading(false);
    }
  }

  async function claim() {
    if (!result) return;
    setClaiming(true); setClaimMessage('');
    try {
      const data = await post('/public/audit/claim', { claimToken: result.claimToken });
      setClaimMessage(`Saved to your workspace (audit ${data.auditId}).`);
      setResult({ ...result, claimToken: '' });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setClaiming(false);
    }
  }

  async function download(format: 'pdf' | 'md' | 'csv' | 'json') {
    if (!result) return;
    const payload = {
      title: `Free Sightline Report — ${result.url}`,
      notes: ['Single-page observed crawl report. Not live rankings or AI citations.'],
      sections: [
        { title: 'Scores', rows: [
          { dimension: 'SEO', score: result.scores.seo, provenance: 'observed' },
          { dimension: 'AEO', score: result.scores.aeo, provenance: 'heuristic' },
          { dimension: 'GEO', score: result.scores.geo, provenance: 'heuristic' },
        ] },
        { title: 'Prioritized Findings', rows: (result.report.seo?.findings || []).map((f: any) => ({
          severity: f.severity, title: f.title, recommendation: f.recommendation, evidence: f.evidence,
        })) },
      ],
    };
    const data = await api<{ content_base64: string }>('/reports/generate', {
      method: 'POST',
      body: { fmt: format, report: payload },
    });
    const binary = atob(data.content_base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: format === 'pdf' ? 'application/pdf' : 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sightline-free-report.${format}`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const report = result?.report;
  const findings = report?.seo?.findings || [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader
        title="Free URL Analyzer"
        subtitle="One public page, one SSRF-guarded crawl, transparent SEO / AEO / GEO readiness scores. No sign-up required."
        provenance="observed"
      />
      <form onSubmit={run} className="card">
        <label className="label" htmlFor="url">Website URL</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="url" className="input flex-1" type="text" value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com" required
            autoComplete="url"
          />
          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Analyzing…</> : <>Analyze page <ArrowRight className="h-4 w-4" /></>}
          </button>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-ink/55">
          <ShieldCheck className="h-3.5 w-3.5 text-forest" />
          Private IPs, localhost, cloud metadata and unsafe redirects are blocked. Public HTTP(S) sites only.
        </p>
      </form>

      {error && <div className="mt-5"><Alert kind="error">{error}</Alert></div>}
      {claimMessage && <div className="mt-5"><Alert kind="success">{claimMessage} <Link to="/app" className="underline">Open dashboard</Link></Alert></div>}

      {result && (
        <div className="mt-8 space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Report for {result.domain}</h2>
              <p className="text-xs text-ink/55">{result.url} · single observed page</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['pdf', 'md', 'csv', 'json'] as const).map((f) => (
                <button key={f} className="btn-secondary text-xs" onClick={() => download(f)}>
                  <Download className="h-3.5 w-3.5" /> {f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <ScoreCard label="SEO" score={result.scores.seo} provenance="observed" note="Technical checks on observed HTML & HTTP responses" />
            <ScoreCard label="AEO" score={result.scores.aeo} provenance="heuristic" note="Answer-readiness heuristic, not a live AI answer rate" />
            <ScoreCard label="GEO" score={result.scores.geo} provenance="heuristic" note="Upstream 10-feature analyzer + AI crawler policy; not real AI citations" />
          </div>

          {report?.crawl?.bot_challenge && (
            <Alert kind="error">
              This page returned a bot challenge / verification wall. Scores are marked unverifiable rather than guessed.
            </Alert>
          )}

          <div className="card">
            <h3 className="font-semibold">Prioritized findings ({findings.length})</h3>
            <p className="prose-muted mt-1">Each finding links to an observed check. Fix highest priority first.</p>
            {findings.length === 0 ? (
              <p className="mt-4 text-sm text-ink/60">No rule-based findings for this page.</p>
            ) : (
              <div className="mt-4 divide-y divide-ink/10">
                {findings.map((f: any, i: number) => (
                  <div key={`${f.code}-${i}`} className="py-3">
                    <div className="flex items-center gap-2">
                      <Badge tone={severityTone(f.severity)}>{f.severity || 'info'}</Badge>
                      <span className="font-medium text-sm">{f.title}</span>
                      <Provenance value={f.provenance || 'observed'} />
                    </div>
                    {f.evidence && <p className="mt-1 text-xs text-ink/60">{f.evidence}</p>}
                    {f.recommendation && <p className="mt-1 text-sm text-ink/75">Fix: {f.recommendation}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h3 className="font-semibold">Observed checks</h3>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(report?.seo?.checks || []).map((c: any) => (
                <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-ink/10 px-3 py-2 text-xs">
                  <div><div className="font-medium">{c.label || c.id}</div>{c.evidence && <div className="text-ink/55">{c.evidence}</div>}</div>
                  <Badge tone={c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'danger' : 'warn'}>{c.status}</Badge>
                </div>
              ))}
            </div>
          </div>

          <div className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold">Keep this report</h3>
              <p className="prose-muted mt-1">Create a free account to save it, track changes and unlock deeper crawls with a paid plan.</p>
            </div>
            {result.claimToken ? (
              user ? <button className="btn-primary" disabled={claiming} onClick={claim}>{claiming ? 'Saving…' : 'Claim to my workspace'}</button>
                : <Link to={`/signup?claimToken=${encodeURIComponent(result.claimToken)}`} className="btn-primary">Sign up &amp; save report</Link>
            ) : <span className="text-sm font-medium text-forest">Saved to your workspace</span>}
          </div>
        </div>
      )}
    </div>
  );
}
