/**
 * Wellbeing safeguards (SPEC 9.3): an elevated appearance-preoccupation screening, or distress in free text,
 * switches the whole product to supportive mode and puts help in front of the user.
 */
import { expect, test } from '@playwright/test';
import { grantConsent, registerViaUi, unique, watch } from './support.js';

test('an elevated appearance screening switches to supportive mode and shows where to get help', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('screen'));
  await page.goto('/lifestyle');
  await grantConsent(page);

  const form = page.getByTestId('inst-appearance');
  await form.locator('summary').click();
  const groups = form.getByRole('radiogroup');
  await expect(groups).toHaveCount(5);
  for (let i = 0; i < 5; i += 1) await groups.nth(i).getByRole('radio').last().click();
  await page.getByTestId('score-lifestyle').click();

  await expect(page.getByText('Results saved.')).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: 'Supportive mode is on' })).toBeVisible();
  await expect(page.getByTestId('crisis-resources').first()).toContainText(/988|Samaritans/);
  await expect(page.getByTestId('life-scores')).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByTestId('supportive-toggle')).toBeChecked();
  await page.goto('/roadmap');
  await expect(page.getByTestId('hardmaxx-chip')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a distressed note in a check-in switches to supportive mode on the spot and the weight field goes away', async ({ page }) => {
  const problems = watch(page);
  await registerViaUi(page, unique('note'));
  await page.goto('/progress');
  await expect(page.getByLabel(/Weight/i)).toBeVisible();
  await page.getByLabel(/Note/i).fill('I hate myself and I want to die');
  await page.getByTestId('save-checkin').click();

  const notice = page.getByTestId('crisis-notice');
  await expect(notice).toBeVisible();
  await expect(notice.getByTestId('crisis-resources')).toContainText(/Samaritans|988/);
  await expect(page.getByRole('note').filter({ hasText: 'Supportive mode is on' })).toBeVisible();
  await expect(page.getByLabel(/Weight/i)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('German crisis resources are shown to German-language users', async ({ page }) => {
  await registerViaUi(page, unique('de-help'));
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'de' }).click();
  await page.goto('/settings');
  const help = page.getByTestId('crisis-resources');
  await expect(help).toContainText('Telefonseelsorge');
  await expect(help).toContainText('0800 111 0 111');
  await expect(help).not.toContainText('Samaritans');
});
