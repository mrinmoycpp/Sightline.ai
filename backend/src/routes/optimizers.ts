import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { engineCall } from '../lib/engine';
import { incrementUsage, requireEntitlement } from '../lib/entitlement';
import { prisma } from '../lib/prisma';
import { enqueueBackground } from '../lib/queue';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const optimizersRouter = Router();
optimizersRouter.use(authenticate, requireOrg);

const optimizeSchema = z.object({
  content: z.string().max(120000).optional(),
  auditId: z.string().optional(),
  pageUrl: z.string().optional(),
  url: z.string().optional(),
  query: z.string().max(200).optional(),
  schema_type: z.enum(['Article', 'Product', 'Organization', 'LocalBusiness', 'Service', 'FAQPage', 'BreadcrumbList', 'WebSite', 'SoftwareApplication', 'HowTo', 'Review']).default('Article'),
  content_type: z.enum(['auto', 'product', 'article']).default('auto'),
  export_format: z.enum(['markdown', 'html']).default('markdown'),
  allow_lossy: z.boolean().default(false),
});

async function resolveContent(body: z.infer<typeof optimizeSchema>, organizationId: string): Promise<{ content: string; source: string; auditId?: string }> {
  if (body.content && body.content.length >= 40) {
    return { content: body.content, source: body.url || 'editor', auditId: body.auditId };
  }
  if (!body.auditId) throw new AppError(400, 'Provide content or select a crawled audit page', 'missing_content');
  const audit = await prisma.auditRun.findFirst({ where: { id: body.auditId, organizationId }, include: { pages: true } });
  if (!audit) throw new AppError(404, 'Audit not found', 'not_found');
  const page = body.pageUrl
    ? audit.pages.find((p) => p.url === body.pageUrl)
    : audit.pages[0];
  if (!page) throw new AppError(404, 'Crawled page not found in audit', 'not_found');
  const data = page.data as any;
  const content = `---\ntitle: ${(data.title || 'Untitled').replace(/:/g, ' - ')}\ndescription: ${(data.meta_description || '').replace(/:/g, ' - ')}\n---\n\n# ${data.title || 'Untitled'}\n\n${data.markdown || data.full_text || ''}`;
  if (content.length < 60) throw new AppError(400, 'Crawled page has too little text to optimize', 'insufficient_content');
  return { content, source: page.url, auditId: audit.id };
}

optimizersRouter.post('/optimizations', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const body = optimizeSchema.parse(req.body);
  await requireEntitlement(req.orgId!, 'optimizations');
  const { content, source, auditId } = await resolveContent(body, req.orgId!);
  const result = await engineCall('/v1/optimize', {
    content, source, query: body.query, schema_type: body.schema_type,
    content_type: body.content_type, export_format: body.export_format, allow_lossy: body.allow_lossy,
  }, req.orgId!);
  await incrementUsage(req.orgId!, 'optimizations');
  const job = await prisma.optimizationJob.create({
    data: {
      organizationId: req.orgId!, auditId, url: source, status: 'completed', content,
      result, fidelityStatus: result.fidelity?.status, decision: 'pending',
      versions: { create: [{ version: 1, content: result.rewritten_description || content, provenance: result.ranker_provenance || 'ai_assessment' }] },
    },
  });
  res.status(201).json({ job, result });
}));

optimizersRouter.get('/optimizations', asyncHandler(async (req, res) => {
  const jobs = await prisma.optimizationJob.findMany({
    where: { organizationId: req.orgId! }, orderBy: { createdAt: 'desc' }, take: 50,
    select: { id: true, url: true, status: true, fidelityStatus: true, decision: true, createdAt: true },
  });
  res.json({ jobs });
}));

optimizersRouter.get('/optimizations/:id', asyncHandler(async (req, res) => {
  const job = await prisma.optimizationJob.findFirst({
    where: { id: req.params.id, organizationId: req.orgId! }, include: { versions: true },
  });
  if (!job) throw new AppError(404, 'Optimization not found', 'not_found');
  res.json({ job });
}));

optimizersRouter.post('/optimizations/:id/decision', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const { decision } = z.object({ decision: z.enum(['accepted', 'rejected']) }).parse(req.body);
  const job = await prisma.optimizationJob.findFirst({ where: { id: req.params.id, organizationId: req.orgId! } });
  if (!job) throw new AppError(404, 'Optimization not found', 'not_found');
  const updated = await prisma.optimizationJob.update({ where: { id: job.id }, data: { decision } });
  res.json({ job: updated, note: 'Decision recorded locally. Sightline never publishes changes to your website.' });
}));

