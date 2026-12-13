import { expect, test } from '@playwright/test';
import { grantConsent, registerViaUi, unique, watch } from './support.js';

test('keyboard shortcuts: ? lists them, g then a letter navigates, typing in a field is never hijacked', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('keys'));

  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Wardrobe')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.keyboard.press('g');
  await page.keyboard.press('w');
  await expect(page).toHaveURL(/\/wardrobe$/);
  await page.keyboard.press('g');
  await page.keyboard.press('t');
  await expect(page).toHaveURL(/\/tryon$/);
  await page.keyboard.press('g');
  await page.keyboard.press(',');
  await expect(page).toHaveURL(/\/settings$/);

  // Typing into a field must never trigger a shortcut.
  await page.goto('/lifestyle');
  await grantConsent(page, ['ai_transfer']);
  const notes = page.getByTestId('life-notes');
  await notes.click();
  await page.keyboard.type('gw? g');
  await expect(page).toHaveURL(/\/lifestyle$/);
  await expect(notes).toHaveValue('gw? g');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('offline: the shell and assets are cached (never the API), and a dead network reads as offline, not as signed out', async ({ page, context }) => {
  await registerViaUi(page, unique('offline'));
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the worker, so hashed assets pass through it and get cached
  await expect(page.getByTestId('next-action')).toBeVisible();

  const cachedPaths = () => page.evaluate(async () => (await (await caches.open('chiaro-shell-v1')).keys()).map((r) => new URL(r.url).pathname));
  await expect.poll(async () => (await cachedPaths()).some((p) => /^\/assets\/index-.*\.js$/.test(p))).toBe(true);
  const paths = await cachedPaths();
  expect(paths).toContain('/');
  expect(paths.some((p) => p.startsWith('/api/'))).toBe(false);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('offline-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Try again' }).click(); // still offline: the screen stays, nothing crashes
  await expect(page.getByTestId('offline-screen')).toBeVisible();

  await context.setOffline(false); // the browser's online event retries on its own
  await expect(page.getByTestId('next-action')).toBeVisible();
});
