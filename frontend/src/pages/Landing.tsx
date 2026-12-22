import { Link } from 'react-router-dom';
import {
  ArrowRight, BookOpenCheck, CheckCircle2, FileDown, Globe2, Radar, Shield, Sparkles,
} from 'lucide-react';
import { Provenance } from '../components/ui';

const FEATURES = [
  { icon: Radar, title: 'Observed crawl, not guesswork', text: 'SSRF-guarded fetch of your public pages, robots.txt, llms.txt and sitemap. Every score cites the checks behind it.' },
  { icon: Globe2, title: 'SEO, AEO and GEO in one pass', text: 'Technical SEO findings, answer-readiness suggestions and the upstream 10-feature eGEOagents Analyzer.' },
  { icon: Sparkles, title: 'Fidelity-checked optimization', text: 'Generate draft rewrites and JSON-LD with fact/URL preservation checks. You decide what to accept; nothing is auto-published.' },
  { icon: BookOpenCheck, title: 'Structured Data Studio', text: '11 JSON-LD templates with Draft-07 envelope validation, including notes on retired Google rich-result features.' },
  { icon: FileDown, title: 'Exportable reports', text: 'PDF, CSV, JSON and Markdown with optional agency white labelling.' },
  { icon: Shield, title: 'Honest provenance labels', text: 'Observed, heuristic, AI assessment, external or mock — clearly separated. We never fabricate rankings, citations or traffic.' },
];

export default function Landing() {
  return (
    <div>
      <section className="border-b border-ink/10 bg-gradient-to-b from-mint/70 to-paper">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-forest/20 bg-white px-3 py-1 text-xs font-medium text-forest">
              <CheckCircle2 className="h-3.5 w-3.5" /> Built on eGEOagents v2.5.4 (MIT)
            </span>
            <h1 className="mt-6 text-4xl font-bold leading-tight sm:text-5xl">
              Know how machines actually read your site.
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-ink/70">
              Sightline crawls your public pages safely, measures SEO, AEO and GEO readiness from
              observable evidence, and turns prioritized findings into reviewable optimization drafts.
              No fake rankings. No auto-publishing.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/analyzer" className="btn-primary">Run a free analysis <ArrowRight className="h-4 w-4" /></Link>
              <Link to="/pricing" className="btn-secondary">See plans</Link>
              <Link to="/methodology" className="btn-ghost">How we score</Link>
            </div>
          </div>
          <div className="mt-14 grid gap-4 sm:grid-cols-3">
            {[
              ['Observed crawl', 'Title, headings, canonical, JSON-LD, links, robots & AI crawler policy'],
              ['Prioritized fixes', 'Rule-based severity and effort scoring you can verify against the page'],
              ['Draft-only outputs', 'Fact & URL fidelity checks, explicit provenance, manual acceptance'],
            ].map(([title, text]) => (
              <div key={title} className="card">
                <Provenance value="observed" />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="prose-muted mt-1">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <h2 className="text-2xl font-bold">A complete, transparent workflow</h2>
        <p className="prose-muted mt-2 max-w-2xl">
          From your first free URL check to saved audits, team collaboration, checked AI drafts and exportable reports.
        </p>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="card">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-mint text-forest"><Icon className="h-5 w-5" /></div>
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="prose-muted mt-1.5">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-ink/10 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 py-14 sm:flex-row sm:items-center sm:px-6">
          <div>
            <h2 className="text-2xl font-bold">Start with one public URL</h2>
            <p className="prose-muted mt-1">No account required for the free single-page report. Claim it into your workspace when you sign up.</p>
          </div>
          <Link to="/analyzer" className="btn-primary">Analyze a URL <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>
    </div>
  );
}
