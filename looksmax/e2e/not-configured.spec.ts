/**
 * Second server instance (port 4140): a remote OpenAI-compatible endpoint without an API key.
 * Nothing may be faked: no mock banner, no invented analysis, an explicit "not configured" state that names the variables.
 */
import { expect, test } from '@playwright/test';
import { faceFront, grantConsent, registerViaUi, unique, watch, ApiUser } from './support.js';

test.use({ baseURL: 'http://localhost:4140' });

test('without a configured AI provider the product says so, names the variables, and never invents a result', async ({ page, playwright, baseURL }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('noai'));
  await expect(page.getByTestId('mock-banner')).toHaveCount(0);

  await page.goto('/face');
  await expect(page.getByTestId('provider-host')).toContainText('ai.invalid');
  await grantConsent(page);
  await page.getByTestId('file-front').setInputFiles(await faceFront());
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('run-analysis').click();
  const card = page.getByTestId('not-configured');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(/not configured/i);
  await expect(page.getByTestId('overall-score')).toHaveCount(0);
  await expect(page.getByTestId('analysis-results')).toHaveCount(0);

  await page.goto('/status');
  const caps = page.getByTestId('capabilities');
  await expect(caps).toBeVisible();
  await expect(caps).toContainText(/AI_API_KEY|AI_BASE_URL/);
  await expect(page.getByTestId('status-mock')).toHaveCount(0);

  // the API agrees with the UI
  const api = new ApiUser(await playwright.request.newContext({ baseURL }));
  expect(await api.register()).toBe(201);
  await api.consentAll();
  const up = await api.upload(await faceFront(4), { kind: 'face', pose: 'front' });
  expect(up.status()).toBe(201);
  const id = ((await up.json()) as { photo: { id: string } }).photo.id;
  const run = await api.post('/api/analysis', { frontPhotoId: id });
  expect(run.status()).toBe(503);
  expect(JSON.stringify(await run.json())).toMatch(/not_configured/);
  const road = await api.post('/api/roadmap/generate', {});
  expect(road.status()).toBe(503);
  expect(JSON.stringify(await road.json())).toMatch(/not_configured/);

  // the 503 from the analysis call is the expected, explicit refusal; anything else is a defect
  expect(problems.filter((p) => p !== 'HTTP 503 POST /api/analysis' && !/status of 503/.test(p))).toEqual([]);
});
