import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await login(email, password);
      navigate(params.get('next') || '/app');
    } catch (err: any) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Sign in" subtitle="Access your saved audits, drafts and monitoring workspaces." />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}
      <form onSubmit={submit} className="card space-y-4">
        <div><label className="label" htmlFor="email">Email</label><input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label" htmlFor="password">Password</label><input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-center text-xs text-ink/60">New here? <Link to="/signup" className="font-medium text-forest underline">Create an account</Link> · <Link to="/forgot-password" className="underline">Forgot password?</Link></p>
      </form>
    </div>
  );
}

export function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const claimToken = params.get('claimToken') || undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await signup({ name, email, password, organizationName: organizationName || undefined, claimToken });
      if (res.emailDelivery === 'log_only') {
        // Non-production SMTP fallback: verification token is logged server-side, not exposed to client.
      }
      navigate(params.get('next') || '/app');
    } catch (err: any) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Create your workspace" subtitle={claimToken ? 'Your free report will be saved automatically.' : 'Start with free single-page audits and upgrade when ready.'} />
      {error && <div className="mb-4"><Alert kind="error">{error}</Alert></div>}
      <form onSubmit={submit} className="card space-y-4">
        <div><label className="label" htmlFor="name">Your name</label><input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></div>
        <div><label className="label" htmlFor="email">Email</label><input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label" htmlFor="password">Password (8+ characters)</label><input id="password" className="input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <div><label className="label" htmlFor="org">Workspace name (optional)</label><input id="org" className="input" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} /></div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="text-center text-xs text-ink/60">Already have an account? <Link to="/login" className="font-medium text-forest underline">Sign in</Link></p>
      </form>
    </div>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  const [message, setMessage] = useState('');
  async function verify() {
    const token = params.get('token');
    if (!token) { setStatus('error'); setMessage('Missing verification token.'); return; }
    try {
      await fetch('/api/auth/verify-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      setStatus('ok'); setMessage('Email verified.');
    } catch { setStatus('error'); setMessage('Verification failed.'); }
  }
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Verify your email" />
      <div className="card space-y-4">
        <p className="prose-muted">Click below to verify the token from your email.</p>
        <button className="btn-primary" onClick={verify}>Verify email</button>
        {status === 'ok' && <Alert kind="success">{message}</Alert>}
        {status === 'error' && <Alert kind="error">{message}</Alert>}
      </div>
    </div>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Reset password" />
      <form className="card space-y-4" onSubmit={async (e) => { e.preventDefault(); await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); setSent(true); }}>
        <div><label className="label" htmlFor="email">Email</label><input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <button className="btn-primary w-full">Send reset link</button>
        {sent && <Alert kind="success">If an account exists, a reset link has been sent by email (or logged server-side when SMTP is not configured).</Alert>}
      </form>
    </div>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Choose a new password" />
      <form className="card space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: params.get('token'), password }) });
          if (!res.ok) throw new Error();
          setStatus('ok');
        } catch { setStatus('error'); }
      }}>
        <div><label className="label" htmlFor="password">New password (8+ characters)</label><input id="password" className="input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <button className="btn-primary w-full">Update password</button>
        {status === 'ok' && <Alert kind="success">Password updated. <Link to="/login" className="underline">Sign in</Link></Alert>}
        {status === 'error' && <Alert kind="error">Invalid or expired token.</Alert>}
      </form>
    </div>
  );
}

export function Invite() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <PageHeader title="Accept workspace invitation" />
      <div className="card space-y-4">
        <p className="prose-muted">Sign in with the invited email address, then accept the invitation.</p>
        <button className="btn-primary" onClick={async () => {
          try {
            const res = await fetch('/api/orgs/invites/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ token: params.get('token') }) });
            if (!res.ok) throw new Error();
            setStatus('ok');
          } catch { setStatus('error'); }
        }}>Accept invitation</button>
        {status === 'ok' && <Alert kind="success">Invitation accepted. <Link to="/app" className="underline">Open workspace</Link></Alert>}
        {status === 'error' && <Alert kind="error">Sign in first with the invited email, then try again.</Alert>}
      </div>
    </div>
  );
}
