import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Badge, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Billing() {
  const [params] = useSearchParams();
  const { data, error, loading, reload } = useResource('/billing/overview');
  const { post } = useOrgApi();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function upgrade(planId: string) {
    setBusy(true); setActionError('');
    try {
      const order = await post('/billing/checkout', { planId });
      if (order.mode !== 'sandbox') {
        setActionError('Live Razorpay checkout requires configured live credentials. Use sandbox mode for local testing.');
        return;
      }
      await post('/billing/sandbox/pay', { orderId: order.orderId, planId });
      await reload();
    } catch (err: any) { setActionError(err.message); }
    finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;
  const limits = data?.limits || {};
  const usage = Object.fromEntries((data?.usage || []).map((u: any) => [u.metric, u.count]));

  return (
    <div>
      <PageHeader title="Plan & Billing" subtitle="Server-enforced entitlements. Payments are verified by HMAC signature before any plan upgrade." provenance="observed" />
      {params.get('activated') && <div className="mb-5"><Alert kind="success">Payment verified by the server. Your plan is now active.</Alert></div>}
      {data?.mode === 'sandbox' && <div className="mb-5"><Alert kind="info">Sandbox mode — no real charges. Live Razorpay requires valid environment credentials.</Alert></div>}
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Current subscription</h2><Badge tone="ok">{data?.plan}</Badge></div>
          <dl className="mt-4 space-y-2 text-sm">
            <Row label="Status" value={data?.subscription?.status || 'free'} />
            <Row label="Renews / ends" value={data?.subscription?.currentPeriodEnd ? formatDate(data.subscription.currentPeriodEnd) : '—'} />
            <Row label="Cancel at period end" value={data?.subscription?.cancelAtPeriodEnd ? 'Yes' : 'No'} />
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            {['starter', 'pro', 'agency'].map((id) => (
              <button key={id} className="btn-secondary text-xs" disabled={busy} onClick={() => upgrade(id)}>Switch to {id}</button>
            ))}
            {data?.subscription && <button className="btn-ghost text-xs text-red-700" onClick={async () => { await post('/billing/cancel'); await reload(); }}>Cancel at period end</button>}
          </div>
        </div>
        <div className="card">
          <h2 className="font-semibold">Usage &amp; limits</h2>
          <dl className="mt-4 space-y-2 text-sm">
            <Row label="Audits this month" value={`${usage.audits || 0} / ${limits.audits_per_month ?? 0}`} />
            <Row label="Optimizations this month" value={`${usage.optimizations || 0} / ${limits.optimization_credits_per_month ?? 0}`} />
            <Row label="Pages per audit" value={String(limits.max_pages ?? 0)} />
            <Row label="Websites" value={String(limits.websites ?? 0)} />
            <Row label="Team seats" value={String(limits.team_members ?? 0)} />
            <Row label="Batch optimization" value={limits.batch_optimization ? 'Included' : 'Not included'} />
            <Row label="Evaluation Center" value={limits.evaluation_center ? 'Included' : 'Not included'} />
            <Row label="White-label PDF" value={limits.white_label_pdf ? 'Included' : 'Not included'} />
          </dl>
        </div>
      </div>

      <div className="card mt-6">
        <h2 className="font-semibold">Payment history</h2>
        {!data?.payments?.length ? <p className="prose-muted mt-2">No payments yet.</p> : (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {data.payments.map((p: any) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span className="font-mono text-xs">{p.razorpayOrderId}</span>
                <span>₹{(p.amount / 100).toLocaleString('en-IN')} · {p.mode} · <Badge tone={p.status === 'captured' ? 'ok' : 'warn'}>{p.status}</Badge></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between border-b border-ink/5 pb-1.5"><dt className="text-ink/60">{label}</dt><dd className="font-medium">{value}</dd></div>;
}
