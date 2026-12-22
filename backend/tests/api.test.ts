import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';

process.env.DATABASE_URL = 'postgresql://sightline:sightline_dev@127.0.0.1:5432/sightline_test?schema=public';
process.env.ENGINE_URL = 'http://127.0.0.1:8011';
process.env.ENGINE_AUTH_TOKEN = 'test-engine-token';

const { createApp } = await import('../src/app');
const { prisma } = await import('../src/lib/prisma');
const app = createApp();

const SANDBOX_SECRET = 'sandbox-webhook-secret-test';

async function resetDb() {
  // Delete in FK-safe order via raw SQL TRUNCATE CASCADE
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "BackgroundJob","Report","UsageRecord","WebhookEvent","Payment","Subscription",
    "Plan","ProviderCredential","RuntimeConfig","CollectorConfig","MonitoringOutcome","MonitoringDecision",
    "MonitoringObservation","MonitoringSignal","MonitoringWorkspace","EvaluationRun","EvaluationDataset",
    "SchemaDocument","CompetitorSnapshot","Competitor","BatchJob","OptimizationVersion","OptimizationJob",
    "DriftBaseline","AuditFinding","CrawledPage","AuditRun","Website","ActivityLog","Invitation",
    "Membership","Organization","VerificationToken","Session","User" RESTART IDENTITY CASCADE
  `);
  await prisma.plan.createMany({
    data: [
      { id: 'free', name: 'Free', priceInr: 0, limits: { websites: 1, max_pages: 1, audits_per_month: 3, optimization_credits_per_month: 0, batch_optimization: false, competitors: 0, full_schema_studio: false, evaluation_center: false, monitoring: false, collectors: false, white_label_pdf: false, team_members: 1, workspaces: 1 } },
      { id: 'starter', name: 'Starter', priceInr: 1999, limits: { websites: 3, max_pages: 15, audits_per_month: 25, optimization_credits_per_month: 30, batch_optimization: false, competitors: 2, full_schema_studio: true, evaluation_center: false, monitoring: true, collectors: true, white_label_pdf: false, team_members: 2, workspaces: 1 } },
      { id: 'pro', name: 'Pro', priceInr: 4999, limits: { websites: 15, max_pages: 75, audits_per_month: 100, optimization_credits_per_month: 150, batch_optimization: true, competitors: 10, full_schema_studio: true, evaluation_center: true, monitoring: true, collectors: true, white_label_pdf: false, team_members: 5, workspaces: 3 } },
      { id: 'agency', name: 'Agency', priceInr: 12999, limits: { websites: 100, max_pages: 250, audits_per_month: 500, optimization_credits_per_month: 600, batch_optimization: true, competitors: 25, full_schema_studio: true, evaluation_center: true, monitoring: true, collectors: true, white_label_pdf: true, team_members: 25, workspaces: 20 } },
    ],
  });
  await prisma.organization.create({
    data: { id: '00000000-0000-4000-8000-000000000001', name: 'Public Anonymous Audits', slug: 'public-anonymous' },
  });
}

async function signup(email: string, name = 'Test Owner') {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/signup').send({ name, email, password: 'StrongPassword123!' });
  expect(res.status).toBe(201);
  return { agent, body: res.body, orgId: res.body.organizationId as string };
}

beforeAll(async () => {
  await resetDb();
});

beforeEach(async () => {
  await resetDb();
});

describe('health and public free audit', () => {
  it('reports engine + database health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.checks.db).toBe('ok');
    expect(res.body.checks.engine).toBe('ok');
    expect(res.body.checks.billingMode).toBe('sandbox');
  });

  it('lists seeded plans', async () => {
    const res = await request(app).get('/api/plans');
    expect(res.status).toBe(200);
    expect(res.body.plans.map((p: any) => p.id)).toEqual(['free', 'starter', 'pro', 'agency']);
    expect(res.body.billingMode).toBe('sandbox');
  });

  it('rejects SSRF targets on public audit and returns a claimable free report otherwise', async () => {
    const blocked = await request(app).post('/api/public/audit').send({ url: 'http://169.254.169.254/latest/meta-data/' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.code).toBe('engine_error');

    const ok = await request(app).post('/api/public/audit').send({ url: 'https://example.org/' });
    expect(ok.status).toBe(201);
    expect(ok.body.claimToken).toBeTruthy();
    expect(ok.body.scores.seo).toBeGreaterThanOrEqual(0);
    expect(ok.body.report.seo.method).toBe('observed');
    expect(ok.body.report.geo.ai_citations_observed).toBe(false);

    const fetched = await request(app).get(`/api/public/audit/${ok.body.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.scores).toEqual(ok.body.scores);
  });

  it('claims free report into the user workspace on signup', async () => {
    const free = await request(app).post('/api/public/audit').send({ url: 'https://example.org/' });
    const agent = request.agent(app);
    const signup = await agent.post('/api/auth/signup').send({
      name: 'Claimer', email: 'claimer@example.com', password: 'StrongPassword123!', claimToken: free.body.claimToken,
    });
    expect(signup.status).toBe(201);
    expect(signup.body.claimedAuditId).toBe(free.body.id);
    const audits = await agent.get('/api/audits');
    expect(audits.body.audits).toHaveLength(1);
    expect(audits.body.audits[0].claimToken).toBeUndefined();
    const websites = await agent.get('/api/websites');
    expect(websites.body.websites[0].domain).toBe('example.org');
  });
});

