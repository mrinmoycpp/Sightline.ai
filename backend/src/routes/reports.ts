import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg } from '../middleware/auth';

export const reportsRouter = Router();
reportsRouter.use(authenticate, requireOrg);

const FORMATS = ['pdf', 'csv', 'json', 'md'] as const;

function buildPayload(kind: string, record: any): any {
  const data = record?.result || record;
  if (kind === 'audit') {
    const seo = data?.seo || {};
    return {
      title: `SEO / AEO / GEO Audit — ${record.url}`,
      subtitle: `Pages crawled: ${data?.crawl?.pages_crawled ?? 1} · ${new Date(record.createdAt).toISOString().slice(0, 10)}`,
      notes: ['Scores come from observed crawl data and deterministic heuristics; they are not live search rankings or AI citations.'],
      sections: [
        { title: 'Scores', rows: [
          { dimension: 'SEO', score: seo.score, provenance: seo.method },
          { dimension: 'AEO', score: data?.aeo?.score, provenance: data?.aeo?.method },
          { dimension: 'GEO', score: data?.geo?.score, provenance: data?.geo?.method },
        ] },
        { title: 'Prioritized Findings', rows: (seo.findings || []).map((f: any) => ({
          severity: f.severity, priority: f.priority_score, title: f.title, recommendation: f.recommendation,
          url: f.url, provenance: f.provenance,
        })) },
        { title: 'Observed Checks', rows: (seo.checks || []).map((c: any) => ({ check: c.label, status: c.status, evidence: c.evidence })) },
      ],
    };
  }
  if (kind === 'optimization') {
    return {
      title: `AI Content Optimization — ${record.url}`,
      subtitle: `Fidelity: ${record.fidelityStatus || data?.fidelity?.status || 'unknown'}`,
      notes: ['Draft only. Never published automatically to your website.'],
      sections: [
        { title: 'Evaluation', rows: [{ rank_before: data?.rank_before, rank_after: data?.rank_after, fidelity: data?.fidelity?.status, provenance: data?.ranker_provenance }] },
        { title: 'Original', text: record.content?.slice(0, 4000) || '' },
        { title: 'Optimized Draft', text: data?.rewritten_description || '' },
      ],
    };
  }
  if (kind === 'competitor') {
    return {
      title: 'Competitor Intelligence Report',
      notes: ['Subtopic coverage uses deterministic term overlap, not traffic or ranking estimates.'],
      sections: [
        { title: 'Domain Scores', rows: (data?.domains || []).map((d: any) => ({ url: d.url, seo: d.scores?.seo, aeo: d.scores?.aeo, geo: d.scores?.geo })) },
        { title: 'Question Opportunities', rows: (data?.question_opportunities || []).map((q: any) => ({ question: q.question, observed_on: q.observed_on })) },
      ],
    };
  }
  if (kind === 'evaluation') {
    return {
      title: 'Evaluation Report',
      notes: ['Deterministic evaluation harness metrics over the selected dataset.'],
      sections: [{ title: 'Metrics', data }],
    };
  }
  return { title: 'Monitoring Report', sections: [{ title: 'Snapshot', data }] };
}

reportsRouter.get('/reports', asyncHandler(async (req, res) => {
  const rows = await prisma.report.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 50,
    select: { id: true, kind: true, format: true, filename: true, whiteLabel: true, sizeBytes: true, createdAt: true } });
  res.json({ reports: rows });
}));

reportsRouter.post('/reports/generate', asyncHandler(async (req, res) => {
  const body = z.object({
    kind: z.enum(['audit', 'optimization', 'competitor', 'evaluation', 'monitoring']),
    sourceId: z.string().optional(),
    format: z.enum(FORMATS).default('pdf'),
    whiteLabel: z.boolean().default(false),
    customPayload: z.record(z.any()).optional(),
  }).parse(req.body);
  const org = await prisma.organization.findUnique({ where: { id: req.orgId! } });
  if (body.whiteLabel) await requireEntitlement(req.orgId!, 'white_label_pdf');
  const branding = body.whiteLabel ? { company_name: org?.brandName || org?.name || 'White Label', accent_color: org?.brandColor || '#0D6E52' } : undefined;

  let record: any = null;
  let payload: any = body.customPayload;
  if (!payload) {
    if (body.kind === 'audit' && body.sourceId) {
      record = await prisma.auditRun.findFirst({ where: { id: body.sourceId, organizationId: req.orgId! } });
    } else if (body.kind === 'optimization' && body.sourceId) {
      record = await prisma.optimizationJob.findFirst({ where: { id: body.sourceId, organizationId: req.orgId! } });
    } else if (body.kind === 'competitor') {
      const snap = await prisma.competitorSnapshot.findFirst({ where: { competitor: { organizationId: req.orgId! } }, orderBy: { createdAt: 'desc' } });
      record = snap;
    } else if (body.kind === 'evaluation') {
      const run = await prisma.evaluationRun.findFirst({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' } });
      record = run;
    }
    if (!record) throw new AppError(404, 'No data available for this report type yet', 'no_data');
    payload = buildPayload(body.kind, record);
  }
  const generated = await engineCall<{ content_base64: string; size_bytes: number; content_type: string }>(
    '/v1/reports/generate', { fmt: body.format, report: payload, branding }, req.orgId!,
  );
  const filename = `sightline-${body.kind}-${Date.now()}.${body.format}`;
  const row = await prisma.report.create({
    data: {
      organizationId: req.orgId!, auditId: body.kind === 'audit' ? body.sourceId : null,
      kind: body.kind, format: body.format, filename,
      contentBase64: generated.content_base64, whiteLabel: body.whiteLabel, sizeBytes: generated.size_bytes,
    },
  });
  res.status(201).json({
    report: { id: row.id, filename: row.filename, format: row.format, sizeBytes: row.sizeBytes, createdAt: row.createdAt },
    downloadUrl: `/api/reports/${row.id}/download`,
  });
}));

reportsRouter.get('/reports/:id/download', asyncHandler(async (req, res) => {
  const row = await prisma.report.findFirst({ where: { id: req.params.id, organizationId: req.orgId! } });
  if (!row) throw new AppError(404, 'Report not found', 'not_found');
  const mime = { pdf: 'application/pdf', csv: 'text/csv', json: 'application/json', md: 'text/markdown' }[row.format] || 'application/octet-stream';
  res.setHeader('content-type', mime);
  res.setHeader('content-disposition', `attachment; filename="${row.filename}"`);
  res.send(Buffer.from(row.contentBase64, 'base64'));
}));
