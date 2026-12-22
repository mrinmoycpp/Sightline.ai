import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PLANS = [
  {
    id: 'free', name: 'Free', priceInr: 0,
    limits: {
      websites: 1, max_pages: 1, audits_per_month: 3, optimization_credits_per_month: 0,
      batch_optimization: false, competitors: 0, full_schema_studio: false, evaluation_center: false,
      monitoring: false, collectors: false, white_label_pdf: false, team_members: 1, workspaces: 1,
    },
  },
  {
    id: 'starter', name: 'Starter', priceInr: 1999,
    limits: {
      websites: 3, max_pages: 15, audits_per_month: 25, optimization_credits_per_month: 30,
      batch_optimization: false, competitors: 2, full_schema_studio: true, evaluation_center: false,
      monitoring: true, collectors: true, white_label_pdf: false, team_members: 2, workspaces: 1,
    },
  },
  {
    id: 'pro', name: 'Pro', priceInr: 4999,
    limits: {
      websites: 15, max_pages: 75, audits_per_month: 100, optimization_credits_per_month: 150,
      batch_optimization: true, competitors: 10, full_schema_studio: true, evaluation_center: true,
      monitoring: true, collectors: true, white_label_pdf: false, team_members: 5, workspaces: 3,
    },
  },
  {
    id: 'agency', name: 'Agency', priceInr: 12999,
    limits: {
      websites: 100, max_pages: 250, audits_per_month: 500, optimization_credits_per_month: 600,
      batch_optimization: true, competitors: 25, full_schema_studio: true, evaluation_center: true,
      monitoring: true, collectors: true, white_label_pdf: true, team_members: 25, workspaces: 20,
    },
  },
];

async function main() {
  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { id: plan.id },
      create: { ...plan, limits: plan.limits as any },
      update: { name: plan.name, priceInr: plan.priceInr, limits: plan.limits as any, active: true },
    });
  }
  await prisma.organization.upsert({
    where: { slug: 'public-anonymous' },
    create: { id: '00000000-0000-4000-8000-000000000001', name: 'Public Anonymous Audits', slug: 'public-anonymous' },
    update: {},
  });
  console.log('Seeded 4 plans and public anonymous workspace.');
}

main().finally(() => prisma.$disconnect());
