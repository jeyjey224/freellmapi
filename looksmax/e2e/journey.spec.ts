/**
 * The whole product through the browser, against the built app and the mock AI server:
 * register (18+) -> consent gate -> face photos -> analysis -> roadmap -> wardrobe -> outfit ->
 * body photo -> try-on with identity verdict -> progress compare -> supportive mode -> export -> hard delete.
 */
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { portrait } from '../test/support/synthetic.js';
import { blobFiles, body, faceFront, faceQuarter, faceSide, garment, grantConsent, jpeg, PASSWORD, registerViaUi, unique, watch } from './support.js';

test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;
let problems: string[];
const email = unique('journey');
let exportedPhotos = 0;

async function imagesLoaded(scope: Locator): Promise<void> {
  await expect.poll(async () => scope.evaluateAll((els) => els.every((el) => { const i = el as HTMLImageElement; return i.complete && i.naturalWidth > 0; })), { message: 'images have decoded' }).toBe(true);
}

test.beforeAll(async ({ browser }, info) => {
  context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 1360, height: 900 } });
  page = await context.newPage();
  problems = watch(page);
});
test.afterAll(async () => { await context.close(); });
test.afterEach(() => {
  const seen = problems.splice(0);
  expect(seen, 'no uncaught errors, console errors, missing translations or 5xx answers').toEqual([]);
});

test('sign-up needs the 18+ attestation, and the mock-AI banner is always visible', async () => {
  await page.goto('/login');
  await expect(page.getByTestId('mock-banner')).toBeVisible();
  await expect(page.getByTestId('mock-banner')).toContainText(/mock/i);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('only available to adults')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByTestId('adult-attest').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('mock-banner')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('next-action')).toBeVisible();
});

test('consent gate: no photo slot exists until the biometric and AI-transfer consents are granted', async () => {
  await page.goto('/face');
  await expect(page.getByTestId('consent-panel')).toBeVisible();
  await expect(page.getByTestId('provider-host')).not.toBeEmpty();
  await expect(page.getByTestId('file-front')).toHaveCount(0);
  await expect(page.getByTestId('run-analysis')).toHaveCount(0);
  await grantConsent(page);
  await expect(page.getByTestId('file-front')).toBeAttached();
});

