import { Router } from 'express';
import { z } from 'zod';
import { encryptSecret, maskSecret } from '../lib/crypto';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall, engineGet } from '../lib/engine';
import { effectiveLimits } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const settingsRouter = Router();
settingsRouter.use(authenticate, requireOrg);

const PROVIDERS = [
  'openai_api_key', 'openai_base_url', 'ranker_model', 'rewriter_model', 'meta_model',
  'brave_api_key', 'serpbase_api_key', 'serply_api_key', 'goanyapi_api_key', 'monid_api_key', 'typesafe_api_key',
] as const;

settingsRouter.get('/settings/keys', asyncHandler(async (req, res) => {
  const rows = await prisma.providerCredential.findMany({
    where: { organizationId: req.orgId! },
    select: { provider: true, masked: true, updatedAt: true },
  });
  res.json({ keys: rows, providers: PROVIDERS, note: 'Secret values are encrypted at rest with AES-256-GCM and never returned to the browser.' });
}));

settingsRouter.put('/settings/keys/:provider', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const provider = z.enum(PROVIDERS).parse(req.params.provider);
  const { value } = z.object({ value: z.string().min(1).max(500) }).parse(req.body);
  const row = await prisma.providerCredential.upsert({
    where: { organizationId_provider: { organizationId: req.orgId!, provider } },
    create: { organizationId: req.orgId!, provider, encrypted: encryptSecret(value), masked: maskSecret(value) },
    update: { encrypted: encryptSecret(value), masked: maskSecret(value) },
  });
  await prisma.activityLog.create({ data: { organizationId: req.orgId!, userId: req.user!.id, action: 'key_updated', resource: provider } });
  res.json({ provider: row.provider, masked: row.masked, updatedAt: row.updatedAt });
}));

settingsRouter.delete('/settings/keys/:provider', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const provider = z.enum(PROVIDERS).parse(req.params.provider);
  await prisma.providerCredential.deleteMany({ where: { organizationId: req.orgId!, provider } });
  res.json({ deleted: true });
}));

settingsRouter.get('/settings/runtimes', asyncHandler(async (_req, res) => {
  res.json(await engineGet('/v1/runtimes'));
}));

settingsRouter.post('/settings/runtimes/test', asyncHandler(async (req, res) => {
  const result = await engineCall('/v1/runtimes/test', {}, req.orgId!);
  res.json(result);
}));

settingsRouter.get('/settings/usage', asyncHandler(async (req, res) => {
  const rows = await prisma.usageRecord.findMany({ where: { organizationId: req.orgId! } });
  const state = await effectiveLimits(req.orgId!);
  res.json({ usage: rows, plan: state.plan?.name || 'free', limits: state.limits });
}));

settingsRouter.get('/settings/activity', asyncHandler(async (req, res) => {
  const rows = await prisma.activityLog.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 50 });
  res.json({ activity: rows });
}));

settingsRouter.get('/settings/ai', asyncHandler(async (req, res) => {
  const rows = await prisma.providerCredential.findMany({
    where: { organizationId: req.orgId! },
    select: { provider: true },
  });
  const configured = new Set(rows.map((r) => r.provider));
  res.json({
    hasOpenAiKey: configured.has('openai_api_key') || Boolean(process.env.OPENAI_API_KEY),
    customBaseUrl: configured.has('openai_base_url'),
    engineMockMode: process.env.GEO_EVAL_MOCK === '1',
    note: 'API keys are injected server-side into the internal engine only and are never returned to the browser.',
  });
}));
