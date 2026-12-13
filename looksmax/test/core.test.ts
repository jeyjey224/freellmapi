import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, openDb } from '../server/db.js';
import { open, seal } from '../server/lib/crypto.js';
import { portrait } from './support/synthetic.js';
import { Api, startHarness, type Harness } from './helpers.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.close(); });

describe('migrations', () => {
  it('apply from scratch on an empty database and are idempotent', () => {
    const db = openDb(':memory:');
    const applied = migrate(db);
    expect(applied.length).toBeGreaterThanOrEqual(2);
    expect(migrate(db)).toEqual([]);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    for (const t of ['users', 'sessions', 'consents', 'photos', 'analyses', 'wardrobe_items', 'tryon_jobs', 'progress_entries']) expect(tables).toContain(t);
  });
  it('are forward-only numbered files', () => {
    const files = readdirSync(join(import.meta.dirname, '../server/migrations'));
    expect(files.every((f) => /^\d{3}_[a-z_]+\.sql$/.test(f))).toBe(true);
  });
});

describe('crypto', () => {
  it('AES-256-GCM round trip, tamper and AAD detection', () => {
    const key = Buffer.alloc(32, 7);
    const sealed = seal(key, Buffer.from('secret'), Buffer.from('ref'));
    expect(open(key, sealed, Buffer.from('ref')).toString()).toBe('secret');
    expect(() => open(key, sealed, Buffer.from('other'))).toThrow();
    sealed[sealed.length - 1]! ^= 1;
    expect(() => open(key, sealed, Buffer.from('ref'))).toThrow();
  });
});