describe('authentication, RBAC and customer isolation', () => {
  it('blocks unauthenticated access and validates credentials', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'x' })).status).toBe(401);
    const { agent } = await signup('a@example.com');
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('a@example.com');
    expect((await agent.post('/api/auth/logout')).status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('supports email verification and password reset flows', async () => {
    const { agent, body } = await signup('flow@example.com');
    expect(body.emailDelivery).toBe('log_only');
    const verify = await prisma.verificationToken.findFirstOrThrow({ where: { userId: body.user.id, type: 'email_verify' } });
    // token is only stored hashed; exercise invalid token rejection
    expect((await request(app).post('/api/auth/verify-email').send({ token: 'invalid-token-value' })).status).toBe(400);
    expect((await request(app).post('/api/auth/forgot-password').send({ email: 'flow@example.com' })).status).toBe(200);
    expect((await agent.post('/api/auth/reset-password').send({ token: 'invalid-token-value', password: 'NewStrongPass123!' })).status).toBe(400);
    expect(verify.type).toBe('email_verify');
  });

  it('isolates organizations and enforces plan limits', async () => {
    const a = await signup('org-a@example.com', 'Org A');
    const b = await signup('org-b@example.com', 'Org B');
    const first = await a.agent.post('/api/audits/run').send({ url: 'https://example.org/', max_pages: 1 });
    expect(first.status).toBe(201);
    const second = await a.agent.post('/api/audits/run').send({ url: 'https://example.net/', max_pages: 1 });
    expect(second.status).toBe(402); // Free plan allows 1 website; second domain requires upgrade
    // Org B must not see Org A's audit
    expect((await b.agent.get(`/api/audits/${first.body.audit.id}`)).status).toBe(404);
    expect((await b.agent.get('/api/audits')).body.audits).toHaveLength(0);
    // Free plan advanced features blocked
    expect((await a.agent.post('/api/competitors').send({ url: 'https://competitor.example/' })).status).toBe(402);
    expect((await a.agent.post('/api/monitoring/workspaces').send({ name: 'Watch' })).status).toBe(402);
    expect((await a.agent.post('/api/evaluations/run').send({})).status).toBe(402);
    expect((await a.agent.post('/api/collectors/run').send({ collector: 'serp', fixture: 'serp_brave_response.json' })).status).toBe(402);
    expect((await a.agent.post('/api/schemas/generate').send({ schema_type: 'FAQPage', data: { name: 'FAQ' } })).status).toBe(402);
  });

  it('enforces RBAC on team invites and settings keys', async () => {
    const owner = await signup('owner@example.com');
    const viewer = await signup('viewer@example.com');
    expect((await owner.agent.post('/api/orgs/invites').send({ email: 'viewer@example.com', role: 'viewer' })).status).toBe(402);
    const order = await owner.agent.post('/api/billing/checkout').send({ planId: 'starter' });
    await owner.agent.post('/api/billing/sandbox/pay').send({ orderId: order.body.orderId, planId: 'starter' });
    const invite = await owner.agent.post('/api/orgs/invites').send({ email: 'viewer@example.com', role: 'viewer' });
    expect(invite.status).toBe(201);
    const accept = await viewer.agent.post('/api/orgs/invites/accept').send({ token: new URL(invite.body.inviteUrl).searchParams.get('token') });
    expect(accept.status).toBe(200);
    const headers = { 'X-Organization-Id': owner.orgId };
    expect((await viewer.agent.put('/api/settingskeys/openai_api_key').set(headers).send({ value: 'sk-secret' })).status).toBe(404);
    expect((await viewer.agent.put('/api/settings/keys/openai_api_key').set(headers).send({ value: 'sk-secret' })).status).toBe(403);
    const saved = await owner.agent.put('/api/settings/keys/openai_api_key').send({ value: 'sk-test-123456' });
    expect(saved.status).toBe(200);
    expect(saved.body.masked).toBe('••••3456');
    const readback = await owner.agent.get('/api/settings/keys');
    expect(JSON.stringify(readback.body)).not.toContain('sk-test-123456');
    // Raw secrets are never returned to the browser; only configuration flags.
    const aiCfg = await owner.agent.get('/api/settings/ai');
    expect(aiCfg.body.hasOpenAiKey).toBe(true);
    expect(JSON.stringify(aiCfg.body)).not.toContain('sk-test-123456');
  });
});

