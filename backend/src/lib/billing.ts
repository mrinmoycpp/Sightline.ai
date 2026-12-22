import crypto from 'crypto';
import { env } from '../config/env';
import { verifyHmac } from './crypto';
import { AppError } from './errors';
import { prisma } from './prisma';

export function billingMode(): 'live' | 'sandbox' {
  return env.RAZORPAY_MODE === 'live' && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'live' : 'sandbox';
}

export function webhookSecret(): string {
  const mode = billingMode();
  return mode === 'live' ? (env.RAZORPAY_WEBHOOK_SECRET || '') : (env.SANDBOX_WEBHOOK_SECRET || 'sandbox-webhook-secret-dev-only');
}

function checkoutSecret(): string {
  const mode = billingMode();
  return mode === 'live' ? (env.RAZORPAY_KEY_SECRET || '') : webhookSecret();
}

export async function createCheckoutOrder(organizationId: string, planId: string) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan || !plan.active || plan.priceInr <= 0) throw new AppError(400, 'Invalid paid plan', 'invalid_plan');
  const amount = plan.priceInr * 100; // paise
  const mode = billingMode();

  let orderId = `order_sandbox_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  if (mode === 'live') {
    const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({ amount, currency: 'INR', receipt: `${organizationId}:${planId}`, notes: { organizationId, planId } }),
    });
    const data: any = await res.json();
    if (!res.ok) throw new AppError(502, data?.error?.description || 'Razorpay order creation failed', 'razorpay_error');
    orderId = data.id;
  }

  const payment = await prisma.payment.create({
    data: { organizationId, razorpayOrderId: orderId, amount, currency: 'INR', status: 'created', mode },
  });
  return {
    mode,
    orderId,
    amount,
    currency: 'INR',
    keyId: mode === 'live' ? env.RAZORPAY_KEY_ID : 'sandbox',
    plan: { id: plan.id, name: plan.name, priceInr: plan.priceInr },
    paymentId: payment.id,
  };
}

export async function activateSubscription(organizationId: string, planId: string, paymentId?: string, razorpaySubId?: string) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new AppError(400, 'Unknown plan', 'invalid_plan');
  const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const existing = await prisma.subscription.findFirst({
    where: { organizationId, status: { in: ['active', 'trialing', 'past_due'] } },
    orderBy: { createdAt: 'desc' },
  });
  const sub = existing
    ? await prisma.subscription.update({
        where: { id: existing.id },
        data: { planId, status: 'active', currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false,
                ...(razorpaySubId ? { razorpaySubId } : {}) },
      })
    : await prisma.subscription.create({
        data: { organizationId, planId, status: 'active', currentPeriodEnd: periodEnd, razorpaySubId },
      });
  if (paymentId) {
    await prisma.payment.update({ where: { id: paymentId }, data: { status: 'captured', subscriptionId: sub.id } });
  }
  return sub;
}

/** Never trust frontend payment success state — requires a valid HMAC signature. */
export async function verifyCheckout(
  organizationId: string,
  input: { order_id: string; payment_id: string; signature: string; plan_id: string },
) {
  const expectedPayload = `${input.order_id}|${input.payment_id}`;
  if (!verifyHmac(checkoutSecret(), expectedPayload, input.signature)) {
    throw new AppError(400, 'Payment signature verification failed', 'invalid_signature');
  }
  const payment = await prisma.payment.findFirst({
    where: { razorpayOrderId: input.order_id, organizationId },
  });
  if (!payment) throw new AppError(400, 'Order not found for this workspace', 'invalid_order');
  if (payment.status === 'captured') return activateSubscription(organizationId, input.plan_id, payment.id);
  await prisma.payment.update({
    where: { id: payment.id },
    data: { razorpayPaymentId: input.payment_id, status: 'captured' },
  });
  return activateSubscription(organizationId, input.plan_id, payment.id);
}

/** Server-side sandbox payment simulator. Produces the same signed checkout payload as live Razorpay. */
export async function sandboxPay(organizationId: string, orderId: string, planId: string) {
  if (billingMode() !== 'sandbox') throw new AppError(403, 'Sandbox simulator disabled in live mode', 'sandbox_disabled');
  const payment = await prisma.payment.findFirst({ where: { razorpayOrderId: orderId, organizationId } });
  if (!payment || payment.status !== 'created') throw new AppError(400, 'Pending sandbox order not found', 'invalid_order');
  const paymentId = `pay_sandbox_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const signature = crypto.createHmac('sha256', checkoutSecret()).update(`${orderId}|${paymentId}`).digest('hex');
  return verifyCheckout(organizationId, { order_id: orderId, payment_id: paymentId, signature, plan_id: planId });
}

export async function handleWebhook(rawBody: string, signature: string): Promise<{ received: boolean; eventId?: string; duplicate?: boolean }> {
  if (!verifyHmac(webhookSecret(), rawBody, signature)) {
    throw new AppError(401, 'Webhook signature verification failed', 'invalid_webhook_signature');
  }
  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    throw new AppError(400, 'Invalid webhook JSON', 'invalid_webhook');
  }
  const eventId = event?.id || crypto.randomUUID();
  const existing = await prisma.webhookEvent.findUnique({ where: { eventId } });
  if (existing) return { received: true, eventId, duplicate: true };

  const entity = event?.payload?.payment?.entity || event?.payload?.subscription?.entity || {};
  const notes = entity?.notes || {};
  const organizationId: string | undefined = notes.organizationId || entity?.receipt?.split(':')[0];
  const type: string = event?.event || 'unknown';

  if (organizationId) {
    if (type === 'payment.captured' || type === 'subscription.charged') {
      const planId = notes.planId || (await prisma.plan.findFirst({ where: { name: 'starter' } }))?.id;
      if (planId) {
        await activateSubscription(organizationId, planId, undefined, entity?.id);
      }
    } else if (type === 'payment.failed') {
      await prisma.subscription.updateMany({
        where: { organizationId, status: 'active' },
        data: { status: 'past_due' },
      });
    } else if (type === 'subscription.cancelled' || type === 'subscription.halted') {
      await prisma.subscription.updateMany({
        where: { organizationId, razorpaySubId: entity?.id },
        data: { status: 'canceled', cancelAtPeriodEnd: true },
      });
    }
  }
  await prisma.webhookEvent.create({ data: { eventId, type, payload: event } });
  return { received: true, eventId };
}
