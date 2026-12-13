/**
 * The screens behind three server routes that used to have no button: delete one photo, delete one hairstyle
 * preview, and open an earlier analysis. Each test uses its own account and checks the files on disk, not only the UI.
 */
import { expect, test } from '@playwright/test';
import { blobFiles, faceFront, grantConsent, registerViaUi, unique, watch } from './support.js';

test('settings lists the uploaded photos; deleting one removes its files, and the written analysis stays with a placeholder', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('photos'));
  await page.goto('/face');
  await grantConsent(page);
  await page.getByTestId('file-front').setInputFiles(await faceFront(7));
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('run-analysis').click();
  await expect(page.getByTestId('analysis-results')).toBeVisible({ timeout: 90_000 });

  await page.goto('/settings');
  const mine = page.getByTestId('my-photos').getByTestId('my-photo');
  await expect(mine).toHaveCount(1);
  await expect(mine.first()).toContainText('Face photo');
  const before = blobFiles();
  page.once('dialog', (d) => { expect(d.message()).toMatch(/cannot be undone/); void d.accept(); });
  await mine.first().getByTestId('delete-photo').click();
  await expect(page.getByTestId('photos-empty')).toBeVisible();
  expect(before - blobFiles(), 'the photo and its thumbnail are gone from disk').toBe(2);

  await page.goto('/face');
  await expect(page.getByTestId('analysis-results')).toBeVisible();
  await expect(page.getByTestId('photo-gone').first()).toBeVisible();
  expect(problems).toEqual([]);
});

test('the analysis history lists every run, opens an earlier one and returns to the latest', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('history'));
  await page.goto('/face');
  await grantConsent(page);
  await page.getByTestId('file-front').setInputFiles(await faceFront(8));
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('run-analysis').click();
  await expect(page.getByTestId('analysis-results')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('analysis-history'), 'one run is not a history yet').toHaveCount(0);

  await page.getByRole('button', { name: 'New analysis' }).click();
  await page.getByTestId('run-analysis').click(); // reuses the last front photo
  await expect(page.getByTestId('analysis-results')).toBeVisible({ timeout: 90_000 });
  const rows = page.getByTestId('history-item');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute('aria-current', 'true');

  await rows.nth(1).getByTestId('history-view').click();
  await expect(page.getByTestId('viewing-older')).toContainText('Analysis 1');
  await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('analysis-results')).toBeVisible();

  await page.getByRole('button', { name: 'Back to the latest analysis' }).click();
  await expect(page.getByTestId('viewing-older')).toHaveCount(0);
  await expect(rows.first()).toHaveAttribute('aria-current', 'true');
  expect(problems).toEqual([]);
});

test('a hairstyle preview can be deleted from its dialog, and its files go with it', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('hair'));
  await page.goto('/grooming');
  await grantConsent(page);
  await page.getByTestId('file-front').setInputFiles(await faceFront(9));
  await expect(page.getByTestId('capture-front').getByText('Photo accepted')).toBeVisible();
  await page.getByTestId('make-plan').click();
  await expect(page.getByTestId('hairstyles')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('hairstyles').locator('[data-testid^="preview-"]').first().click();
  await expect(page.getByTestId('delete-preview')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('hair-previews').locator('li')).toHaveCount(1);

  const before = blobFiles();
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('delete-preview').click();
  await expect(page.getByTestId('hair-previews')).toHaveCount(0);
  expect(before - blobFiles(), 'the preview image and its thumbnail are gone from disk').toBe(2);
  expect(problems).toEqual([]);
});
