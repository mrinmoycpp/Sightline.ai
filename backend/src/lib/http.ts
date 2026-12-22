import crypto from 'crypto';
import { AppError } from './errors';

export function normalizeDomain(input: string): string {
  try {
    const u = new URL(input.startsWith('http') ? input : `https://${input}`);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('bad protocol');
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    throw new AppError(400, 'Enter a valid public website URL (e.g. https://example.com)', 'invalid_url');
  }
}

export function normalizeTargetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new AppError(400, 'Website URL is required', 'invalid_url');
  if (trimmed.length > 2048) throw new AppError(400, 'URL is too long', 'invalid_url');
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol');
    if (url.username || url.password) throw new Error('credentials');
    return url.toString();
  } catch {
    throw new AppError(400, 'Enter a valid public website URL (e.g. https://example.com)', 'invalid_url');
  }
}

export function dailySalt(): string {
  return crypto.createHash('sha256').update(`${process.env.JWT_SECRET || 'dev'}:${new Date().toISOString().slice(0, 10)}`).digest('hex');
}

export function hashIp(ip: string): string {
  return crypto.createHmac('sha256', dailySalt()).update(ip).digest('hex').slice(0, 24);
}
