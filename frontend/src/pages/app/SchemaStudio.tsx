import { useState } from 'react';
import { Copy, Save } from 'lucide-react';
import { Alert, Badge, CodeBlock, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function SchemaStudio() {
  const types = useResource('/schemas/types');
  const docs = useResource('/schemas');
  const { post, del } = useOrgApi();
  const [schemaType, setSchemaType] = useState('Organization');
  const [fields, setFields] = useState<Record<string, string>>({ name: 'Acme Analytics', url: 'https://example.com' });
  const [output, setOutput] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const selected = (types.data?.types || []).find((t: any) => t.type === schemaType);

  async function generate(save = false) {
    setBusy(true); setError('');
    try {
      const res = await post('/schemas/generate', { schema_type: schemaType, data: fields, save });
      setOutput(res);
      if (save) await docs.reload();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (types.loading || docs.loading) return <Loading />;
  if (types.error) return <Alert kind="error">{types.error}</Alert>;

  return (
    <div>
      <PageHeader title="Structured Data Studio" subtitle="11 JSON-LD templates with Draft-07 envelope validation. Review before pasting into your site; Sightline never injects markup automatically." provenance="observed" />
      {error && <div className="mb-5"><Alert kind="error">{error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card space-y-4">
          <div><label className="label" htmlFor="type">Schema type</label>
            <select id="type" className="input" value={schemaType} onChange={(e) => {
              setSchemaType(e.target.value); setOutput(null);
              setFields({ name: 'Acme Analytics', url: 'https://example.com' });
            }}>
              {(types.data?.types || []).map((t: any) => <option key={t.type} value={t.type}>{t.type}</option>)}
            </select>
          </div>
          {selected?.description && <p className="prose-muted">{selected.description} <Badge tone={selected.google_status === 'retired' ? 'danger' : 'neutral'}>Google: {selected.google_status}</Badge></p>}
          {['name', 'url', 'description'].map((f) => (
            <div key={f}><label className="label">{f}</label><input className="input" value={fields[f] || ''} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} /></div>
          ))}
          {['author', 'ratingValue', 'faq', 'steps'].includes(schemaType) && (
            <div><label className="label">Details (JSON, optional)</label><input className="input font-mono text-xs" placeholder='{"author":"Jane Doe","ratingValue":"5"}' value={fields._json || ''} onChange={(e) => { try { setFields({ ...fields, ...JSON.parse(e.target.value) }); } catch { setFields({ ...fields, _json: e.target.value }); } }} /></div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => generate(false)}>{busy ? 'Generating…' : 'Generate & validate'}</button>
            <button className="btn-secondary" disabled={busy} onClick={() => generate(true)}><Save className="h-4 w-4" /> Save to workspace</button>
          </div>
          {selected?.note && <p className="text-xs text-amber-800">{selected.note}</p>}
        </div>
        <div className="space-y-4">
          {output ? (
            <>
              <div className="card">
                <div className="flex items-center justify-between"><h2 className="font-semibold">Validation</h2><Badge tone={output.validation?.valid ? 'ok' : 'danger'}>{output.validation?.valid ? 'Valid envelope' : 'Issues found'}</Badge></div>
                {output.validation?.notes && <p className="prose-muted mt-2">{output.validation.notes}</p>}
                <button className="btn-secondary mt-3 text-xs" onClick={() => navigator.clipboard?.writeText(JSON.stringify(output.json_ld, null, 2))}><Copy className="h-3.5 w-3.5" /> Copy JSON-LD</button>
              </div>
              <CodeBlock title="JSON-LD">{JSON.stringify(output.json_ld, null, 2)}</CodeBlock>
            </>
          ) : <div className="card"><p className="prose-muted">Choose a type, fill in the fields and generate a validated JSON-LD document.</p></div>}
        </div>
      </div>

      <div className="card mt-6">
        <h2 className="font-semibold">Saved documents</h2>
        {!docs.data?.documents?.length ? <p className="prose-muted mt-2">No saved structured data documents yet.</p> : (
          <ul className="mt-3 divide-y divide-ink/10">
            {docs.data.documents.map((d: any) => (
              <li key={d.id} className="flex items-center justify-between py-2.5 text-sm">
                <div><span className="font-medium">{d.name}</span> <Badge>{d.schemaType}</Badge><span className="ml-2 text-xs text-ink/50">{formatDate(d.createdAt)}</span></div>
                <button className="text-xs text-red-700 hover:underline" onClick={async () => { await del(`/schemas/${d.id}`); await docs.reload(); }}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