test('face analysis: three photos in, scores with uncertainty out', async () => {
  await page.goto('/face');
  await page.getByTestId('file-front').setInputFiles(await faceFront());
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('file-left').setInputFiles(await faceSide());
  await expect(page.getByTestId('capture-left').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('file-quarter').setInputFiles(await faceQuarter());
  await expect(page.getByTestId('capture-quarter').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('run-analysis').click();
  await expect(page.getByTestId('analysis-results')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('overall-score')).toContainText(/\d/);
  await expect(page.getByTestId('overall-score')).toContainText('±');
  // landmarks were measured in the browser (MediaPipe, self-hosted) and stored with the photo
  await expect(page.getByTestId('geometry-panel')).toBeVisible();
  const faces = (await (await page.request.get('/api/photos?kind=face')).json()) as { photos: Array<{ pose: string; geometry: { source: string } | null }> };
  expect(faces.photos.find((p) => p.pose === 'front')?.geometry?.source).toBe('mediapipe-face-landmarker');
  await expect(page.getByTestId('mock-banner')).toBeVisible();
});

test('roadmap: at least three ranked items, each with a cost and an impact range', async () => {
  await page.goto('/roadmap');
  await page.getByTestId('generate-roadmap').click();
  await expect(page.getByTestId('roadmap-item').first()).toBeVisible({ timeout: 90_000 });
  expect(await page.getByTestId('roadmap-item').count()).toBeGreaterThanOrEqual(3);
});

test('wardrobe: garments are isolated from their background and listed', async () => {
  await page.goto('/wardrobe');
  const items = page.getByTestId('closet-item');
  const pieces: Array<['tshirt' | 'pants' | 'shoes' | 'jacket', string]> = [['tshirt', '#6b6b3a'], ['pants', '#1c2a47'], ['shoes', '#5e4330'], ['jacket', '#36393e']];
  let n = 0;
  for (const [kind, colour] of pieces) {
    await page.getByTestId('add-garment').click();
    await page.getByTestId('garment-file').setInputFiles(await garment(kind, colour));
    n += 1;
    await expect(items).toHaveCount(n, { timeout: 60_000 });
  }
  await imagesLoaded(items.locator('img'));
  await items.first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('outfit builder: AI-free suggestions, then save a look to the lookbook', async () => {
  await page.goto('/wardrobe?tab=outfits');
  await page.getByTestId('suggest-outfits').click();
  await expect(page.getByTestId('suggestions')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('suggestions').getByRole('button').first().click();
  await expect(page.getByTestId('outfit-score')).toContainText(/\d/);
  await page.getByPlaceholder('Name this look').fill('Monday, understated');
  await page.getByTestId('save-outfit').click();
  await expect(page.getByText('Saved to your lookbook.')).toBeVisible();
  await page.goto('/lookbook');
  await expect(page.getByTestId('lookbook-outfits')).toContainText('Monday, understated');
});

test('body photo and try-on: the identity verdict is shown next to the result', async () => {
  await page.goto('/wardrobe?tab=body');
  await page.getByTestId('file-body').setInputFiles(await body());
  await expect(page.getByTestId('capture-body').getByText('Photo accepted')).toBeVisible();

  await page.goto('/tryon');
  const picker = page.getByTestId('garment-picker');
  await expect(picker.getByRole('button').first()).toBeVisible();
  await picker.getByRole('button', { name: /shirt|tee|top/i }).first().click();
  await picker.getByRole('button', { name: /pants|trouser|chino|jean/i }).first().click();
  await expect(page.getByTestId('run-tryon')).toBeEnabled();
  await page.getByTestId('run-tryon').click();
  const verdict = page.getByTestId('identity-verdict');
  await expect(verdict).toBeVisible({ timeout: 150_000 });
  await expect(verdict).toHaveAttribute('data-status', /^(verified|warning|withheld)$/);
  await expect(verdict).toHaveAttribute('data-status', 'verified');
  await expect(verdict).toContainText(/identity/i);
  await imagesLoaded(page.getByTestId('stage').locator('img'));
  await expect(page.getByTestId('tryon-gallery').getByRole('listitem')).toHaveCount(1);
  await expect(page.getByTestId('mock-banner')).toBeVisible();
});

test('progress: two check-ins with photos, then an aligned before/after with a comparability verdict', async () => {
  await page.goto('/progress');
  const base = await portrait(3, 'front');
  const second = await sharp(base).modulate({ brightness: 1.1 }).jpeg({ quality: 92 }).toBuffer();
  const timeline = page.getByTestId('timeline-photo');

  await page.getByTestId('file-front').setInputFiles(jpeg('week-0.jpg', base));
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByLabel(/Sleep/i).first().fill('7.5');
  await page.getByTestId('save-checkin').click();
  await expect(page.getByText('Check-in saved.')).toBeVisible();
  await expect(timeline).toHaveCount(1);

  await page.getByTestId('file-front').setInputFiles(jpeg('week-1.jpg', second));
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('save-checkin').click();
  await expect(timeline).toHaveCount(2, { timeout: 30_000 });

  await timeline.nth(0).click();
  await timeline.nth(1).click();
  await expect(page.getByTestId('progress-compare')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('pair-verdict')).toContainText(/comparable/i);
  await imagesLoaded(page.getByTestId('progress-compare').locator('img'));
  await expect(page.getByTestId('series')).toBeVisible();
});

test('every screen carries the mock banner, renders a heading, and does not scroll sideways (missing translations fail via the console watch)', async () => {
  for (const path of ['/', '/face', '/roadmap', '/grooming', '/wardrobe', '/tryon', '/lookbook', '/progress', '/lifestyle', '/style', '/status', '/settings']) {
    await page.goto(path);
    await expect(page.getByTestId('mock-banner'), path).toBeVisible();
    await expect(page.locator('main h1').first(), path).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }
});

test('supportive mode really switches the product: numbers disappear, observations stay', async () => {
  await page.goto('/settings');
  // a controlled checkbox: it flips only once the server has stored the choice
  await page.getByTestId('supportive-toggle').click();
  await expect(page.getByTestId('supportive-toggle')).toBeChecked();
  await expect(page.getByTestId('crisis-resources')).toBeVisible();

  await page.goto('/face');
  await expect(page.getByTestId('analysis-results')).toBeVisible();
  await expect(page.getByTestId('overall-score')).toHaveCount(0);
  await expect(page.getByText('Supportive mode keeps numbers out of sight')).toBeVisible();

  const latest = await page.request.get('/api/analysis/latest');
  const j = (await latest.json()) as { analysis: { scoresHidden: boolean; overallScore: number | null; features: Array<{ score: number | null }> } };
  expect(j.analysis.scoresHidden).toBe(true);
  expect(j.analysis.overallScore).toBeNull();
  expect(j.analysis.features.every((f) => f.score === null)).toBe(true);

  await page.goto('/progress');
  await expect(page.getByLabel(/Weight/i)).toHaveCount(0);

  await page.goto('/settings');
  await page.getByTestId('supportive-toggle').click();
  await expect(page.getByTestId('supportive-toggle')).not.toBeChecked();
  await page.goto('/face');
  await expect(page.getByTestId('overall-score')).toBeVisible();
});

test('export: one zip with the structured data and every image, and no secrets', async () => {
  await page.goto('/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-link').click()]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  const path = await download.path();
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  const names = Object.keys(files);
  expect(names).toContain('data.json');
  const data = JSON.parse(strFromU8(files['data.json']!)) as Record<string, unknown[] | Record<string, unknown>>;
  expect((data.user as { email: string }).email).toBe(email);
  expect(Array.isArray(data.analyses) && data.analyses.length).toBeGreaterThan(0);
  expect(Array.isArray(data.wardrobe_items) && data.wardrobe_items.length).toBe(4);
  const photos = data.photos as unknown[];
  exportedPhotos = photos.length;
  expect(exportedPhotos).toBeGreaterThanOrEqual(6);
  expect(names.filter((n) => n.startsWith('images/')).length).toBe(exportedPhotos);
  const raw = strFromU8(files['data.json']!);
  expect(raw).not.toMatch(/password_hash|wrapped_key|blob_ref|argon|scrypt/i);
});

test('hard delete: the account, every row and every encrypted blob are gone, and the old password no longer works', async () => {
  const before = blobFiles();
  expect(before).toBeGreaterThanOrEqual(exportedPhotos);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Delete my account' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByTestId('delete-account');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Password').fill(PASSWORD);
  await dialog.getByTestId('delete-confirm').fill('DELETE');
  await confirm.click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 });

  expect(blobFiles()).toBeLessThanOrEqual(before - exportedPhotos);
  const login = await page.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(login.status()).toBe(401);
  const me = (await (await page.request.get('/api/auth/me')).json()) as { user: unknown };
  expect(me.user).toBeNull();
});
