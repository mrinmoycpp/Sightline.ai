import { useState } from 'react';
import { Alert, Badge, CodeBlock, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Settings() {
  const keys = useResource('/settings/keys');
  const ai = useResource('/settings/ai');
  const runtimes = useResource('/settings/runtimes');
  const activity = useResource('/settings/activity');
  const { put, del, post } = useOrgApi();
  const [provider, setProvider] = useState('openai_api_key');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function saveKey(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMessage('');
    try {
      const res = await put(`/settings/keys/${provider}`, { value });
      setValue(''); setMessage(`${res.provider} saved as ${res.masked}`);
      await keys.reload(); await ai.reload();
    } catch (err: any) { setError(err.message); }
  }

  if (keys.loading || ai.loading) return <Loading />;
  if (keys.error) return <Alert kind="error">{keys.error}</Alert>;

  return (
    <div>
      <PageHeader title="Settings" subtitle="Encrypted provider keys, runtime status and audit logs. Secrets are never echoed back to the browser." provenance="observed" />
      {error && <div className="mb-5"><Alert kind="error">{error}</Alert></div>}
      {message && <div className="mb-5"><Alert kind="success">{message}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={saveKey} className="card space-y-3">
          <h2 className="font-semibold">Provider credential vault</h2>
          <div><label className="label" htmlFor="provider">Provider setting</label>
            <select id="provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
              {(keys.data?.providers || []).map((p: string) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="secret">Secret or value</label><input id="secret" className="input" type="password" value={value} onChange={(e) => setValue(e.target.value)} required /></div>
          <p className="text-xs text-ink/55">AES-256-GCM encrypted at rest. Injected into the internal Python engine only when you run an analysis.</p>
          <button className="btn-primary">Save credential</button>
          <div className="mt-4 divide-y divide-ink/10 text-sm">
            {(keys.data?.keys || []).map((k: any) => (
              <div key={k.provider} className="flex items-center justify-between py-2">
                <span>{k.provider}</span>
                <div className="flex items-center gap-2"><Badge>{k.masked}</Badge><button type="button" className="text-xs text-red-700 hover:underline" onClick={async () => { await del(`/settings/keys/${k.provider}`); await keys.reload(); await ai.reload(); }}>Delete</button></div>
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-paper p-3 text-xs text-ink/70">
            OpenAI key configured: <strong>{ai.data?.hasOpenAiKey ? 'Yes' : 'No'}</strong> · Engine mock mode: <strong>{ai.data?.engineMockMode ? 'Yes' : 'No'}</strong>
          </div>
        </form>

        <div className="space-y-6">
          <div className="card">
            <h2 className="font-semibold">Execution runtimes</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {(runtimes.data?.runtimes || []).map((r: any) => <Badge key={r.name} tone={r.available ? 'ok' : 'warn'}>{r.name}: {r.available ? 'available' : 'unavailable'}</Badge>)}
            </div>
            <button className="btn-secondary mt-4 text-xs" onClick={async () => { await post('/settings/runtimes/test'); }}>Test python runtime</button>
          </div>
          <div className="card">
            <h2 className="font-semibold">Recent activity</h2>
            {!activity.data?.activity?.length ? <p className="prose-muted mt-2">No activity recorded yet.</p> : (
              <ul className="mt-3 divide-y divide-ink/10 text-sm">
                {activity.data.activity.slice(0, 12).map((a: any) => (
                  <li key={a.id} className="flex items-center justify-between py-1.5">
                    <span>{a.action} {a.resource ? `· ${a.resource}` : ''}</span>
                    <span className="text-xs text-ink/50">{formatDate(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      {runtimes.data && <div className="mt-6"><CodeBlock title="Runtime status">{JSON.stringify(runtimes.data, null, 2)}</CodeBlock></div>}
    </div>
  );
}
