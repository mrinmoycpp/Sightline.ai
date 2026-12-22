import { useState } from 'react';
import { Download } from 'lucide-react';
import { Alert, Empty, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Reports() {
  const { data, error, loading, reload } = useResource('/reports');
  const { post } = useOrgApi();
  const [kind, setKind] = useState<'audit' | 'optimization' | 'competitor' | 'evaluation' | 'monitoring'>('audit');
  const [sourceId, setSourceId] = useState('');
  const [format, setFormat] = useState<'pdf' | 'csv' | 'json' | 'md'>('pdf');
  const [whiteLabel, setWhiteLabel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function generate(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setActionError('');
    try {
      await post('/reports/generate', { kind, sourceId: sourceId || undefined, format, whiteLabel });
      await reload();
    } catch (err: any) { setActionError(err.message); }
    finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div>
      <PageHeader title="Reports" subtitle="Generate and download PDF, CSV, JSON and Markdown reports. Every report states its provenance and avoids fabricated rankings." />
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}
      <form onSubmit={generate} className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <div><label className="label">Report type</label><select className="input" value={kind} onChange={(e) => setKind(e.target.value as any)}>
            {['audit', 'optimization', 'competitor', 'evaluation', 'monitoring'].map((k) => <option key={k}>{k}</option>)}
          </select></div>
          <div><label className="label">Source ID (optional)</label><input className="input" value={sourceId} onChange={(e) => setSourceId(e.target.value)} placeholder="Audit or optimization ID" /></div>
          <div><label className="label">Format</label><select className="input" value={format} onChange={(e) => setFormat(e.target.value as any)}>
            {['pdf', 'csv', 'json', 'md'].map((f) => <option key={f}>{f}</option>)}
          </select></div>
          <div className="flex items-end pb-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={whiteLabel} onChange={(e) => setWhiteLabel(e.target.checked)} /> White-label branding</label></div>
        </div>
        <button className="btn-primary" disabled={busy}>{busy ? 'Generating…' : 'Generate report'}</button>
      </form>

      <div className="mt-6">
        {!data?.reports?.length ? <Empty title="No reports yet" description="Generate your first export above from a saved audit, optimization or evaluation." /> : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ink/10 text-xs uppercase text-ink/50"><tr><th className="py-2 pr-4">File</th><th className="py-2 pr-4">Kind</th><th className="py-2 pr-4">Format</th><th className="py-2 pr-4">Size</th><th className="py-2 pr-4">Date</th><th className="py-2">Download</th></tr></thead>
              <tbody className="divide-y divide-ink/10">
                {data.reports.map((r: any) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-4 font-medium">{r.filename}</td>
                    <td className="py-2 pr-4">{r.kind}{r.whiteLabel ? ' · white-label' : ''}</td>
                    <td className="py-2 pr-4 uppercase">{r.format}</td>
                    <td className="py-2 pr-4 text-ink/60">{r.sizeBytes} B</td>
                    <td className="py-2 pr-4 text-ink/60">{formatDate(r.createdAt)}</td>
                    <td className="py-2"><a className="btn-ghost text-xs" href={`/api/reports/${r.id}/download`} onClick={async (e) => {
                      e.preventDefault();
                      const res = await fetch(`/api/reports/${r.id}/download`, { credentials: 'include' });
                      const blob = await res.blob();
                      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename; a.click(); URL.revokeObjectURL(a.href);
                    }}><Download className="h-3.5 w-3.5" /> Save</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
