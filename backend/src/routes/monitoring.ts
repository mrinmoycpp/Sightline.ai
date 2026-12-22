import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const monitoringRouter = Router();
monitoringRouter.use(authenticate, requireOrg);

async function ownedWorkspace(organizationId: string, id: string) {
  const ws = await prisma.monitoringWorkspace.findFirst({ where: { id, organizationId } });
  if (!ws) throw new AppError(404, 'Monitoring workspace not found', 'not_found');
  return ws;
}

monitoringRouter.get('/monitoring/workspaces', asyncHandler(async (req, res) => {
  const rows = await prisma.monitoringWorkspace.findMany({
    where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' },
    include: { _count: { select: { signals: true, decisions: true, outcomes: true, observations: true } } },
  });
  res.json({ workspaces: rows });
}));

monitoringRouter.post('/monitoring/workspaces', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await requireEntitlement(req.orgId!, 'monitoring');
  const { name, charter, config, domain } = z.object({
    name: z.string().min(2).max(100),
    charter: z.string().max(20000).optional(),
    config: z.record(z.any()).optional(),
    domain: z.string().max(200).optional(),
  }).parse(req.body);
  const engineId = `org-${req.orgId!.replace(/-/g, '').slice(0, 8)}-${Date.now().toString(36)}`;
  await engineCall('/v1/monitoring/bootstrap', { workspace_id: engineId, charter, config }, req.orgId!);
  const ws = await prisma.monitoringWorkspace.create({
    data: { organizationId: req.orgId!, name, engineId, ...(config ? { config } : {}) },
  });
  res.status(201).json({ workspace: ws });
}));

monitoringRouter.get('/monitoring/workspaces/:id', asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const [signals, decisions, outcomes, observations] = await Promise.all([
    prisma.monitoringSignal.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.monitoringDecision.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.monitoringOutcome.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.monitoringObservation.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
  ]);
  res.json({ workspace: ws, signals, decisions, outcomes, observations });
}));

monitoringRouter.post('/monitoring/workspaces/:id/doctor', asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const result = await engineCall('/v1/monitoring/doctor', { workspace_id: ws.engineId }, req.orgId!);
  res.json(result);
}));

monitoringRouter.post('/monitoring/workspaces/:id/decide', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  await requireEntitlement(req.orgId!, 'monitoring');
  const { dry_run } = z.object({ dry_run: z.boolean().default(false) }).parse(req.body || {});
  const result = await engineCall('/v1/monitoring/decide', { workspace_id: ws.engineId, dry_run }, req.orgId!);
  if (!dry_run && result.action) {
    await prisma.monitoringDecision.create({ data: { workspaceId: ws.id, kind: result.action.kind, payload: result } });
  }
  res.json(result);
}));

monitoringRouter.get('/monitoring/workspaces/:id/ledger', asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const result = await engineCall('/v1/monitoring/ledger', { workspace_id: ws.engineId }, req.orgId!);
  res.json(result);
}));

monitoringRouter.post('/monitoring/workspaces/:id/outcomes/mark', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const { ledger_id, status, note } = z.object({ ledger_id: z.string(), status: z.enum(['applied', 'withdrawn']), note: z.string().default('') }).parse(req.body);
  const result = await engineCall('/v1/monitoring/mark', { workspace_id: ws.engineId, ledger_id, status, note }, req.orgId!);
  await prisma.monitoringOutcome.create({ data: { workspaceId: ws.id, ledgerId: ledger_id, status, note } });
  res.json(result);
}));

monitoringRouter.post('/monitoring/workspaces/:id/signals', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const { fingerprint, payload } = z.object({ fingerprint: z.string().min(4).max(300), payload: z.record(z.any()) }).parse(req.body);
  const signal = await prisma.monitoringSignal.upsert({
    where: { workspaceId_fingerprint: { workspaceId: ws.id, fingerprint } },
    create: { workspaceId: ws.id, fingerprint, payload },
    update: { payload },
  });
  res.json({ signal, deduplicated: signal.createdAt.getTime() < Date.now() - 2000 });
}));

monitoringRouter.get('/monitoring/workspaces/:id/timeline', asyncHandler(async (req, res) => {
  const ws = await ownedWorkspace(req.orgId!, req.params.id);
  const engineLog = await engineCall('/v1/monitoring/log', { workspace_id: ws.engineId }, req.orgId!).catch(() => ({ log: [] }));
  res.json({ timeline: engineLog.log, decisions: await prisma.monitoringDecision.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: 'asc' } }) });
}));

monitoringRouter.delete('/monitoring/workspaces/:id', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  await prisma.monitoringWorkspace.deleteMany({ where: { id: req.params.id, organizationId: req.orgId! } });
  res.json({ deleted: true });
}));
