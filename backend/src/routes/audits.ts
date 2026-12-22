import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { effectiveLimits, incrementUsage, requireEntitlement } from '../lib/entitlement';
import { normalizeDomain, normalizeTargetUrl } from '../lib/http';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const auditsRouter = Router();
auditsRouter.use(authenticate, requireOrg);

auditsRouter.get('/websites', asyncHandler(async (req, res) => {
  const websites = await prisma.website.findMany({
    where: { organizationId: req.orgId! },
    include: { _count: { select: { audits: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ websites });
}));

auditsRouter.post('/websites', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { url, name } = z.object({ url: z.string().min(4), name: z.string().max(120).optional() }).parse(req.body);
  await requireEntitlement(req.orgId!, 'websites');
  const normalized = normalizeTargetUrl(url);
  const domain = normalizeDomain(normalized);
  const website = await prisma.website.upsert({
    where: { organizationId_domain: { organizationId: req.orgId!, domain } },
    create: { organizationId: req.orgId!, domain, url: normalized, name: name || domain },
    update: { url: normalized },
  });
  res.status(201).json({ website });
}));

auditsRouter.delete('/websites/:id', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  await prisma.website.deleteMany({ where: { id: req.params.id, organizationId: req.orgId! } });
  res.json({ deleted: true });
}));

auditsRouter.get('/audits', asyncHandler(async (req, res) => {
  const limit = Math.min(100, Number(req.query.limit || 50));
  const rows = await prisma.auditRun.findMany({
    where: { organizationId: req.orgId! },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, url: true, kind: true, status: true, scores: true, websiteId: true, createdAt: true },
  });
  res.json({ audits: rows });
}));

auditsRouter.get('/audits/:id', asyncHandler(async (req, res) => {
  const audit = await prisma.auditRun.findFirst({
    where: { id: req.params.id, organizationId: req.orgId! },
    include: { pages: true, findings: true },
  });
  if (!audit) throw new AppError(404, 'Audit not found', 'not_found');
  res.json({ audit });
}));

const runSchema = z.object({
  url: z.string().min(4).max(2048),
  max_pages: z.coerce.number().int().min(1).max(50).default(1),
  max_depth: z.coerce.number().int().min(0).max(3).default(1),
  check_broken_links: z.boolean().default(false),
  query: z.string().max(200).optional(),
  kind: z.enum(['free', 'full']).default('full'),
});

auditsRouter.post('/audits/run', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const body = runSchema.parse(req.body);
  const { limits } = await requireEntitlement(req.orgId!, 'audits');
  if (body.max_pages > limits.max_pages) {
    throw new AppError(402, `Your plan allows up to ${limits.max_pages} page(s) per audit. Upgrade for deeper crawls.`, 'plan_limit');
  }
  const url = normalizeTargetUrl(body.url);
  const domain = normalizeDomain(url);
  const result = await engineCall('/v1/analyze', {
    url, query: body.query, max_pages: body.max_pages, max_depth: body.max_depth,
    check_broken_links: body.check_broken_links && body.max_pages > 1,
  }, req.orgId!);
  await incrementUsage(req.orgId!, 'audits');

  // Every audited domain must be an entitled website — never silently skip the quota check.
  let website = await prisma.website.findUnique({ where: { organizationId_domain: { organizationId: req.orgId!, domain } } });
  if (!website) {
    await requireEntitlement(req.orgId!, 'websites');
    website = await prisma.website.create({ data: { organizationId: req.orgId!, domain, url, name: domain } });
  }
  const scores = {
    seo: result.seo?.score ?? null,
    aeo: result.aeo?.score ?? null,
    geo: result.geo?.score ?? null,
    provenance: { seo: result.seo?.method, aeo: result.aeo?.method, geo: result.geo?.method },
  };
  const saved = await prisma.auditRun.create({
    data: {
      organizationId: req.orgId!, websiteId: website?.id, url, kind: body.kind, status: 'completed',
      scores, result,
      pages: { create: (result.crawl?.pages || []).map((p: any) => ({ url: p.url, title: p.title || null, status: p.status, data: p })) },
      findings: { create: (result.seo?.findings || []).map((f: any) => ({ code: f.code, severity: f.severity, title: f.title, detail: f })) },
    },
  });
  res.status(201).json({ audit: { id: saved.id, url: saved.url, scores, createdAt: saved.createdAt, result } });
}));

auditsRouter.get('/dashboard', asyncHandler(async (req, res) => {
  const audits = await prisma.auditRun.findMany({
    where: { organizationId: req.orgId! },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true, url: true, scores: true, createdAt: true },
  });
  const trend = audits.map((a: any) => ({
    id: a.id, url: a.url, date: a.createdAt,
    seo: a.scores?.seo ?? null, aeo: a.scores?.aeo ?? null, geo: a.scores?.geo ?? null,
  }));
  const latest = audits[audits.length - 1] || null;
  const latestFull = latest ? await prisma.auditRun.findUnique({ where: { id: latest.id } }) : null;
  const priorities = ((latestFull?.result as any)?.seo?.findings || []).slice(0, 6);
  const [websiteCount, competitorCount, monitoringCount, activity, usage, limitState] = await Promise.all([
    prisma.website.count({ where: { organizationId: req.orgId! } }),
    prisma.competitor.count({ where: { organizationId: req.orgId! } }),
    prisma.monitoringWorkspace.count({ where: { organizationId: req.orgId! } }),
    prisma.activityLog.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 10 }),
    prisma.usageRecord.findMany({ where: { organizationId: req.orgId! } }),
    effectiveLimits(req.orgId!),
  ]);
  res.json({
    trend, latest: latestFull ? { id: latestFull.id, url: latestFull.url, scores: latestFull.scores, result: latestFull.result, createdAt: latestFull.createdAt } : null,
    priorities, counts: { websites: websiteCount, competitors: competitorCount, monitoring: monitoringCount },
    activity, usage, plan: limitState.plan?.name || 'free', limits: limitState.limits,
  });
}));

auditsRouter.post('/audits/:id/baseline', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const audit = await prisma.auditRun.findFirst({ where: { id: req.params.id, organizationId: req.orgId! } });
  if (!audit) throw new AppError(404, 'Audit not found', 'not_found');
  let websiteId = audit.websiteId;
  if (!websiteId) {
    const domain = normalizeDomain(audit.url);
    const website = await prisma.website.upsert({
      where: { organizationId_domain: { organizationId: req.orgId!, domain } },
      create: { organizationId: req.orgId!, domain, url: audit.url, name: domain },
      update: {},
    });
    websiteId = website.id;
  }
  const baseline = await prisma.driftBaseline.create({
    data: { organizationId: req.orgId!, websiteId, auditId: audit.id, snapshot: audit.result as any },
  });
  res.status(201).json({ baseline });
}));

auditsRouter.post('/audits/compare', asyncHandler(async (req, res) => {
  const { baselineId, currentId } = z.object({ baselineId: z.string(), currentId: z.string() }).parse(req.body);
  const baseline = await prisma.driftBaseline.findFirst({ where: { id: baselineId, organizationId: req.orgId! } });
  const current = await prisma.auditRun.findFirst({ where: { id: currentId, organizationId: req.orgId! } });
  if (!baseline || !current) throw new AppError(404, 'Baseline or audit not found', 'not_found');
  const drift = await engineCall('/v1/drift/compare', { baseline: baseline.snapshot, current: current.result });
  res.json({ drift });
}));
