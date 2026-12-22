import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { sha256 } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { prisma } from '../lib/prisma';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerifiedAt: Date | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      orgId?: string;
      role?: string;
      sessionId?: string;
    }
  }
}

export const SESSION_COOKIE = 'sightline_session';

export async function issueSession(res: Response, user: AuthUser): Promise<string> {
  const raw = jwt.sign({ sub: user.id }, env.JWT_SECRET, { expiresIn: '14d' });
  const tokenHash = sha256(raw);
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const session = await prisma.session.create({ data: { userId: user.id, tokenHash, expiresAt } });
  res.cookie(SESSION_COOKIE, raw, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    domain: env.COOKIE_DOMAIN,
    maxAge: 14 * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return session.id;
}

export async function revokeSession(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[SESSION_COOKIE] || bearer(req);
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  }
  res.clearCookie(SESSION_COOKIE, { path: '/', domain: env.COOKIE_DOMAIN });
}

function bearer(req: Request): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7).trim() : undefined;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE] || bearer(req);
    if (!token) throw new AppError(401, 'Authentication required', 'unauthenticated');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    } catch {
      throw new AppError(401, 'Invalid or expired session', 'unauthenticated');
    }
    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { id: true, email: true, name: true, emailVerifiedAt: true } } },
    });
    if (!session || session.expiresAt < new Date() || session.userId !== payload.sub) {
      throw new AppError(401, 'Session revoked or expired', 'unauthenticated');
    }
    req.user = session.user;
    req.sessionId = session.id;
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireOrg(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError(401, 'Authentication required', 'unauthenticated');
    const requested = (req.headers['x-organization-id'] as string) || (req.query.organizationId as string);
    let membership;
    if (requested) {
      membership = await prisma.membership.findUnique({
        where: { userId_organizationId: { userId: req.user.id, organizationId: requested } },
      });
    } else {
      membership = await prisma.membership.findFirst({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'asc' },
      });
    }
    if (!membership) throw new AppError(403, 'No access to this workspace', 'forbidden');
    req.orgId = membership.organizationId;
    req.role = membership.role;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.role || !roles.includes(req.role)) {
      next(new AppError(403, `Requires role: ${roles.join(' or ')}`, 'forbidden'));
      return;
    }
    next();
  };
}
