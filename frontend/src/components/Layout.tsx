import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BarChart3, Bell, BookOpen, CreditCard, Database, FileText, Gauge,
  Globe, Layers, LogOut, Menu, Radar, Settings, ShieldCheck, Sparkles, Users, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const APP_NAV = [
  { to: '/app', label: 'Overview', icon: Gauge, end: true },
  { to: '/app/audits', label: 'Audits & Drift', icon: Radar },
  { to: '/app/optimize', label: 'Content Optimization', icon: Sparkles },
  { to: '/app/batches', label: 'Batch Jobs', icon: Layers },
  { to: '/app/competitors', label: 'Competitors', icon: BarChart3 },
  { to: '/app/schemas', label: 'Structured Data', icon: BookOpen },
  { to: '/app/evaluations', label: 'Evaluation Center', icon: Activity },
  { to: '/app/monitoring', label: 'GEO Monitoring', icon: Bell },
  { to: '/app/collectors', label: 'Collectors', icon: Database },
  { to: '/app/reports', label: 'Reports', icon: FileText },
];
const ACCOUNT_NAV = [
  { to: '/app/billing', label: 'Plan & Billing', icon: CreditCard },
  { to: '/app/team', label: 'Team', icon: Users },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

export function PublicLayout() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-ink/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-bold text-lg text-ink">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest text-white"><Gauge className="h-4 w-4" /></span>
            Sightline
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-ink/70 md:flex">
            <Link to="/analyzer" className="hover:text-forest">Free Analyzer</Link>
            <Link to="/pricing" className="hover:text-forest">Pricing</Link>
            <Link to="/methodology" className="hover:text-forest">Methodology</Link>
            <Link to="/legal" className="hover:text-forest">Legal</Link>
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <Link to="/app" className="btn-primary">Open Dashboard</Link>
            ) : (
              <>
                <Link to="/login" className="btn-ghost">Sign in</Link>
                <Link to="/signup" className="btn-primary">Get started</Link>
              </>
            )}
          </div>
          <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-ink/10 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm">
              <Link to="/analyzer" onClick={() => setOpen(false)} className="py-1">Free Analyzer</Link>
              <Link to="/pricing" onClick={() => setOpen(false)} className="py-1">Pricing</Link>
              <Link to="/methodology" onClick={() => setOpen(false)} className="py-1">Methodology</Link>
              <Link to="/legal" onClick={() => setOpen(false)} className="py-1">Legal</Link>
              <div className="mt-2 flex gap-2">
                {user ? <Link to="/app" className="btn-primary" onClick={() => setOpen(false)}>Dashboard</Link>
                  : <><Link to="/login" className="btn-secondary" onClick={() => setOpen(false)}>Sign in</Link>
                     <Link to="/signup" className="btn-primary" onClick={() => setOpen(false)}>Get started</Link></>}
              </div>
            </div>
          </div>
        )}
      </header>
      <main className="flex-1"><Outlet /></main>
      <footer className="border-t border-ink/10 bg-white">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-sm text-ink/60 sm:grid-cols-3 sm:px-6">
          <div>
            <div className="font-semibold text-ink">Sightline</div>
            <p className="mt-2">Transparent SEO, AEO &amp; GEO readiness from observed crawl evidence. Built on upstream eGEOagents v2.5.4 (MIT).</p>
          </div>
          <div>
            <div className="font-semibold text-ink">Product</div>
            <div className="mt-2 flex flex-col gap-1.5">
              <Link to="/analyzer" className="hover:text-forest">Free Analyzer</Link>
              <Link to="/pricing" className="hover:text-forest">Pricing</Link>
              <Link to="/methodology" className="hover:text-forest">Scoring &amp; provenance</Link>
            </div>
          </div>
          <div>
            <div className="font-semibold text-ink">Trust</div>
            <div className="mt-2 flex flex-col gap-1.5">
              <Link to="/legal" className="hover:text-forest">Privacy, Terms &amp; Security</Link>
              <span>SSRF-guarded fetching · No auto-publishing · No fabricated rankings</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function AppLayout() {
  const { user, memberships, orgId, setOrgId, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  if (!user) return null;
  const role = memberships.find((m) => m.id === orgId)?.role;
  const canEdit = role === 'owner' || role === 'admin' || role === 'editor';

  const navLink = (item: { to: string; label: string; icon: React.ElementType; end?: boolean }) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={() => setMobileOpen(false)}
      className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-mint text-forest' : 'text-ink/65 hover:bg-ink/5 hover:text-ink'}`}
    >
      <item.icon className="h-4 w-4 shrink-0" />
      {item.label}
    </NavLink>
  );

  return (
    <div className="min-h-screen bg-paper lg:flex">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-ink/10 bg-white transition lg:static ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
        <div className="flex items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2 font-bold text-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest text-white"><Gauge className="h-4 w-4" /></span>
            Sightline
          </Link>
          <button className="lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close sidebar"><X className="h-5 w-5" /></button>
        </div>
        <div className="px-4 pb-3">
          <label className="label">Workspace</label>
          <select
            className="input text-sm"
            value={orgId || ''}
            onChange={(e) => setOrgId(e.target.value)}
            aria-label="Select workspace"
          >
            {memberships.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.role})</option>)}
          </select>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink/40">Workspace</div>
          {APP_NAV.map(navLink)}
          <div className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-ink/40">Account</div>
          {ACCOUNT_NAV.map(navLink)}
        </div>
        <div className="border-t border-ink/10 p-4 text-xs">
          <div className="flex items-center gap-2 font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-forest" /> Honest analytics</div>
          <p className="mt-1 text-ink/55">Observed crawl data only. Drafts are never auto-published.</p>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="truncate text-ink/70" title={user.email}>{user.name}</span>
            <button className="inline-flex items-center gap-1 text-ink/60 hover:text-red-700" onClick={async () => { await logout(); navigate('/'); }} aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-ink/10 bg-white px-4 py-3 sm:px-8">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open sidebar"><Menu className="h-5 w-5" /></button>
          <div className="hidden items-center gap-2 text-xs text-ink/50 sm:flex">
            <Globe className="h-3.5 w-3.5" /> {location.pathname}
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-mint px-2.5 py-1 text-xs font-medium text-forest capitalize">{role || 'member'}</span>
            {!canEdit && <span className="text-xs text-ink/50">Read-only access</span>}
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8"><Outlet /></main>
      </div>
    </div>
  );
}
