import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../lib/errors';
import { randomToken, sha256 } from '../lib/crypto';
import { requireEntitlement } from '../lib/entitlement';
import { sendMail } from '../lib/mailer';
import { prisma } from '../lib/prisma';
import { authenticate, requireOrg, requireRole } from '../middleware/auth';

export const orgsRouter = Router();
orgsRouter.use(authenticate);

orgsRouter.get('/orgs', asyncHandler(async (req, res) => {
  const memberships = await prisma.membership.findMany({
    where: { userId: req.user!.id },
    include: { organization: true },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ organizations: memberships.map((m) => ({ ...m.organization, role: m.role })) });
}));

orgsRouter.post('/orgs', asyncHandler(async (req, res) => {
  await requireEntitlement(req.orgId!, 'workspaces');
  const { name } = z.object({ name: z.string().min(2).max(100) }).parse(req.body);
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomToken(3)}`;
  const org = await prisma.organization.create({
    data: { name, slug, memberships: { create: { userId: req.user!.id, role: 'owner' } } },
  });
  res.status(201).json({ organization: org });
}));

orgsRouter.patch('/orgs/current', authenticate, requireOrg, requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const body = z.object({ name: z.string().min(2).max(100).optional(), brandName: z.string().max(100).optional(), brandColor: z.string().max(20).optional() }).parse(req.body);
  const org = await prisma.organization.update({ where: { id: req.orgId! }, data: body });
  res.json({ organization: org });
}));

orgsRouter.get('/orgs/members', authenticate, requireOrg, asyncHandler(async (req, res) => {
  const members = await prisma.membership.findMany({ where: { organizationId: req.orgId! }, include: { user: { select: { id: true, name: true, email: true } } } });
  const invites = await prisma.invitation.findMany({ where: { organizationId: req.orgId!, acceptedAt: null }, select: { id: true, email: true, role: true, expiresAt: true, createdAt: true } });
  res.json({ members, invitations: invites });
}));

orgsRouter.post('/orgs/invites', authenticate, requireOrg, requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const { email, role } = z.object({ email: z.string().email(), role: z.enum(['admin', 'editor', 'viewer']).default('editor') }).parse(req.body);
  await requireEntitlement(req.orgId!, 'team_members');
  const token = randomToken(24);
  const invite = await prisma.invitation.create({
    data: {
      organizationId: req.orgId!, email: email.toLowerCase(), role,
      tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 864e5), invitedById: req.user!.id,
    },
  });
  const link = `${process.env.APP_URL || 'http://localhost:5173'}/invite?token=${token}`;
  await sendMail(email, 'Sightline workspace invitation', `Accept your invitation: ${link}`);
  res.status(201).json({ invitation: { id: invite.id, email: invite.email, role: invite.role }, inviteUrl: link, emailDelivery: process.env.SMTP_HOST ? 'smtp' : 'log_only' });
}));

orgsRouter.post('/orgs/invites/accept', authenticate, asyncHandler(async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const invite = await prisma.invitation.findUnique({ where: { tokenHash: sha256(token) } });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date() || invite.email.toLowerCase() !== req.user!.email.toLowerCase()) {
    throw new AppError(400, 'Invalid or expired invitation', 'invalid_invitation');
  }
  await prisma.$transaction([
    prisma.membership.upsert({
      where: { userId_organizationId: { userId: req.user!.id, organizationId: invite.organizationId } },
      create: { userId: req.user!.id, organizationId: invite.organizationId, role: invite.role },
      update: {},
    }),
    prisma.invitation.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }),
  ]);
  res.json({ accepted: true, organizationId: invite.organizationId });
}));

orgsRouter.delete('/orgs/members/:userId', authenticate, requireOrg, requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  if (req.params.userId === req.user!.id) throw new AppError(400, 'Cannot remove yourself', 'bad_request');
  await prisma.membership.deleteMany({ where: { organizationId: req.orgId!, userId: req.params.userId } });
  res.json({ removed: true });
}));
