import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { corsOrigins, env, isProd } from './config/env';
import { billingMode } from './lib/billing';
import { errorHandler } from './lib/errors';
import { hashIp } from './lib/http';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { queueMode } from './lib/queue';
import { publicRouter } from './routes/public';
import { authRouter } from './routes/auth';
import { orgsRouter } from './routes/orgs';
import { auditsRouter } from './routes/audits';
import { optimizersRouter } from './routes/optimizers';
import { competitorsRouter } from './routes/competitors';
import { schemasRouter } from './routes/schemas';
import { evaluationsRouter } from './routes/evaluations';
import { monitoringRouter } from './routes/monitoring';
import { collectorsRouter } from './routes/collectors';
import { settingsRouter } from './routes/settings';
import { reportsRouter } from './routes/reports';
import { billingRouter } from './routes/billing';

export function createApp() {
  const app = express();
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
  app.use(cors({ origin: corsOrigins(), credentials: true }));

  // Razorpay webhook requires the exact raw body for HMAC verification.
  app.use('/api/billing/webhooks/razorpay', express.raw({ type: '*/*', limit: '1mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.use((req, _res, next) => {
    if (isProd) logger.info('request', { method: req.method, path: req.path, ipHash: hashIp(req.ip || 'unknown') });
    next();
  });

  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isProd ? 300 : 2000,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => hashIp(req.ip || 'unknown'),
  });

  app.get('/api/health', async (_req, res) => {
    const checks: Record<string, string> = { api: 'ok', queue: queueMode(), billingMode: billingMode() };
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.db = 'ok';
    } catch {
      checks.db = 'down';
    }
    try {
      const r = await fetch(`${env.ENGINE_URL.replace(/\/$/, '')}/health`, {
        headers: { 'X-Engine-Token': env.ENGINE_AUTH_TOKEN },
        signal: AbortSignal.timeout(3000),
      });
      checks.engine = r.ok ? 'ok' : 'down';
    } catch {
      checks.engine = 'down';
    }
    const healthy = checks.db === 'ok';
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks, timestamp: new Date().toISOString() });
  });
  app.get('/health', (_req, res) => res.redirect('/api/health'));

  app.use('/api', globalLimiter);
  app.use('/api', publicRouter);
  app.use('/api', authRouter);
  app.use('/api', billingRouter);
  app.use('/api', orgsRouter);
  app.use('/api', auditsRouter);
  app.use('/api', optimizersRouter);
  app.use('/api', competitorsRouter);
  app.use('/api', schemasRouter);
  app.use('/api', evaluationsRouter);
  app.use('/api', monitoringRouter);
  app.use('/api', collectorsRouter);
  app.use('/api', settingsRouter);
  app.use('/api', reportsRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));
  app.use(errorHandler);
  return app;
}
