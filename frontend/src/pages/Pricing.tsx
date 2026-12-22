import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import { api, get } from '../lib/api';
import { useAuth, orgHeaders } from '../context/AuthContext';
import { Alert, Badge, PageHeader } from '../components/ui';

interface Plan {
  id: string;
  name: string;
  priceInr: number;
  limits: Record<string, any>;
}

const HIGHLIGHTS: Record<string, string[]> = {
  free: ['1 website · 1 page per audit', '3 audits / month', 'Free single-page reports'],
  starter: ['3 websites · 15 pages per audit', '25 audits / month', '30 optimization credits', 'Structured Data Studio · Monitoring · Collectors'],
  pro: ['15 websites · 75 pages per audit', '100 audits / month', '150 optimization credits + batch jobs', 'Competitor intelligence · Evaluation Center'],
  agency: ['100 websites · 250 pages per audit', '500 audits / month', '600 optimization credits', 'White-label PDF reports · 25 team seats'],
};

export default function Pricing() {
  const { user, orgId } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [mode, setMode] = useState('sandbox');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { get('/plans').then((d) => { setPlans(d.plans); setMode(d.billingMode); }).catch((e) => setError(e.message)); }, []);

  async function subscribe(planId: string) {
    if (!user) { navigate(`/signup?next=/pricing`); return; }
    if (mode !== 'sandbox') { setError('Live Razorpay checkout is not configured on this deployment yet.'); return; }
    setBusy(planId); setError('');
    try {
      const headers = orgHeaders(orgId);
      const order = await api('/billing/checkout', { method: 'POST', body: { planId }, headers });
      // Sandbox checkout is explicitly simulated server-side; never trust a frontend success callback.
      await api('/billing/sandbox/pay', { method: 'POST', body: { orderId: order.orderId, planId }, headers });
      navigate('/app/billing?activated=1');
    } catch (err: any) {
      setError(err.message || 'Checkout failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
      <PageHeader
        title="Simple, usage-honest plans"
        subtitle="All plans include SSRF-safe observed crawls and clear provenance labels. Paid entitlements are enforced on the server."
      />
      {mode === 'sandbox' && (
        <div className="mb-6"><Alert kind="info">
          Razorpay is in <strong>sandbox mode</strong>. No real charge is made; the server verifies a signed sandbox payment before upgrading your workspace. Live checkout requires valid Razorpay credentials.
        </Alert></div>
      )}
      {error && <div className="mb-6"><Alert kind="error">{error}</Alert></div>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <div key={plan.id} className={`card flex flex-col ${plan.id === 'pro' ? 'border-forest ring-1 ring-forest/30' : ''}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">{plan.name}</h3>
              {plan.id === 'pro' && <Badge tone="ok">Popular</Badge>}
            </div>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-3xl font-bold">₹{plan.priceInr.toLocaleString('en-IN')}</span>
              <span className="text-xs text-ink/50">/ month</span>
            </div>
            <ul className="mt-5 flex-1 space-y-2 text-sm text-ink/75">
              {(HIGHLIGHTS[plan.id] || []).map((h) => (
                <li key={h} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-forest" />{h}</li>
              ))}
            </ul>
            <div className="mt-6">
              {plan.priceInr === 0 ? (
                <Link to={user ? '/app' : '/signup'} className="btn-secondary w-full">Start free</Link>
              ) : (
                <button className={`w-full ${plan.id === 'pro' ? 'btn-primary' : 'btn-secondary'}`} disabled={busy !== null} onClick={() => subscribe(plan.id)}>
                  {busy === plan.id ? <><Loader2 className="h-4 w-4 animate-spin" /> Processing…</> : `Choose ${plan.name}`}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-8 text-center text-xs text-ink/55">
        Prices in INR. Cancel anytime; access continues until the end of the billing period. No hidden AI inference charges on your card from Sightline — you may bring your own provider key.
      </p>
    </div>
  );
}
