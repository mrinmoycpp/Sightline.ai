import type { Plan } from '@prisma/client';
import { AppError } from './errors';
import { prisma } from './prisma';

export interface PlanLimits {
  websites: number;
  max_pages: number;
  audits_per_month: number;
  optimization_credits_per_month: number;
  batch_optimization: boolean;
  competitors: number;
  full_schema_studio: boolean;
  evaluation_center: boolean;
  monitoring: boolean;
  collectors: boolean;
  white_label_pdf: boolean;
  team_members: number;
  workspaces: number;
}

export const FREE_LIMITS: PlanLimits = {
  websites: 1,
  max_pages: 1,
  audits_per_month: 3,
  optimization_credits_per_month: 0,
  batch_optimization: false,
  competitors: 0,
  full_schema_studio: false,
  evaluation_center: false,
  monitoring: false,
  collectors: false,
  white_label_pdf: false,
  team_members: 1,
  workspaces: 1,
};

export function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

export async function activePlan(organizationId: string): Promise<Plan | null> {
  const sub = await prisma.subscription.findFirst({
    where: { organizationId, status: { in: ['active', 'trialing'] }, currentPeriodEnd: { gt: new Date() } },
    include: { plan: true },
    orderBy: { createdAt: 'desc' },
  });
  return sub?.plan ?? null;
}

export async function effectiveLimits(organizationId: string): Promise<{ plan: Plan | null; limits: PlanLimits }> {
  const plan = await activePlan(organizationId);
  const limits = (plan?.limits as unknown as Partial<PlanLimits>) ?? {};
  return { plan, limits: { ...FREE_LIMITS, ...limits } };
}

export async function usage(organizationId: string, metric: string): Promise<number> {
  const row = await prisma.usageRecord.findUnique({
    where: { organizationId_metric_period: { organizationId, metric, period: currentPeriod() } },
  });
  return row?.count ?? 0;
}

export async function incrementUsage(organizationId: string, metric: string, amount = 1): Promise<number> {
  const period = currentPeriod();
  const row = await prisma.usageRecord.upsert({
    where: { organizationId_metric_period: { organizationId, metric, period } },
    create: { organizationId, metric, period, count: amount },
    update: { count: { increment: amount } },
  });
  return row.count;
}

/** Server-side entitlement check. Always call before consuming expensive engine work. */
export async function requireEntitlement(
  organizationId: string,
  metric: keyof PlanLimits | string,
  amount = 1,
): Promise<{ plan: Plan | null; limits: PlanLimits }> {
  const state = await effectiveLimits(organizationId);
  const { limits } = state;

  if (metric === 'websites') {
    const count = await prisma.website.count({ where: { organizationId } });
    if (count + amount > limits.websites) {
      throw new AppError(402, `Plan limit reached: up to ${limits.websites} website(s) allowed. Upgrade to add more.`, 'plan_limit');
    }
    return state;
  }
  if (metric === 'team_members') {
    const count = await prisma.membership.count({ where: { organizationId } });
    if (count + amount > limits.team_members) {
      throw new AppError(402, `Plan limit reached: up to ${limits.team_members} team member(s) allowed.`, 'plan_limit');
    }
    return state;
  }
  if (metric === 'workspaces') {
    const count = await prisma.organization.count();
    if (count + amount > limits.workspaces) {
      throw new AppError(402, 'Plan limit reached for workspaces.', 'plan_limit');
    }
    return state;
  }
  if (metric === 'competitors') {
    const count = await prisma.competitor.count({ where: { organizationId } });
    if (limits.competitors <= 0 || count + amount > limits.competitors) {
      throw new AppError(402, 'Competitor intelligence requires a paid plan with competitor slots.', 'plan_limit');
    }
    return state;
  }
  const featureMap: Record<string, keyof PlanLimits> = {
    batch_optimization: 'batch_optimization',
    full_schema_studio: 'full_schema_studio',
    evaluation_center: 'evaluation_center',
    monitoring: 'monitoring',
    collectors: 'collectors',
    white_label_pdf: 'white_label_pdf',
  };
  if (featureMap[metric] && !limits[featureMap[metric]]) {
    throw new AppError(402, `${metric.replace(/_/g, ' ')} is not available on your current plan.`, 'plan_limit');
  }
  const quotaMap: Record<string, keyof PlanLimits> = {
    audits: 'audits_per_month',
    optimizations: 'optimization_credits_per_month',
  };
  const quotaKey = quotaMap[metric];
  if (quotaKey) {
    const quota = Number(limits[quotaKey] ?? 0);
    const used = await usage(organizationId, metric);
    if (used + amount > quota) {
      throw new AppError(402, `Monthly quota exceeded for ${metric} (${used}/${quota}). Upgrade your plan.`, 'plan_limit');
    }
  }
  return state;
}
