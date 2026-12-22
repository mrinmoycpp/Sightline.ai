import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { normalizeDomain, normalizeTargetUrl } from '../lib/http';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const competitorsRouter = Router();
competitorsRouter.use(authenticate, requireOrg);

competitorsRouter.get('/competitors', asyncHandler(async (req, res) => {
  const rows = await prisma.competitor.findMany({
    where: { organizationId: req.orgId! },
    include: { snapshots: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, createdAt: true } } },
  });
  res.json({ competitors: rows });
}));

competitorsRouter.post('/competitors', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { url } = z.object({ url: z.string().min(4) }).parse(req.body);
  await requireEntitlement(req.orgId!, 'competitors');
  const normalized = normalizeTargetUrl(url);
  const domain = normalizeDomain(normalized);
  const row = await prisma.competitor.upsert({
    where: { organizationId_domain: { organizationId: req.orgId!, domain } },
    create: { organizationId: req.orgId!, domain, url: normalized },
    update: { url: normalized },
  });
  res.status(201).json({ competitor: row });
}));

competitorsRouter.delete('/competitors/:id', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await prisma.competitor.deleteMany({ where: { id: req.params.id, organizationId: req.orgId! } });
  res.json({ deleted: true });
}));

competitorsRouter.post('/competitors/compare', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { targetUrl, competitorIds, max_pages } = z.object({
    targetUrl: z.string().min(4),
    competitorIds: z.array(z.string()).min(1).max(10).optional(),
    max_pages: z.coerce.number().int().min(1).max(3).default(1),
  }).parse(req.body);
  await requireEntitlement(req.orgId!, 'competitors');
  const items = await prisma.competitor.findMany({
    where: { organizationId: req.orgId!, ...(competitorIds ? { id: { in: competitorIds } } : {}) },
    take: 10,
  });
  if (!items.length) throw new AppError(400, 'Add at least one competitor before comparing', 'no_competitors');
  const result = await engineCall('/v1/competitors/compare', {
    target_url: normalizeTargetUrl(targetUrl),
    competitor_urls: items.map((c) => c.url),
    max_pages,
  }, req.orgId!);
  for (const item of items) {
    await prisma.competitorSnapshot.create({ data: { competitorId: item.id, result } });
  }
  res.json({ result });
}));

competitorsRouter.get('/competitors/history', asyncHandler(async (req, res) => {
  const competitorId = String(req.query.competitorId || '');
  const rows = await prisma.competitorSnapshot.findMany({
    where: { competitor: { organizationId: req.orgId!, ...(competitorId ? { id: competitorId } : {}) } },
    orderBy: { createdAt: 'desc' }, take: 30,
    select: { id: true, competitorId: true, createdAt: true, result: true },
  });
  res.json({ history: rows });
}));
