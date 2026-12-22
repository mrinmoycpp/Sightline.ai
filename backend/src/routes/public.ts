import crypto from 'crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { hashIp } from '../lib/http';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';

export const publicRouter = Router();

const publicLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.PUBLIC_AUDIT_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => hashIp(req.ip || 'unknown'),
  message: { error: 'Too many free analyses from this network. Try again later or sign up.', code: 'rate_limited' },
});

const auditSchema = z.object({
  url: z.string().min(4).max(2048),
  query: z.string().max(200).optional(),
});

publicRouter.get('/plans', asyncHandler(async (_req, res) => {
  const plans = await prisma.plan.findMany({ where: { active: true }, orderBy: { priceInr: 'asc' } });
  res.json({ plans, billingMode: (await import('../lib/billing')).billingMode() });
}));

publicRouter.post('/public/audit', publicLimiter, asyncHandler(async (req, res) => {
  const { url, query } = auditSchema.parse(req.body);
  const result = await engineCall('/v1/analyze', { url, query, max_pages: 1, max_depth: 0 }, undefined, 45000);
  const claimToken = crypto.randomUUID();
  const domain = result.crawl?.origin?.replace(/^https?:\/\//, '').replace(/^www\./, '') || new URL(result.url).hostname;
  const publicOrg = await prisma.organization.findUnique({ where: { slug: 'public-anonymous' } });
  if (!publicOrg) throw new AppError(503, 'Public audit workspace is not initialized', 'service_unavailable');
  const scores = {
    seo: result.seo?.score ?? null,
    aeo: result.aeo?.score ?? null,
    geo: result.geo?.score ?? null,
    provenance: { seo: result.seo?.method, aeo: result.aeo?.method, geo: result.geo?.method },
  };
  const saved = await prisma.auditRun.create({
    data: {
      organizationId: publicOrg.id,
      url: result.url,
      kind: 'free',
      status: 'completed',
      scores,
      result,
      claimToken,
      pages: {
        create: (result.crawl?.pages || []).slice(0, 1).map((p: any) => ({
          url: p.url, title: p.title || null, status: p.status, data: p,
        })),
      },
      findings: {
        create: (result.seo?.findings || []).slice(0, 40).map((f: any) => ({
          code: f.code, severity: f.severity, title: f.title, detail: f,
        })),
      },
    },
  });
  logger.info('public_audit', { auditId: saved.id, domain });
  res.status(201).json({ id: saved.id, claimToken, url: result.url, domain, scores, report: result });
}));

publicRouter.get('/public/audit/:id', asyncHandler(async (req, res) => {
  const row = await prisma.auditRun.findUnique({ where: { id: req.params.id } });
  if (!row || !row.claimToken) throw new AppError(404, 'Report not found', 'not_found');
  res.json({ id: row.id, url: row.url, scores: row.scores, report: row.result, createdAt: row.createdAt });
}));

publicRouter.post('/public/audit/claim', asyncHandler(async (req, res) => {
  const { claimToken } = z.object({ claimToken: z.string().min(10) }).parse(req.body);
  if (!req.user?.id || !req.orgId) throw new AppError(401, 'Sign in to claim your report', 'unauthenticated');
  const audit = await prisma.auditRun.findUnique({ where: { claimToken } });
  if (!audit) throw new AppError(404, 'Report claim token not found or already claimed', 'not_found');
  const domain = audit.url.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const website = await prisma.website.upsert({
    where: { organizationId_domain: { organizationId: req.orgId, domain } },
    create: { organizationId: req.orgId, domain, url: audit.url, name: domain },
    update: {},
  });
  const updated = await prisma.auditRun.update({
    where: { id: audit.id },
    data: { organizationId: req.orgId, userId: req.user.id, websiteId: website.id, claimToken: null },
  });
  res.json({ claimed: true, auditId: updated.id, websiteId: website.id });
}));
