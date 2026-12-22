import { createApp } from './app';
import { env } from './config/env';
import { initQueue, closeQueue } from './lib/queue';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';

async function main() {
  const queue = await initQueue();
  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('server_started', { port: env.PORT, queue, nodeEnv: env.NODE_ENV });
  });
  const shutdown = async () => {
    logger.info('server_shutdown');
    server.close();
    await closeQueue();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.error('startup_failed', { message: err.message });
  process.exit(1);
});
