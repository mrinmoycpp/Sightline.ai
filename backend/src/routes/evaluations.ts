import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/errors';
import { engineCall, engineGet } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const evaluationsRouter = Router();
evaluationsRouter.use(authenticate, requireOrg);

evaluationsRouter.get('/evaluations/datasets', asyncHandler(async (req, res) => {
  const local = await prisma.evaluationDataset.findMany({
    where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, rows: true, createdAt: true },
  });
  const engine = await engineGet<any>('/v1/evaluations/datasets').catch(() => ({ datasets: [] }));
  res.json({ datasets: engine.datasets, uploaded: local });
}));

evaluationsRouter.post('/evaluations/datasets', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { name, content } = z.object({
    name: z.string().regex(/^[A-Za-z0-9_.-]+\.jsonl$/, 'Dataset name must end in .jsonl'),
    content: z.string().min(10),
  }).parse(req.body);
  const result = await engineCall('/v1/evaluations/datasets/import', { name, content });
  await prisma.evaluationDataset.upsert({
    where: { organizationId_name: { organizationId: req.orgId!, name } },
    create: { organizationId: req.orgId!, name, rows: result.valid, content },
    update: { rows: result.valid, content },
  });
  res.status(201).json(result);
}));

evaluationsRouter.post('/evaluations/run', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const body = z.object({
    dataset: z.string().default('geo_smoke.jsonl'), limit: z.coerce.number().int().min(1).max(100).optional(),
    seed: z.coerce.number().int().default(42), temperature: z.coerce.number().min(0).max(2).default(0),
    ranker_model: z.string().default('gpt-4o-mini'), rewriter_model: z.string().default('gpt-4o-mini'),
  }).parse(req.body);
  await requireEntitlement(req.orgId!, 'evaluation_center');
  const result = await engineCall('/v1/evaluations/run', body, req.orgId!);
  const run = await prisma.evaluationRun.create({
    data: {
      organizationId: req.orgId!, datasetName: body.dataset, kind: 'evaluate',
      mode: result?.provenance === 'mock' ? 'mock' : 'live', result,
    },
  });
  res.status(201).json({ run, result });
}));

evaluationsRouter.post('/evaluations/optimize-prompts', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await requireEntitlement(req.orgId!, 'evaluation_center');
  const body = z.object({
    dataset: z.string().default('geo_smoke.jsonl'), iters: z.coerce.number().int().min(1).max(5).default(1),
    meta_model: z.string().default('gpt-4o-mini'),
  }).parse(req.body);
  const result = await engineCall('/v1/evaluations/optimize-prompts', body, req.orgId!);
  const run = await prisma.evaluationRun.create({
    data: { organizationId: req.orgId!, datasetName: body.dataset, kind: 'optimize_prompts', result },
  });
  res.status(201).json({ run, result });
}));

evaluationsRouter.get('/evaluations/history', asyncHandler(async (req, res) => {
  const rows = await prisma.evaluationRun.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 30 });
  res.json({ runs: rows });
}));
