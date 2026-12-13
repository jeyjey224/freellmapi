/**
 * Phone layout and the German locale, on a fresh account (no data, so every empty state is exercised too).
 */
import { expect, test } from '@playwright/test';
import { registerViaUi, unique, watch } from './support.js';

const ROUTES = ['/', '/face', '/roadmap', '/grooming', '/wardrobe', '/tryon', '/lookbook', '/progress', '/lifestyle', '/style', '/status', '/settings'];

test.describe('phone, 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('bottom navigation reaches every area and no screen scrolls sideways', async ({ page }) => {
    const problems = watch(page);
    await registerViaUi(page, unique('phone'));
    const bar = page.getByRole('navigation', { name: 'Primary' });
    await expect(bar).toBeVisible();

    await bar.getByRole('link', { name: 'Wardrobe' }).click();
    await expect(page).toHaveURL(/\/wardrobe$/);
    await bar.getByRole('link', { name: 'Try-on' }).click();
    await expect(page).toHaveURL(/\/tryon$/);
    await bar.getByRole('link', { name: 'Lookbook' }).click();
    await expect(page).toHaveURL(/\/lookbook$/);
    await bar.getByRole('button', { name: 'More' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('link')).toHaveCount(8);
    await sheet.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('dialog')).toBeHidden();

    for (const path of ROUTES) {
      await page.goto(path);
      await expect(page.getByTestId('mock-banner'), path).toBeVisible();
      await expect(page.locator('main h1').first(), path).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('main *')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && !el.closest('.overflow-x-auto');
      }).length);
      expect(clipped, `elements outside the viewport on ${path}`).toBe(0);
    }
    expect(problems).toEqual([]);
  });

  test('touch targets in the primary navigation are at least 44px tall', async ({ page }) => {
    await registerViaUi(page, unique('touch'));
    const heights = await page.getByRole('navigation', { name: 'Primary' }).locator('a, button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(heights.length).toBe(5);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
  });
});

test('German locale: the interface, the banner and the document language switch, on every screen', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('de'));
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'de' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByTestId('mock-banner')).toContainText('MOCK-KI');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gesicht' })).toBeVisible();

  for (const path of ROUTES) {
    await page.goto(path);
    await expect(page.locator('main h1').first(), path).toBeVisible();
    const text = await page.locator('main').innerText();
    // A few English product words that must not survive translation on a German page.
    expect(text, `English leftovers on ${path}`).not.toMatch(/\b(Sign out|Save choices|Choose photo|Loading|Something went wrong)\b/);
  }
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Mein Konto löschen' }).first()).toBeVisible();
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'en' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(problems).toEqual([]);
});
