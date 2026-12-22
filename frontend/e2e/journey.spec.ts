import { expect, test } from '@playwright/test';

const unique = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;

test('landing → SSRF rejection → free report → signup claim → sandbox upgrade → paid modules', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Know how machines actually read your site/i })).toBeVisible();
  await expect(page.getByText(/No fake rankings/i)).toBeVisible();

  // Free analyzer blocks cloud metadata target
  await page.goto('/analyzer');
  await page.locator('#url').fill('http://169.254.169.254/latest/meta-data/');
  await page.getByRole('button', { name: /Analyze page/i }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  // Real public URL: observed scores & honest provenance labels
  await page.locator('#url').fill('https://example.org/');
  await page.getByRole('button', { name: /Analyze page/i }).click();
  await expect(page.getByText('Report for example.org')).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Observed crawl').first()).toBeVisible();
  await expect(page.getByText('Heuristic estimate').first()).toBeVisible();

  // Claim into a new workspace
  await page.getByRole('link', { name: /Sign up & save report/i }).click();
  await expect(page).toHaveURL(/signup\?claimToken=/);
  await page.locator('#name').fill('E2E Owner');
  await page.locator('#email').fill(unique());
  await page.locator('#password').fill('StrongPassword123!');
  await page.getByRole('button', { name: /Create account/i }).click();
  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByText('Prioritized fixes')).toBeVisible();

  // Upgrade via server-verified sandbox payment
  await page.goto('/pricing');
  await expect(page.getByText(/sandbox mode/i)).toBeVisible();
  await page.getByRole('button', { name: 'Choose Agency' }).click();
  await expect(page).toHaveURL(/\/app\/billing\?activated=1/);
  await expect(page.getByText(/Payment verified by the server/i)).toBeVisible();
  await expect(page.getByText('Agency', { exact: true }).first()).toBeVisible();

  // Paid module smoke checks
  await page.goto('/app/schemas');
  await expect(page.getByRole('button', { name: /Generate & validate/i })).toBeVisible();
  await page.getByRole('button', { name: /Generate & validate/i }).click();
  await expect(page.getByText('Valid envelope')).toBeVisible();

  await page.goto('/app/monitoring');
  await page.locator('#ws-name').fill('E2E Watch');
  await page.getByRole('button', { name: /Create workspace/i }).click();
  await expect(page.getByRole('button', { name: /E2E Watch/i })).toBeVisible();

  await page.goto('/app/evaluations');
  await page.getByRole('button', { name: /Run evaluation/i }).click();
  await expect(page.getByText('Offline mock')).toBeVisible();

  await page.goto('/app/reports');
  await expect(page.getByRole('button', { name: /Generate report/i })).toBeVisible();
});

test('unauthenticated users are redirected from /app to sign in', async ({ page }) => {
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login/);
});
