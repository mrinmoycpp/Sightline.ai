import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const collectorsRouter = Router();
collectorsRouter.use(authenticate, requireOrg);

const COLLECTORS = ['serp', 'page', 'ai_overview'] as const;
const ENGINES = ['brave', 'serpbase', 'serply', 'goanyapi', 'monid'] as const;
const FIXTURES: Record<string, string[]> = {
  serp: ['serp_brave_response.json', 'serp_serpbase_response.json', 'serp_serply_response.json', 'serp_goanyapi_response.json', 'serp_monid_response.json'],
  ai_overview: ['ai_overview_goanyapi_response.json', 'ai_overview_goanyapi_response_empty.json'],
  page: [],
};

async function engineWorkspaceId(organizationId: string): Promise<string> {
  const existing = await prisma.monitoringWorkspace.findFirst({ where: { organizationId } });
  if (existing) return existing.engineId;
  const engineId = `org-${organizationId.replace(/-/g, '').slice(0, 12)}`;
  await engineCall('/v1/monitoring/bootstrap', { workspace_id: engineId }, organizationId);
  return engineId;
}

collectorsRouter.get('/collectors/meta', asyncHandler(async (_req, res) => {
  res.json({ collectors: COLLECTORS, engines: ENGINES, fixtures: FIXTURES });
}));

collectorsRouter.get('/collectors/configs', asyncHandler(async (req, res) => {
  const configs = await prisma.collectorConfig.findMany({ where: { organizationId: req.orgId! } });
  const keys = await prisma.providerCredential.findMany({
    where: { organizationId: req.orgId!, provider: { in: ['brave_api_key', 'serpbase_api_key', 'serply_api_key', 'goanyapi_api_key', 'monid_api_key'] } },
    select: { provider: true, masked: true },
  });
  res.json({ configs, credentialStatus: keys });
}));

collectorsRouter.put('/collectors/configs/:collector', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const collector = z.enum(COLLECTORS).parse(req.params.collector);
  const body = z.object({
    engine: z.enum(ENGINES).default('brave'),
    queries: z.array(z.string().max(200)).max(100).default([]),
    urls: z.array(z.string().max(2048)).max(100).default([]),
    targetDomain: z.string().max(200).optional(),
    dailyBudget: z.coerce.number().int().min(1).max(1000).default(20),
    fixtureMode: z.boolean().default(false),
  }).parse(req.body);
  const config = await prisma.collectorConfig.upsert({
    where: { organizationId_collector: { organizationId: req.orgId!, collector } },
    create: { organizationId: req.orgId!, collector, ...body },
    update: body,
  });
  res.json({ config });
}));

collectorsRouter.post('/collectors/run', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await requireEntitlement(req.orgId!, 'collectors');
  const body = z.object({
    collector: z.enum(COLLECTORS),
    queries: z.array(z.string().max(200)).max(50).optional(),
    urls: z.array(z.string().max(2048)).max(50).optional(),
    target_domain: z.string().max(200).optional(),
    engine: z.enum(ENGINES).optional(),
    fixture: z.string().optional(),
  }).parse(req.body);
  const config = await prisma.collectorConfig.findUnique({
    where: { organizationId_collector: { organizationId: req.orgId!, collector: body.collector } },
  });
  const queries = body.queries || (config?.queries as string[]) || [];
  const urls = body.urls || (config?.urls as string[]) || [];
  const budget = config?.dailyBudget ?? 20;
  if (queries.length + urls.length > budget) {
    throw new AppError(402, `Collector daily budget (${budget}) would be exceeded`, 'budget_exceeded');
  }
  const fixture = body.fixture || (config?.fixtureMode ? FIXTURES[body.collector]?.[0] : undefined);
  const engineId = await engineWorkspaceId(req.orgId!);
  const result = await engineCall('/v1/collectors/run', {
    workspace_id: engineId,
    collector: body.collector,
    queries,
    urls,
    target_domain: body.target_domain || config?.targetDomain || '',
    engine: body.engine || config?.engine || 'brave',
    fixture,
    budget,
  }, req.orgId!);

  const ws = await prisma.monitoringWorkspace.findFirst({ where: { organizationId: req.orgId!, engineId } });
  if (ws) {
    const observations = (result.observations || []).map((o: any) => ({ ...o, collector: body.collector, fixture: Boolean(fixture) }));
    if (observations.length) {
      await prisma.monitoringObservation.createMany({ data: observations.map((o: any) => ({ workspaceId: ws.id, collector: body.collector, payload: o })) });
      // Deduplicated signal ingestion by fingerprint
      for (const o of observations) {
        const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ c: body.collector, q: o.query, u: o.url, p: o.target_position })).digest('hex').slice(0, 32);
        await prisma.monitoringSignal.upsert({
          where: { workspaceId_fingerprint: { workspaceId: ws.id, fingerprint } },
          create: { workspaceId: ws.id, fingerprint, payload: o },
          update: {},
        });
      }
    }
  }
  res.json({ result, mode: fixture ? 'fixture' : 'provider' });
}));

collectorsRouter.get('/collectors/observations', asyncHandler(async (req, res) => {
  const collector = req.query.collector ? String(req.query.collector) : undefined;
  const where = {
    workspace: { organizationId: req.orgId! },
    ...(collector ? { collector } : {}),
  };
  const rows = await prisma.monitoringObservation.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json({ observations: rows });
}));
