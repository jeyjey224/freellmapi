import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { bodyPhoto, garmentPhoto, portrait, type GarmentKind } from '../test/support/synthetic.js';

export const PASSWORD = 'correct horse battery staple';
export const DATA_DIR = resolve(process.cwd(), '.tmp/e2e-data');

export const unique = (prefix = 'user'): string => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@example.com`;

export interface Upload { name: string; mimeType: string; buffer: Buffer }
export const jpeg = (name: string, buffer: Buffer): Upload => ({ name, mimeType: 'image/jpeg', buffer });

export const faceFront = async (seed = 3): Promise<Upload> => jpeg('front.jpg', await portrait(seed, 'front'));
export const faceSide = async (seed = 3): Promise<Upload> => jpeg('side.jpg', await portrait(seed, 'left-profile'));
export const faceQuarter = async (seed = 3): Promise<Upload> => jpeg('quarter.jpg', await portrait(seed, 'three-quarter-left'));
export const body = async (seed = 3): Promise<Upload> => jpeg('body.jpg', await bodyPhoto(seed));
export const garment = async (kind: GarmentKind, colour: string): Promise<Upload> => jpeg(`${kind}.jpg`, await garmentPhoto(kind, colour));

/** Number of encrypted blobs on disk (every photo, thumbnail, cutout and try-on result is one file). */
export function blobFiles(): number {
  const root = resolve(DATA_DIR, 'blobs');
  let n = 0;
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = resolve(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.enc')) n += 1;
    }
  };
  try { walk(root); } catch { return 0; }
  return n;
}

/**
 * Records anything that would make a real user's session worse: uncaught exceptions, console errors
 * (this includes the app's own "[i18n] missing translation key" report) and 5xx answers from the API.
 * Expected pre-login 401s are not problems.
 */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/status of (401|403|404|409|422|429)\b/.test(text)) return;
    if (/^INFO:/.test(text)) return; // MediaPipe/TFLite writes its start-up notice to console.error
    problems.push(`console: ${text}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return problems;
}

export async function registerViaUi(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByTestId('adult-attest').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('next-action')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
}

export async function grantConsent(page: Page, scopes: Array<'biometric' | 'ai_transfer' | 'progress_retention'> = ['biometric', 'ai_transfer', 'progress_retention']): Promise<void> {
  for (const s of scopes) await page.locator(`#c-${s}`).check();
  await page.getByRole('button', { name: 'Save choices' }).click();
  await expect(page.getByTestId('consent-panel')).toBeHidden();
}

/** Thin API client with its own cookie jar (one per Playwright request context) and CSRF handling. */
export class ApiUser {
  csrf = '';
  email = '';
  id = '';
  constructor(public ctx: APIRequestContext) {}

  private headers(): Record<string, string> { return this.csrf ? { 'x-csrf-token': this.csrf } : {}; }

  async register(email = unique('api'), password = PASSWORD, adult = true): Promise<number> {
    const r = await this.ctx.post('/api/auth/register', { data: { email, password, adult, locale: 'en' } });
    if (r.status() === 201) {
      const j = (await r.json()) as { user: { id: string }; csrfToken: string };
      this.csrf = j.csrfToken; this.email = email; this.id = j.user.id;
    }
    return r.status();
  }

  get(path: string) { return this.ctx.get(path); }
  post(path: string, data?: unknown, withCsrf = true) { return this.ctx.post(path, { data, headers: withCsrf ? this.headers() : {} }); }
  put(path: string, data?: unknown, withCsrf = true) { return this.ctx.put(path, { data, headers: withCsrf ? this.headers() : {} }); }
  del(path: string, withCsrf = true) { return this.ctx.delete(path, { headers: withCsrf ? this.headers() : {} }); }

  consentAll() { return this.put('/api/consent', { biometric: true, ai_transfer: true, progress_retention: true }); }

  upload(file: Upload, fields: Record<string, string>, withCsrf = true) {
    return this.ctx.post('/api/photos', { multipart: { ...fields, file }, headers: withCsrf ? this.headers() : {} });
  }
}
