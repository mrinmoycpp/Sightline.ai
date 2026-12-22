import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { randomToken, sha256 } from '../lib/crypto';
import { sendMail } from '../lib/mailer';
import { prisma } from '../lib/prisma';
import { issueSession, revokeSession, authenticate } from '../middleware/auth';

export const authRouter = Router();

const signupSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  organizationName: z.string().min(2).max(100).optional(),
  claimToken: z.string().optional(),
});

authRouter.post('/auth/signup', asyncHandler(async (req, res) => {
  const body = signupSchema.parse(req.body);
  const email = body.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError(409, 'An account with this email already exists', 'email_exists');
  const passwordHash = await bcrypt.hash(body.password, 12);
  const orgName = body.organizationName?.trim() || `${body.name.trim()}'s Workspace`;
  const slug = `${orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomToken(3)}`;

  let claimedAuditId: string | undefined;
  if (body.claimToken) {
    const audit = await prisma.auditRun.findUnique({ where: { claimToken: body.claimToken } });
    if (audit) claimedAuditId = audit.id;
  }

  const user = await prisma.user.create({
    data: {
      name: body.name.trim(),
      email,
      passwordHash,
      memberships: { create: { role: 'owner', organization: { create: { name: orgName, slug } } } },
    },
    include: { memberships: true },
  });
  const orgId = user.memberships[0].organizationId;
  await issueSession(res, user);

  if (claimedAuditId) {
    const audit = await prisma.auditRun.findUnique({ where: { id: claimedAuditId } });
    if (audit && audit.organizationId === (await prisma.organization.findUnique({ where: { slug: 'public-anonymous' } }))?.id) {
      const domain = audit.url.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
      const website = await prisma.website.upsert({
        where: { organizationId_domain: { organizationId: orgId, domain } },
        create: { organizationId: orgId, domain, url: audit.url, name: domain },
        update: {},
      });
      await prisma.auditRun.update({
        where: { id: claimedAuditId },
        data: { organizationId: orgId, userId: user.id, websiteId: website.id, claimToken: null },
      });
    }
  }

  const verifyToken = randomToken(24);
  await prisma.verificationToken.create({
    data: { userId: user.id, type: 'email_verify', tokenHash: sha256(verifyToken), expiresAt: new Date(Date.now() + 864e5) },
  });
  const verifyUrl = `${process.env.APP_URL || 'http://localhost:5173'}/verify-email?token=${verifyToken}`;
  const mail = await sendMail(email, 'Verify your Sightline account', `Verify your email: ${verifyUrl}`);
  res.status(201).json({
    user: { id: user.id, email: user.email, name: user.name },
    organizationId: orgId,
    claimedAuditId,
    emailDelivery: mail.mode,
  });
}));

authRouter.post('/auth/login', asyncHandler(async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(401, 'Invalid email or password', 'invalid_credentials');
  }
  await issueSession(res, user);
  const membership = await prisma.membership.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
  res.json({
    user: { id: user.id, email: user.email, name: user.name, emailVerifiedAt: user.emailVerifiedAt },
    organizationId: membership?.organizationId,
    role: membership?.role,
  });
}));

authRouter.post('/auth/logout', asyncHandler(async (req, res) => {
  await revokeSession(req, res);
  res.json({ ok: true });
}));

authRouter.get('/auth/me', authenticate, asyncHandler(async (req, res) => {
  const memberships = await prisma.membership.findMany({
    where: { userId: req.user!.id },
    include: { organization: { select: { id: true, name: true, slug: true, brandName: true, brandColor: true } } },
  });
  res.json({
    user: req.user,
    memberships: memberships.map((m) => ({ role: m.role, ...m.organization })),
  });
}));

authRouter.post('/auth/verify-email', asyncHandler(async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== 'email_verify' || record.expiresAt < new Date()) {
    throw new AppError(400, 'Invalid or expired verification token', 'invalid_token');
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } }),
    prisma.verificationToken.delete({ where: { id: record.id } }),
  ]);
  res.json({ verified: true });
}));

authRouter.post('/auth/forgot-password', asyncHandler(async (req, res) => {
  const { email } = z.object({ email: z.string().email() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (user) {
    const token = randomToken(24);
    await prisma.verificationToken.create({
      data: { userId: user.id, type: 'password_reset', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600e3) },
    });
    const link = `${process.env.APP_URL || 'http://localhost:5173'}/reset-password?token=${token}`;
    await sendMail(user.email, 'Reset your Sightline password', `Reset link (valid 1 hour): ${link}`);
  }
  res.json({ ok: true, message: 'If an account exists, a reset link has been sent.' });
}));

authRouter.post('/auth/reset-password', asyncHandler(async (req, res) => {
  const { token, password } = z.object({ token: z.string().min(10), password: z.string().min(8) }).parse(req.body);
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== 'password_reset' || record.expiresAt < new Date()) {
    throw new AppError(400, 'Invalid or expired reset token', 'invalid_token');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    prisma.verificationToken.delete({ where: { id: record.id } }),
    prisma.session.deleteMany({ where: { userId: record.userId } }),
  ]);
  res.json({ ok: true });
}));

authRouter.patch('/auth/profile', authenticate, asyncHandler(async (req, res) => {
  const { name } = z.object({ name: z.string().min(2).max(100) }).parse(req.body);
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: { name } });
  res.json({ user: { id: user.id, name: user.name, email: user.email } });
}));

authRouter.delete('/auth/account', authenticate, asyncHandler(async (req, res) => {
  await prisma.user.delete({ where: { id: req.user!.id } });
  res.clearCookie('sightline_session', { path: '/' });
  res.json({ deleted: true });
}));