optimizersRouter.get('/optimizations/:id/export', asyncHandler(async (req, res) => {
  const format = String(req.query.format || 'markdown');
  const job = await prisma.optimizationJob.findFirst({ where: { id: req.params.id, organizationId: req.orgId! } });
  if (!job) throw new AppError(404, 'Optimization not found', 'not_found');
  const result = job.result as any;
  if (format === 'json') {
    res.setHeader('content-disposition', `attachment; filename="optimization-${job.id}.json"`);
    res.json({ job, result });
    return;
  }
  res.setHeader('content-type', format === 'html' ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="optimization-${job.id}.${format === 'html' ? 'html' : 'md'}"`);
  res.send(result?.report_markdown || result?.optimized_markdown || result?.rewritten_description || job.content);
}));

const batchSchema = z.object({
  urls: z.array(z.string().min(4).max(2048)).min(1).max(50),
  query: z.string().max(200).optional(),
  schema_type: z.string().default('Article'),
});

optimizersRouter.post('/batches', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  const body = batchSchema.parse(req.body);
  const { limits } = await requireEntitlement(req.orgId!, 'batch_optimization');
  await requireEntitlement(req.orgId!, 'optimizations', body.urls.length);
  if (body.urls.length > limits.optimization_credits_per_month) {
    throw new AppError(402, 'Batch exceeds your monthly optimization credits', 'plan_limit');
  }
  const orgId = req.orgId!;
  const batch = await enqueueBackground(orgId, 'batch_optimization', { urls: body.urls }, async (progress) => {
    const batchRow = await prisma.batchJob.create({
      data: { organizationId: orgId, urls: body.urls, status: 'running', total: body.urls.length },
    });
    const results: any[] = [];
    for (let i = 0; i < body.urls.length; i++) {
      const url = body.urls[i];
      try {
        const analysis = await engineCall('/v1/analyze', { url, max_pages: 1, max_depth: 0 }, orgId, 45000);
        const page = analysis.crawl?.pages?.[0] || {};
        const content = `---\ntitle: ${(page.title || 'Untitled').replace(/:/g, ' - ')}\ndescription: ${(page.meta_description || '').replace(/:/g, ' - ')}\n---\n\n# ${page.title || 'Untitled'}\n\n${page.markdown || page.full_text || ''}`;
        const optimized = content.length >= 60
          ? await engineCall('/v1/optimize', { content, source: url, schema_type: body.schema_type }, orgId)
          : null;
        if (optimized) {
          await prisma.optimizationJob.create({
            data: {
              organizationId: orgId, url, status: 'completed', content,
              result: optimized, fidelityStatus: optimized.fidelity?.status, decision: 'pending',
            },
          });
          await incrementUsage(orgId, 'optimizations');
        }
        results.push({ url, status: optimized ? 'completed' : 'insufficient_content', seo: analysis.seo?.score, fidelity: optimized?.fidelity?.status });
      } catch (err: any) {
        results.push({ url, status: 'failed', error: err?.message || 'Unknown error' });
      }
      await prisma.batchJob.update({ where: { id: batchRow.id }, data: { completed: i + 1, results } });
      await progress(Math.round(((i + 1) / body.urls.length) * 100));
    }
    await prisma.batchJob.update({ where: { id: batchRow.id }, data: { status: 'completed', results } });
    return { batchJobId: batchRow.id, completed: results.length, results };
  });
  res.status(202).json({ job: batch });
}));

optimizersRouter.get('/batches', asyncHandler(async (req, res) => {
  const rows = await prisma.backgroundJob.findMany({
    where: { organizationId: req.orgId!, type: 'batch_optimization' }, orderBy: { createdAt: 'desc' }, take: 30,
  });
  res.json({ batches: rows });
}));

optimizersRouter.get('/batches/:id', asyncHandler(async (req, res) => {
  const row = await prisma.backgroundJob.findFirst({ where: { id: req.params.id, organizationId: req.orgId!, type: 'batch_optimization' } });
  if (!row) throw new AppError(404, 'Batch job not found', 'not_found');
  res.json({ batch: row });
}));

optimizersRouter.post('/gaps/plan', requireRole('owner', 'admin', 'editor'), asyncHandler(async (req, res) => {
  await requireEntitlement(req.orgId!, 'optimizations');
  const { rows, project } = z.object({ rows: z.array(z.record(z.any())).min(1), project: z.record(z.any()) }).parse(req.body);
  const plan = await engineCall('/v1/gaps/plan', { rows, project }, req.orgId!);
  res.json({ plan });
}));
