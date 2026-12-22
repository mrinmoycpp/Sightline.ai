import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export const PROVENANCE_LABELS: Record<string, { label: string; tone: string }> = {
  observed: { label: 'Observed crawl', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  observed_crawl: { label: 'Observed crawl', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  heuristic: { label: 'Heuristic estimate', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  ai_assessment: { label: 'AI assessment', tone: 'bg-sky-50 text-sky-800 border-sky-200' },
  external: { label: 'External provider', tone: 'bg-violet-50 text-violet-800 border-violet-200' },
  mock: { label: 'Offline mock', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  fixture: { label: 'Fixture data', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function Provenance({ value }: { value?: string | null }) {
  const key = value || 'unknown';
  const meta = PROVENANCE_LABELS[key] || { label: key, tone: 'bg-slate-100 text-slate-700 border-slate-200' };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.tone}`}>{meta.label}</span>;
}

export function PageHeader({ title, subtitle, actions, provenance }: {
  title: string; subtitle?: string; actions?: React.ReactNode; provenance?: string;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <h1 className="text-2xl font-bold">{title}</h1>
          {provenance && <Provenance value={provenance} />}
        </div>
        {subtitle && <p className="prose-muted max-w-3xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Alert({ kind = 'info', children }: { kind?: 'info' | 'error' | 'success'; children: React.ReactNode }) {
  const styles = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  };
  const Icon = kind === 'error' ? AlertCircle : kind === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${styles[kind]}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function ScoreCard({ label, score, note, provenance }: {
  label: string; score: number | null | undefined; note?: string; provenance?: string;
}) {
  const value = typeof score === 'number' ? Math.round(score) : null;
  return (
    <div className="card">
      <div className="flex items-start justify-between gap-2">
        <div className="label mb-0">{label}</div>
        {provenance && <Provenance value={provenance} />}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-4xl font-bold tabular-nums text-forest">{value === null ? '—' : value}</span>
        <span className="text-sm text-ink/50">/ 100</span>
      </div>
      {note && <p className="mt-2 text-xs text-ink/60">{note}</p>}
    </div>
  );
}

export function Empty({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center py-12 text-center">
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="prose-muted mt-1 max-w-md">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return <div className="py-12 text-center text-sm text-ink/60" role="status">{text}</div>;
}

export function CodeBlock({ children, title }: { children: string; title?: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-ink/10 bg-ink text-[12px] text-mint">
      {title && <div className="border-b border-white/10 px-4 py-2 text-xs text-white/60">{title}</div>}
      <pre className="max-h-96 overflow-auto p-4 whitespace-pre-wrap break-words">{children}</pre>
    </div>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'danger' | 'warn' | 'ok' }) {
  const tones = {
    neutral: 'bg-slate-100 text-slate-700',
    danger: 'bg-red-100 text-red-800',
    warn: 'bg-amber-100 text-amber-800',
    ok: 'bg-emerald-100 text-emerald-800',
  };
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function severityTone(severity?: string): 'danger' | 'warn' | 'neutral' {
  const s = (severity || '').toLowerCase();
  return s === 'critical' || s === 'high' ? 'danger' : s === 'medium' ? 'warn' : 'neutral';
}
