import { env } from '../config/env';
import { decryptSecret } from './crypto';
import { AppError } from './errors';
import { prisma } from './prisma';

export async function providerKeys(organizationId: string): Promise<Record<string, string>> {
  const rows = await prisma.providerCredential.findMany({ where: { organizationId } });
  const keys: Record<string, string> = {};
  for (const row of rows) {
    try {
      keys[row.provider] = decryptSecret(row.encrypted);
    } catch {
      // ignore corrupted per-org secret; env fallback still applies
    }
  }
  return keys;
}

export async function engineCall<T = any>(
  path: string,
  body: unknown = {},
  organizationId?: string,
  timeoutMs = env.ENGINE_TIMEOUT_MS,
): Promise<T> {
  const keys = organizationId ? await providerKeys(organizationId) : {};
  const payload = typeof body === 'object' && body !== null ? { ...(body as object), keys: { ...keys, ...((body as any).keys || {}) } } : body;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.ENGINE_URL.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Engine-Token': env.ENGINE_AUTH_TOKEN,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text();
    let data: any;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { detail: text };
    }
    if (!res.ok) {
      const detail = data?.detail;
      const message = typeof detail === 'string' ? detail : detail?.message || `Engine error (${res.status})`;
      throw new AppError(res.status >= 400 && res.status < 500 ? res.status : 502, message, 'engine_error', detail);
    }
    return data as T;
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    if (err?.name === 'AbortError') throw new AppError(504, 'Analysis timed out', 'engine_timeout');
    throw new AppError(502, 'Analysis engine unavailable', 'engine_unavailable');
  } finally {
    clearTimeout(timer);
  }
}

export async function engineGet<T = any>(path: string): Promise<T> {
  const res = await fetch(`${env.ENGINE_URL.replace(/\/$/, '')}${path}`, {
    headers: { 'X-Engine-Token': env.ENGINE_AUTH_TOKEN },
  });
  if (!res.ok) throw new AppError(502, 'Analysis engine unavailable', 'engine_unavailable');
  return res.json() as Promise<T>;
}
