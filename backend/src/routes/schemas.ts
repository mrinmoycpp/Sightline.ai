import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall, engineGet } from '../lib/engine';
import { requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const schemasRouter = Router();
schemasRouter.use(authenticate, requireOrg);

schemasRouter.get('/schemas/types', asyncHandler(async (_req, res) => {
  res.json(await engineGet('/v1/schema/types'));
}));

schemasRouter.post('/schemas/generate', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { schema_type, data, save, name } = z.object({
    schema_type: z.string(), data: z.record(z.any()).default({}), save: z.boolean().default(false), name: z.string().max(120).optional(),
  }).parse(req.body);
  const { limits } = await requireEntitlement(req.orgId!, 'full_schema_studio');
  let result = await engineCall('/v1/schema/generate', { schema_type, data });
  // Free plan: basic Organization/WebSite preview only, no persistence
  if (!limits.full_schema_studio && !['Organization', 'WebSite'].includes(schema_type)) {
    throw new AppError(402, 'Full Structured Data Studio requires a paid plan', 'plan_limit');
  }
  if (save) {
    const doc = await prisma.schemaDocument.create({
      data: { organizationId: req.orgId!, name: name || `${schema_type} schema`, schemaType: schema_type, document: result.json_ld, validation: result.validation },
    });
    result = { ...result, id: doc.id };
  }
  res.json(result);
}));

schemasRouter.post('/schemas/validate', asyncHandler(async (req, res) => {
  const { doc } = z.object({ doc: z.any() }).parse(req.body);
  res.json(await engineCall('/v1/schema/validate', { doc }));
}));

schemasRouter.get('/schemas', asyncHandler(async (req, res) => {
  const rows = await prisma.schemaDocument.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' } });
  res.json({ documents: rows });
}));

schemasRouter.delete('/schemas/:id', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await prisma.schemaDocument.deleteMany({ where: { id: req.params.id, organizationId: req.orgId! } });
  res.json({ deleted: true });
}));
