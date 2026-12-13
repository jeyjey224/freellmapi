/**
 * Privacy and safety gates, exercised over HTTP against the running server:
 * 18+ attestation, consent gates, per-user photo isolation, CSRF/origin checks, metadata stripping, headers, cookies.
 */
import { expect, test, type PlaywrightWorkerArgs } from '@playwright/test';
import sharp from 'sharp';
import { portrait } from '../test/support/synthetic.js';
import { ApiUser, jpeg, PASSWORD, unique } from './support.js';

async function newUser(playwright: PlaywrightWorkerArgs['playwright'], baseURL: string): Promise<ApiUser> {
  return new ApiUser(await playwright.request.newContext({ baseURL }));
}

test('registration is refused server-side without the 18+ attestation', async ({ playwright, baseURL }) => {
  const u = await newUser(playwright, baseURL!);
  const status = await u.register(unique('minor'), PASSWORD, false);
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  expect(((await (await u.get('/api/auth/me')).json()) as { user: unknown }).user).toBeNull();
});

test('photo upload and AI analysis are refused until the matching consent exists, and again after it is withdrawn', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  expect(await a.register()).toBe(201);
  const front = jpeg('front.jpg', await portrait(5, 'front'));

  const before = await a.upload(front, { kind: 'face', pose: 'front' });
  expect(before.status()).toBe(403);
  expect(JSON.stringify(await before.json())).toMatch(/consent/i);

  expect((await a.consentAll()).status()).toBe(200);
  const ok = await a.upload(front, { kind: 'face', pose: 'front' });
  expect(ok.status()).toBe(201);
  const { photo } = (await ok.json()) as { photo: { id: string } };

  expect((await a.put('/api/consent', { biometric: true, ai_transfer: false, progress_retention: true })).status()).toBe(200);
  const analysis = await a.post('/api/analysis', { frontPhotoId: photo.id });
  expect(analysis.status()).toBe(403);
  expect(JSON.stringify(await analysis.json())).toMatch(/consent/i);

  expect((await a.put('/api/consent', { biometric: false, ai_transfer: false, progress_retention: false })).status()).toBe(200);
  expect((await a.upload(front, { kind: 'face', pose: 'front' })).status()).toBe(403);
});

test('a photo is private to its owner: another account and anonymous callers cannot read, list or delete it', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  const b = await newUser(playwright, baseURL!);
  const anon = await newUser(playwright, baseURL!);
  expect(await a.register()).toBe(201);
  expect(await b.register()).toBe(201);
  await a.consentAll();
  await b.consentAll();
  const up = await a.upload(jpeg('front.jpg', await portrait(7, 'front')), { kind: 'face', pose: 'front' });
  expect(up.status()).toBe(201);
  const id = ((await up.json()) as { photo: { id: string } }).photo.id;

  const own = await a.get(`/api/photos/${id}/image`);
  expect(own.status()).toBe(200);
  expect(own.headers()['content-type']).toMatch(/^image\//);
  expect((await own.body()).length).toBeGreaterThan(1000);

  const other = await b.get(`/api/photos/${id}/image`);
  expect([403, 404]).toContain(other.status());
  expect(other.headers()['content-type'] ?? '').not.toMatch(/^image\//);
  expect([403, 404]).toContain((await b.del(`/api/photos/${id}`)).status());
  const bList = (await (await b.get('/api/photos')).json()) as { photos: Array<{ id: string }> };
  expect(bList.photos.map((p) => p.id)).not.toContain(id);

  expect((await anon.get(`/api/photos/${id}/image`)).status()).toBe(401);
  expect((await a.get(`/api/photos/${id}/image`)).status()).toBe(200);
});

test('state-changing requests need the CSRF token and a same-site origin', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  expect(await a.register()).toBe(201);
  expect((await a.put('/api/consent', { biometric: true, ai_transfer: true, progress_retention: true }, false)).status()).toBe(403);
  expect((await a.post('/api/lifestyle/supportive', { enabled: true }, false)).status()).toBe(403);
  const evil = await a.ctx.put('/api/consent', { data: { biometric: true, ai_transfer: true, progress_retention: true }, headers: { 'x-csrf-token': a.csrf, origin: 'https://evil.example' } });
  expect(evil.status()).toBe(403);
  expect((await a.consentAll()).status()).toBe(200);
});

test('uploads are re-encoded: EXIF and GPS metadata never reach storage or come back out', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  expect(await a.register()).toBe(201);
  await a.consentAll();
  const marked = await sharp(await portrait(9, 'front')).withExif({ IFD0: { Copyright: 'secret-marker-4711', Artist: 'Someone Private' } }).jpeg({ quality: 92 }).toBuffer();
  expect(marked.includes(Buffer.from('secret-marker-4711'))).toBe(true);
  const up = await a.upload(jpeg('front.jpg', marked), { kind: 'face', pose: 'front' });
  expect(up.status()).toBe(201);
  const id = ((await up.json()) as { photo: { id: string } }).photo.id;
  const back = await (await a.get(`/api/photos/${id}/image`)).body();
  expect(back.includes(Buffer.from('secret-marker-4711'))).toBe(false);
  expect(back.includes(Buffer.from('Someone Private'))).toBe(false);
  const meta = await sharp(back).metadata();
  expect(meta.exif).toBeUndefined();
});

test('files that are not images are rejected before they reach storage', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  expect(await a.register()).toBe(201);
  await a.consentAll();
  const script = { name: 'front.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<?php echo 1; ?> not an image at all') };
  const r = await a.upload(script, { kind: 'face', pose: 'front' });
  expect(r.status()).toBeGreaterThanOrEqual(400);
  expect(r.status()).toBeLessThan(500);
});

test('transport hardening: CSP, nosniff, no framework banner, HttpOnly SameSite session cookie, no ciphertext on a public path', async ({ playwright, baseURL }) => {
  const a = await newUser(playwright, baseURL!);
  const home = await a.get('/');
  const h = home.headers();
  expect(h['content-security-policy']).toMatch(/default-src 'self'/);
  expect(h['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-powered-by']).toBeUndefined();
  expect(h['referrer-policy']).toBeTruthy();

  const reg = await a.ctx.post('/api/auth/register', { data: { email: unique('hdr'), password: PASSWORD, adult: true, locale: 'en' } });
  expect(reg.status()).toBe(201);
  const cookie = reg.headersArray().filter((x) => x.name.toLowerCase() === 'set-cookie').map((x) => x.value).join('\n');
  expect(cookie).toMatch(/chiaro_session=/);
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=(Strict|Lax)/i);

  expect((await a.get('/blobs/00000000000000000000000000000000.enc')).status()).toBe(404);
  expect((await a.get('/data/chiaro.sqlite')).status()).toBe(404);
  expect((await a.get('/.env')).status()).toBe(404);
});

test('the built client bundle contains no provider keys or secret-looking strings', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]!);
  expect(assets.length).toBeGreaterThan(0);
  for (const path of assets) {
    const js = await (await request.get(path)).text();
    expect(js, path).not.toMatch(/sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|MASTER_KEY|AI_API_KEY|BEGIN (?:RSA |EC )?PRIVATE KEY/);
  }
});