describe('auth', () => {
  it('registers, requires adult attestation, and uses a hardened cookie', async () => {
    const a = new Api(h.base);
    const bad = await a.post('/api/auth/register', { email: 'x@example.com', password: 'correct horse battery', adult: false });
    expect(bad.status).toBe(400);
    const r = await a.req('POST', '/api/auth/register', { email: 'adult@example.com', password: 'correct horse battery', adult: true });
    expect(r.status).toBe(201);
    const cookie = r.res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(r.json.user.adult).toBe(true);
  });
  it('gives generic errors and rate limits logins', async () => {
    const a = new Api(h.base);
    await a.register('gen@example.com');
    const b = new Api(h.base);
    const wrongPw = await b.post('/api/auth/login', { email: 'gen@example.com', password: 'wrong password!!' });
    const noUser = await b.post('/api/auth/login', { email: 'nobody@example.com', password: 'wrong password!!' });
    expect(wrongPw.status).toBe(401);
    expect(noUser.json.error.message).toBe(wrongPw.json.error.message);
  });
  it('enforces CSRF on authenticated writes and rejects cross-origin', async () => {
    const a = new Api(h.base);
    await a.register();
    const saved = a.csrf;
    a.csrf = '';
    expect((await a.put('/api/consent', { biometric: true, ai_transfer: true, progress_retention: false })).status).toBe(403);
    a.csrf = saved;
    const evil = await a.req('PUT', '/api/consent', { biometric: true, ai_transfer: true, progress_retention: false }, { headers: { origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    expect((await a.put('/api/consent', { biometric: true, ai_transfer: true, progress_retention: false })).status).toBe(200);
  });
  it('logout-all and password change end other sessions', async () => {
    const a = new Api(h.base);
    const { email, password } = await a.register();
    const b = new Api(h.base);
    await b.post('/api/auth/login', { email, password });
    expect((await b.get('/api/auth/me')).json.user.email).toBe(email);
    expect((await a.post('/api/auth/logout-all')).status).toBe(200);
    expect((await b.get('/api/auth/me')).json.user).toBeNull();
    const c = new Api(h.base);
    await c.post('/api/auth/login', { email, password });
    const d = new Api(h.base);
    await d.post('/api/auth/login', { email, password });
    expect((await c.post('/api/auth/password', { current: password, next: 'another long passphrase' })).status).toBe(200);
    expect((await d.get('/api/auth/me')).json.user).toBeNull();
  });
  it('rate limits repeated failed logins', async () => {
    const hh = await startHarness({}, { RATE_LIMIT_AUTH_MAX: '4' });
    try {
      const a = new Api(hh.base);
      let last = 0;
      for (let i = 0; i < 6; i++) last = (await a.post('/api/auth/login', { email: 'rl@example.com', password: 'nope nope nope' })).status;
      expect(last).toBe(429);
    } finally { await hh.close(); }
  });
});

describe('consent gate and uploads', () => {
  it('blocks photo upload until biometric consent is granted', async () => {
    const a = new Api(h.base);
    await a.register();
    const img = await portrait(1, 'front');
    const r = await a.upload(img, { kind: 'face', pose: 'front' });
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe('consent_required');
    await a.consentAll();
    const ok = await a.upload(img, { kind: 'face', pose: 'front' });
    expect(ok.status).toBe(201);
    expect(ok.json.photo.quality.accepted).toBe(true);
  });
  it('hardens uploads: strips EXIF/GPS, re-encodes, rejects non-images and disguised files', async () => {
    const a = new Api(h.base);
    await a.register();
    await a.consentAll();
    const base = await portrait(2, 'front');
    const withExif = await sharp(base).withExif({ IFD0: { Copyright: 'SECRET-OWNER' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 30/1 0/1' } as never }).jpeg().toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeTruthy();
    const up = await a.upload(withExif, { kind: 'face', pose: 'front' });
    expect(up.status).toBe(201);
    const img = await a.req('GET', `/api/photos/${up.json.photo.id}/image`, undefined, { raw: true });
    expect(img.status).toBe(200);
    const meta = await sharp(img.buf).metadata();
    expect(meta.exif).toBeUndefined();
    expect(img.buf!.toString('latin1')).not.toContain('SECRET-OWNER');
    expect(img.res.headers.get('cache-control')).toContain('no-store');
    // text disguised as .jpg
    expect((await a.upload(Buffer.from('<?php echo 1; ?>'), { kind: 'face', pose: 'front' }, 'evil.jpg', 'image/jpeg')).status).toBe(415);
    // formats the product never decodes are refused before any decoder runs: SVG (scriptable) and GIF
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#777"/></svg>');
    expect((await a.upload(svg, { kind: 'face', pose: 'front' }, 'x.jpg', 'image/jpeg')).status).toBe(415);
    expect((await a.upload(await sharp(base).gif().toBuffer(), { kind: 'face', pose: 'front' }, 'x.jpg', 'image/jpeg')).status).toBe(415);
    // pixel bomb: 7000x7000 png of one colour compresses tiny but exceeds the pixel limit
    const bomb = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#777' } }).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(12 * 1024 * 1024);
    expect((await a.upload(bomb, { kind: 'face', pose: 'front' })).status).toBe(413);
  });
  it('rejects blurry, tiny and dark photos with retake guidance', async () => {
    const a = new Api(h.base);
    await a.register();
    await a.consentAll();
    const sharpImg = await portrait(3, 'front');
    const blurry = await sharp(sharpImg).blur(14).jpeg().toBuffer();
    const r = await a.upload(blurry, { kind: 'face', pose: 'front' });
    expect(r.status).toBe(422);
    expect(r.json.quality.issues.map((i: { code: string }) => i.code)).toContain('blurry');
    expect(r.json.quality.issues[0].guidance.length).toBeGreaterThan(10);
    const tiny = await sharp(sharpImg).resize(240).jpeg().toBuffer();
    expect((await a.upload(tiny, { kind: 'face', pose: 'front' })).json.quality.issues.map((i: { code: string }) => i.code)).toContain('low_resolution');
    const dark = await sharp(sharpImg).modulate({ brightness: 0.12 }).jpeg().toBuffer();
    expect((await a.upload(dark, { kind: 'face', pose: 'front' })).json.quality.issues.map((i: { code: string }) => i.code)).toContain('underexposed');
  });
});

describe('authorisation and encryption at rest', () => {
  it("user B cannot read user A's photos; ids behave like missing ones", async () => {
    const a = new Api(h.base);
    const b = new Api(h.base);
    await a.register();
    await b.register();
    await a.consentAll();
    const up = await a.upload(await portrait(4, 'front'), { kind: 'face', pose: 'front' });
    const id = up.json.photo.id as string;
    expect((await a.req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status).toBe(200);
    expect((await b.req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status).toBe(404);
    expect((await new Api(h.base).req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status).toBe(401);
    expect((await b.del(`/api/photos/${id}`)).status).toBe(404);
    expect((await b.get('/api/photos')).json.photos).toHaveLength(0);
  });
  it('stores only ciphertext on disk, wrapped per-user keys, and no public static dir', async () => {
    const a = new Api(h.base);
    await a.register();
    await a.consentAll();
    const up = await a.upload(await portrait(5, 'front'), { kind: 'face', pose: 'front' });
    const row = h.db.prepare('SELECT blob_ref, user_id FROM photos WHERE id=?').get(up.json.photo.id) as { blob_ref: string; user_id: string };
    const file = readFileSync(h.ctx.blobs.rawPath(row.blob_ref));
    expect(file.subarray(28, 32).toString('hex')).not.toBe('ffd8ffe0');
    await expect(sharp(file).metadata()).rejects.toThrow();
    const plain = h.ctx.blobs.get(row.user_id, row.blob_ref);
    expect((await sharp(plain).metadata()).format).toBe('jpeg');
    const wrapped = (h.db.prepare('SELECT wrapped_key FROM users WHERE id=?').get(row.user_id) as { wrapped_key: Buffer }).wrapped_key;
    expect(wrapped.length).toBe(12 + 16 + 32);
    // another user's key cannot decrypt this blob
    const other = new Api(h.base);
    await other.register();
    const otherId = (await other.get('/api/auth/me')).json.user.id as string;
    expect(() => h.ctx.blobs.get(otherId, row.blob_ref)).toThrow();
    expect((await a.req('GET', `/blobs/${row.blob_ref}.enc`, undefined, { raw: true })).status).not.toBe(200);
  });
  it('refuses to start in production without MASTER_KEY', async () => {
    const { loadConfig } = await import('../server/config.js');
    const old = { ...process.env };
    delete process.env.MASTER_KEY;
    process.env.NODE_ENV = 'production';
    expect(() => loadConfig()).toThrow(/MASTER_KEY/);
    process.env.MASTER_KEY = 'too-short';
    expect(() => loadConfig()).toThrow(/too short/);
    process.env.MASTER_KEY = 'a'.repeat(64);
    expect(() => loadConfig()).not.toThrow();
    process.env.MASTER_KEY = 'a long passphrase that is plenty';
    expect(() => loadConfig()).not.toThrow();
    process.env = old;
  });
});

describe('export and hard delete', () => {
  it('exports JSON + images zip and deletes everything', async () => {
    const a = new Api(h.base);
    const { password, email } = await a.register();
    await a.consentAll();
    const up = await a.upload(await portrait(6, 'front'), { kind: 'face', pose: 'front' });
    const zip = await a.req('GET', '/api/account/export', undefined, { raw: true });
    expect(zip.status).toBe(200);
    expect(zip.buf!.subarray(0, 2).toString()).toBe('PK');
    expect(zip.buf!.includes(Buffer.from('data.json'))).toBe(true);
    const row = h.db.prepare('SELECT blob_ref, thumb_ref FROM photos WHERE id=?').get(up.json.photo.id) as { blob_ref: string; thumb_ref: string };
    const uid = (await a.get('/api/auth/me')).json.user.id as string;
    expect((await a.post('/api/account/delete', { password: 'wrong password!!', confirm: 'DELETE' })).status).toBe(403);
    expect((await a.post('/api/account/delete', { password, confirm: 'DELETE' })).status).toBe(200);
    expect(h.db.prepare('SELECT COUNT(*) c FROM photos WHERE user_id=?').get(uid)).toEqual({ c: 0 });
    expect(h.db.prepare('SELECT COUNT(*) c FROM users WHERE email=?').get(email)).toEqual({ c: 0 });
    expect(() => readFileSync(h.ctx.blobs.rawPath(row.blob_ref))).toThrow();
    expect(() => readFileSync(h.ctx.blobs.rawPath(row.thumb_ref))).toThrow();
    expect((await new Api(h.base).post('/api/auth/login', { email, password })).status).toBe(401);
  });
});
