import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import {
  billingMode, createCheckoutOrder, handleWebhook, sandboxPay, verifyCheckout,
} from '../lib/billing';
import { effectiveLimits } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const billingRouter = Router();

// Public Razorpay webhook — verified via HMAC over the raw request body.
billingRouter.post('/billing/webhooks/razorpay', asyncHandler(async (req, res) => {
  const signature = String(req.headers['x-razorpay-signature'] || '');
  const raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
  const result = await handleWebhook(raw, signature);
  res.json(result);
}));

billingRouter.use(authenticate, requireOrg);

billingRouter.get('/billing/overview', asyncHandler(async (req, res) => {
  const [subscription, payments, state] = await Promise.all([
    prisma.subscription.findFirst({ where: { organizationId: req.orgId! }, include: { plan: true }, orderBy: { createdAt: 'desc' } }),
    prisma.payment.findMany({ where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 30 }),
    effectiveLimits(req.orgId!),
  ]);
  res.json({
    mode: billingMode(),
    subscription,
    payments,
    plan: state.plan?.name || 'free',
    limits: state.limits,
    usage: await prisma.usageRecord.findMany({ where: { organizationId: req.orgId! } }),
  });
}));

billingRouter.post('/billing/checkout', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const { planId } = z.object({ planId: z.string() }).parse(req.body);
  const order = await createCheckoutOrder(req.orgId!, planId);
  await prisma.activityLog.create({ data: { organizationId: req.orgId!, userId: req.user!.id, action: 'checkout_created', resource: planId, detail: order } });
  res.json(order);
}));

billingRouter.post('/billing/verify', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const body = z.object({
    order_id: z.string(), payment_id: z.string(), signature: z.string(), plan_id: z.string(),
  }).parse(req.body);
  const subscription = await verifyCheckout(req.orgId!, body);
  await prisma.activityLog.create({ data: { organizationId: req.orgId!, userId: req.user!.id, action: 'payment_verified', resource: body.order_id } });
  res.json({ verified: true, subscription });
}));

billingRouter.post('/billing/sandbox/pay', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const { orderId, planId } = z.object({ orderId: z.string(), planId: z.string() }).parse(req.body);
  const subscription = await sandboxPay(req.orgId!, orderId, planId);
  await prisma.activityLog.create({ data: { organizationId: req.orgId!, userId: req.user!.id, action: 'sandbox_payment', resource: orderId } });
  res.json({ verified: true, mode: 'sandbox', note: 'Sandbox payment. No real charge was made.', subscription });
}));

billingRouter.post('/billing/cancel', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const sub = await prisma.subscription.findFirst({ where: { organizationId: req.orgId!, status: 'active' } });
  if (!sub) throw new AppError(404, 'No active subscription', 'not_found');
  const updated = await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
  res.json({ subscription: updated });
}));

billingRouter.post('/billing/change-plan', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  // Upgrades/downgrades require a fresh verified payment via /billing/checkout + /verify.
  const { planId } = z.object({ planId: z.string() }).parse(req.body);
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan || !plan.active) throw new AppError(400, 'Invalid plan', 'invalid_plan');
  const order = await createCheckoutOrder(req.orgId!, planId);
  res.json({ message: 'Complete verified checkout to apply the plan change', order });
}));
