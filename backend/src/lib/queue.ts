import { Worker, Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';
import { prisma } from './prisma';

type JobFn = (progress: (pct: number) => Promise<void>) => Promise<unknown>;

let redis: IORedis | null = null;
let queue: Queue | null = null;
let worker: Worker | null = null;
const handlers = new Map<string, JobFn>();

export async function initQueue(): Promise<'bullmq' | 'in_process'> {
  try {
    const client = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true, retryStrategy: () => null });
    await client.connect();
    await client.ping();
    redis = client;
    queue = new Queue('sightline-jobs', { connection: client });
    worker = new Worker(
      'sightline-jobs',
      async (job) => {
        const fn = handlers.get(job.data.jobId);
        if (!fn) throw new Error(`No in-memory handler for ${job.data.jobId} (worker restart required)`);
        return fn(async (pct) => {
          await job.updateProgress(pct);
          await prisma.backgroundJob.update({ where: { id: job.data.jobId }, data: { progress: pct } });
        });
      },
      { connection: client, concurrency: 3 },
    );
    worker.on('completed', async (job, value) => {
      await prisma.backgroundJob.update({
        where: { id: job.data.jobId },
        data: { status: 'completed', progress: 100, result: (value as any) ?? null },
      }).catch(() => undefined);
    });
    worker.on('failed', async (job, err) => {
      if (!job) return;
      await prisma.backgroundJob.update({
        where: { id: job.data.jobId },
        data: { status: 'failed', error: err?.message || 'Unknown error' },
      }).catch(() => undefined);
    });
    logger.info('queue_ready', { mode: 'bullmq' });
    return 'bullmq';
  } catch {
    redis?.disconnect();
    redis = null;
    queue = null;
    worker = null;
    logger.warn('queue_ready', { mode: 'in_process', reason: 'Redis unavailable; using in-process async runner' });
    return 'in_process';
  }
}

export function queueMode(): 'bullmq' | 'in_process' {
  return queue ? 'bullmq' : 'in_process';
}

export async function closeQueue(): Promise<void> {
  await worker?.close();
  await queue?.close();
  redis?.disconnect();
}

/** Persist job lifecycle in PostgreSQL and dispatch via BullMQ or in-process runner. */
export async function enqueueBackground(
  organizationId: string,
  type: string,
  payload: unknown,
  fn: JobFn,
): Promise<{ id: string; status: string; mode: string }> {
  const row = await prisma.backgroundJob.create({
    data: { organizationId, type, status: 'queued', payload: payload as any },
  });
  handlers.set(row.id, fn);

  const progress = async (pct: number) => {
    await prisma.backgroundJob.update({ where: { id: row.id }, data: { progress: Math.max(0, Math.min(100, pct)) } });
  };

  if (queue) {
    await queue.add(type, { jobId: row.id }, { jobId: row.id, removeOnComplete: 100, removeOnFail: 100 });
  } else {
    setImmediate(async () => {
      await prisma.backgroundJob.update({ where: { id: row.id }, data: { status: 'running' } });
      try {
        const result = await fn(progress);
        await prisma.backgroundJob.update({ where: { id: row.id }, data: { status: 'completed', progress: 100, result: (result as any) ?? null } });
      } catch (err: any) {
        logger.error('background_job_failed', { jobId: row.id, type, error: err?.message });
        await prisma.backgroundJob.update({ where: { id: row.id }, data: { status: 'failed', error: err?.message || 'Unknown error' } });
      } finally {
        handlers.delete(row.id);
      }
    });
  }
  return { id: row.id, status: 'queued', mode: queueMode() };
}
