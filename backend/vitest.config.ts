import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://sightline:sightline_dev@127.0.0.1:5432/sightline_test?schema=public',
      ENGINE_URL: 'http://127.0.0.1:8011',
      ENGINE_AUTH_TOKEN: 'test-engine-token',
      JWT_SECRET: 'test-jwt-secret-at-least-16-chars',
      ENCRYPTION_KEY: 'test-encryption-key-32-bytes-0000000',
      REDIS_URL: 'redis://127.0.0.1:6399', // intentionally unavailable -> in-process queue
      COOKIE_SECURE: 'false',
      RAZORPAY_MODE: 'sandbox',
      SANDBOX_WEBHOOK_SECRET: 'sandbox-webhook-secret-test',
      ALLOWED_ORIGINS: 'http://localhost:5173',
    },
    globalSetup: [path.resolve(__dirname, 'tests/globalSetup.ts')],
  },
});