describe('payments, entitlements and advanced modules', () => {
  it('requires a valid server-side signature and never trusts frontend payment claims', async () => {
    const user = await signup('pay@example.com');
    const checkout = await user.agent.post('/api/billing/checkout').send({ planId: 'pro' });
    expect(checkout.status).toBe(200);
    expect(checkout.body.mode).toBe('sandbox');
    expect(checkout.body.orderId).toMatch(/^order_sandbox_/);

    const forged = await user.agent.post('/api/billing/verify').send({
      order_id: checkout.body.orderId, payment_id: 'pay_forged', signature: 'bad-signature', plan_id: 'pro',
    });
    expect(forged.status).toBe(400);
    expect(forged.body.code).toBe('invalid_signature');

    const before = await user.agent.get('/api/billing/overview');
    expect(before.body.plan).toBe('free');

    const paid = await user.agent.post('/api/billing/sandbox/pay').send({
      orderId: checkout.body.orderId, planId: 'pro',
    });
    expect(paid.status).toBe(200);
    expect(paid.body.subscription.planId).toBe('pro');

    const after = await user.agent.get('/api/billing/overview');
    expect(after.body.plan).toBe('Pro');
    expect(after.body.limits.max_pages).toBe(75);

    // Webhook rejects bad HMAC, accepts valid and deduplicates
    const payload = JSON.stringify({ id: 'evt_test_1', event: 'payment.captured', payload: { payment: { entity: { notes: { organizationId: user.orgId, planId: 'pro' } } } } });
    const badSig = crypto.createHmac('sha256', SANDBOX_SECRET).update(payload + 'x').digest('hex');
    expect((await request(app).post('/api/billing/webhooks/razorpay').set('x-razorpay-signature', badSig).send(payload)).status).toBe(401);
    const goodSig = crypto.createHmac('sha256', SANDBOX_SECRET).update(payload).digest('hex');
    expect((await request(app).post('/api/billing/webhooks/razorpay').set('x-razorpay-signature', goodSig).send(payload)).status).toBe(200);
    const dup = await request(app).post('/api/billing/webhooks/razorpay').set('x-razorpay-signature', goodSig).send(payload);
    expect(dup.body.duplicate).toBe(true);
  });

  it('runs full paid journey: deep audit, optimization, schema, competitors, monitoring, collectors, evaluation, reports', async () => {
    const user = await signup('journey@example.com');
    const checkout = await user.agent.post('/api/billing/checkout').send({ planId: 'agency' });
    await user.agent.post('/api/billing/sandbox/pay').send({ orderId: checkout.body.orderId, planId: 'agency' });

    const audit = await user.agent.post('/api/audits/run').send({ url: 'https://example.org/', max_pages: 1 });
    expect(audit.status).toBe(201);
    const dashboard = await user.agent.get('/api/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.plan).toBe('Agency');

    const opt = await user.agent.post('/api/optimizations').send({
      auditId: audit.body.audit.id,
      content: '---\ntitle: Best Running Shoes\ndescription: Durable running shoes for daily training with 12mm drop and 280g weight.\n---\n\n# Best Running Shoes\n\nThese durable running shoes are built for daily training. They weigh 280g and feature a 12mm drop.\n',
    });
    expect(opt.status).toBe(201);
    expect(opt.body.result.fidelity.status).toBe('passed');
    expect((await user.agent.post(`/api/optimizations/${opt.body.job.id}/decision`).send({ decision: 'accepted' })).status).toBe(200);

    const schema = await user.agent.post('/api/schemas/generate').send({ schema_type: 'FAQPage', data: { name: 'FAQ' }, save: true });
    expect(schema.status).toBe(200);
    expect((await user.agent.get('/api/schemas')).body.documents).toHaveLength(1);

    const comp = await user.agent.post('/api/competitors').send({ url: 'https://example.com/' });
    expect(comp.status).toBe(201);
    const compare = await user.agent.post('/api/competitors/compare').send({ targetUrl: 'https://example.org/' });
    expect(compare.status).toBe(200);
    expect(compare.body.result.domains).toHaveLength(2);

    const ws = await user.agent.post('/api/monitoring/workspaces').send({ name: 'Brand Watch' });
    expect(ws.status).toBe(201);
    expect((await user.agent.post(`/api/monitoring/workspaces/${ws.body.workspace.id}/doctor`)).status).toBe(200);
    expect((await user.agent.post(`/api/monitoring/workspaces/${ws.body.workspace.id}/signals`).send({ fingerprint: 'fp-1', payload: { source: 'test' } })).status).toBe(200);

    const col = await user.agent.post('/api/collectors/run').send({ collector: 'serp', queries: ['best running shoes'], fixture: 'serp_brave_response.json', target_domain: 'example.org' });
    expect(col.status).toBe(200);
    expect(col.body.mode).toBe('fixture');
    expect((await user.agent.get('/api/collectors/observations')).body.observations.length).toBeGreaterThan(0);

    const ev = await user.agent.post('/api/evaluations/run').send({ dataset: 'geo_smoke.jsonl', limit: 2 });
    expect(ev.status).toBe(201);
    expect(ev.body.run.mode).toBe('mock');

    for (const [kind, sourceId, format] of [['audit', audit.body.audit.id, 'pdf'], ['optimization', opt.body.job.id, 'md'], ['competitor', undefined, 'csv'], ['evaluation', undefined, 'json']] as const) {
      const rep = await user.agent.post('/api/reports/generate').send({ kind, sourceId, format, whiteLabel: format === 'pdf' });
      expect(rep.status).toBe(201);
      const dl = await user.agent.get(rep.body.downloadUrl);
      expect(dl.status).toBe(200);
      const size = Buffer.isBuffer(dl.body) ? dl.body.length : Buffer.byteLength(dl.text || JSON.stringify(dl.body || ''));
      expect(size).toBeGreaterThan(20);
    }
  });
});
