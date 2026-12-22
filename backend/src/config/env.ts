import 'dotenv/config';
import { z } from 'zod';

const bool = z.preprocess((v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase().trim());
  return v;
}, z.boolean());

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('postgresql://sightline:sightline_dev@127.0.0.1:5432/sightline?schema=public'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  ENGINE_URL: z.string().default('http://127.0.0.1:8001'),
  ENGINE_AUTH_TOKEN: z.string().default('dev-engine-token-change-me'),
  JWT_SECRET: z.string().min(8).default('dev-jwt-secret-change-me-in-production'),
  ENCRYPTION_KEY: z.string().default('dev-encryption-key-32-bytes-0000000000'),
  APP_URL: z.string().default('http://localhost:5173'),
  API_URL: z.string().default('http://localhost:4000'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8080'),
  COOKIE_SECURE: bool.default(false),
  COOKIE_DOMAIN: z.string().optional(),
  TRUST_PROXY: bool.default(false),
  RAZORPAY_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  SANDBOX_WEBHOOK_SECRET: z.string().default('sandbox-webhook-secret-dev-only'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  PUBLIC_AUDIT_RATE_LIMIT: z.coerce.number().default(20),
  ENGINE_TIMEOUT_MS: z.coerce.number().default(90000),
});

export const env = schema.parse(process.env);

export const isProd = env.NODE_ENV === 'production';

if (isProd) {
  const weak: string[] = [];
  if (env.JWT_SECRET.length < 32 || env.JWT_SECRET.startsWith('dev-')) weak.push('JWT_SECRET');
  if (env.ENCRYPTION_KEY.length < 32 || env.ENCRYPTION_KEY.startsWith('dev-')) weak.push('ENCRYPTION_KEY');
  if (env.ENGINE_AUTH_TOKEN.length < 16 || env.ENGINE_AUTH_TOKEN.startsWith('dev-')) weak.push('ENGINE_AUTH_TOKEN');
  if (env.ALLOWED_ORIGINS.includes('*')) weak.push('ALLOWED_ORIGINS');
  if (!env.COOKIE_SECURE) weak.push('COOKIE_SECURE');
  if (weak.length) {
    throw new Error(`Refusing to start in production with unsafe configuration: ${weak.join(', ')}`);
  }
}

export function corsOrigins(): string[] | boolean {
  const list = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  return list.includes('*') ? true : list;
}
