/**
 * Seeds a demo account through the public HTTP API, exactly as a user would use the product.
 * Needs a running server that talks to the mock AI (see `npm run demo`). Everything here is synthetic:
 * the portraits and garments are generated drawings, and AI output comes from the test double.
 *
 *   BASE_URL=http://localhost:4140 DEMO_EMAIL=demo@chiaro.test npm run seed:demo
 */
import sharp from 'sharp';
import { INSTRUMENTS } from '../shared/instruments.js';
import { bodyPhoto, garmentPhoto, portrait, type GarmentKind } from '../test/support/synthetic.js';

const BASE = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 4140}`;
const EMAIL = process.env.DEMO_EMAIL ?? 'demo@chiaro.test';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-passphrase-2024';

let cookie = '';
let csrf = '';
async function call(method: string, path: string, body?: unknown, form?: FormData): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (csrf) headers['x-csrf-token'] = csrf;
  let payload: string | FormData | undefined = form;
  if (!form && body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  for (const c of res.headers.getSetCookie?.() ?? []) { const kv = c.split(';')[0]!; if (kv.startsWith('chiaro_session=')) cookie = kv; }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  if (json?.csrfToken) csrf = json.csrfToken;
  return { status: res.status, json };
}
const step = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
  try { const out = await fn(); console.log(`  ok    ${label}`); return out; } catch (e) { console.log(`  skip  ${label}: ${(e as Error).message}`); return null; }
};
const must = (r: { status: number; json: any }, ok: number[] = [200, 201, 202]) => { if (!ok.includes(r.status)) throw new Error(`${r.status} ${r.json?.error?.message ?? r.json?.message ?? JSON.stringify(r.json).slice(0, 120)}`); return r.json; };
async function job(jobId: string) {
  for (let i = 0; i < 400; i++) {
    const j = (await call('GET', `/api/jobs/${jobId}`)).json;
    if (j.status === 'done') return j.result;
    if (j.status === 'error' || j.status === 'failed') throw new Error(j.error?.message ?? 'job failed');
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('job timeout');
}
async function upload(buf: Buffer, fields: Record<string, string>): Promise<string> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'photo.jpg');
  const j = must(await call('POST', '/api/photos', undefined, form));
  return j.photo.id as string;
}
const dayOffset = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

// Landmark-derived values a browser would send for a front photo. The drawn portrait is synthetic, so these are fixed demo numbers.
const DEMO_GEOMETRY = JSON.stringify({ source: 'mediapipe-face-landmarker', symmetryDeviationPct: 3.4, thirds: { upper: 0.32, middle: 0.35, lower: 0.33 }, eyeSpacingRatio: 1.02, canthalTiltDegLeft: 3.1, canthalTiltDegRight: 2.6, fwhr: 1.88, jawToCheekRatio: 0.82, rollDeg: 1.2, yawEstimate: 0.6, keyPoints: { eyeOuterR: { x: 0.36, y: 0.4 }, eyeOuterL: { x: 0.64, y: 0.4 } }, limits: ['Demo values for a synthetic drawing, not a measurement of a real face.'] });

console.log(`Seeding ${BASE} as ${EMAIL}`);
const health = await call('GET', '/api/health').catch(() => ({ status: 0, json: null }));
if (health.status !== 200) { console.error(`No server at ${BASE}. Start one with "npm run demo" (or "npm start" with AI_PROVIDER=mock) first.`); process.exit(1); }

let reg = await call('POST', '/api/auth/register', { email: EMAIL, password: PASSWORD, adult: true, locale: 'en', displayName: 'Demo' });
if (reg.status === 409) reg = await call('POST', '/api/auth/login', { email: EMAIL, password: PASSWORD });
must(reg);
console.log('  ok    account ready');
await step('consent (all three scopes)', async () => must(await call('PUT', '/api/consent', { biometric: true, ai_transfer: true, progress_retention: true })));

const front = await step('face photos', async () => {
  const f = await upload(await portrait(11, 'front'), { kind: 'face', pose: 'front', geometry: DEMO_GEOMETRY });
  const l = await upload(await portrait(11, 'left-profile'), { kind: 'face', pose: 'left-profile' });
  const q = await upload(await portrait(11, 'three-quarter-left'), { kind: 'face', pose: 'three-quarter-left' });
  return { f, l, q };
});
const bodyId = await step('body photo', async () => upload(await bodyPhoto(7), { kind: 'body', pose: 'full-body' }));

if (front) {
  await step('face analysis', async () => job(must(await call('POST', '/api/analysis', { frontPhotoId: front.f, sidePhotoId: front.l, quarterPhotoId: front.q })).jobId));
  await step('roadmap', async () => job(must(await call('POST', '/api/roadmap/generate', {})).jobId));
  await step('grooming plan', async () => job(must(await call('POST', '/api/grooming', { photoId: front.f })).jobId));
  await step('hairstyle preview', async () => job(must(await call('POST', '/api/grooming/previews', { photoId: front.f, styleKey: 'textured-crop' })).jobId));
}

const closet: { kind: GarmentKind; colour: string; category?: string }[] = [
  { kind: 'tshirt', colour: '#6b6b3a' }, { kind: 'shirt', colour: '#8fb3d9' }, { kind: 'pants', colour: '#1c2a47' },
  { kind: 'pants', colour: '#b9b2a4' }, { kind: 'jacket', colour: '#36393e' }, { kind: 'shoes', colour: '#5e4330' }, { kind: 'accessory', colour: '#c99a2e' },
];
const itemIds: string[] = [];
for (const g of closet) {
  await step(`garment ${g.kind} ${g.colour}`, async () => {
    const form = new FormData();
    form.set('category', g.kind);
    form.set('file', new Blob([new Uint8Array(await garmentPhoto(g.kind, g.colour))], { type: 'image/jpeg' }), 'garment.jpg');
    itemIds.push(must(await call('POST', '/api/wardrobe/items', undefined, form)).item.id);
  });
}

await step('style profile', async () => must(await call('PUT', '/api/style/profile', { liked: ['minimalist', 'smart-casual', 'old-money'], colours: ['navy', 'cream', 'camel'], dislikedColours: ['mustard'], occasions: ['work', 'dates', 'casual'], climate: 'temperate', lifestyle: 'office', budget: 'mid', undertone: 'neutral', contrast: 'medium' })));
const outfitId = await step('saved outfit', async () => {
  const gen = must(await call('POST', '/api/style/outfits/generate', { occasion: 'work' }));
  const best = gen.outfits?.[0];
  if (!best) throw new Error('no suggestions');
  return must(await call('POST', '/api/style/outfits', { itemIds: best.itemIds, name: 'Monday, understated' })).outfit.id as string;
});
await step('collection', async () => {
  const c = must(await call('POST', '/api/style/collections', { name: 'Autumn rotation' })).collection;
  if (outfitId) must(await call('POST', `/api/style/collections/${c.id}/items`, { kind: 'outfit', refId: outfitId }));
});
await step('virtual try-on', async () => {
  if (!bodyId || itemIds.length < 3) throw new Error('needs a body photo and three garments');
  const pick = [itemIds[0]!, itemIds[2]!, itemIds[5]!].filter(Boolean);
  const out = await job(must(await call('POST', '/api/tryon', { personPhotoId: bodyId, itemIds: pick })).jobId);
  await call('PATCH', `/api/tryon/${out.tryonId}`, { favourite: true });
});

await step('lifestyle check-in', async () => {
  const answers: Record<string, Record<string, number>> = {};
  for (const inst of INSTRUMENTS.filter((i) => ['who5', 'rses', 'pss4'].includes(i.id))) {
    answers[inst.id] = Object.fromEntries(inst.items.map((it, n) => [it.id, Math.min(inst.options.length - 1, 2 + (n % 2))]));
  }
  return must(await call('POST', '/api/lifestyle', { answers }));
});

for (const [n, [daysAgo, light, sleep, workouts, mood]] of ([[27, 0.94, 6.5, 2, 3], [13, 1, 7, 3, 4], [1, 1.04, 7.5, 4, 4]] as const).entries()) {
  await step(`progress check-in ${n + 1}`, async () => {
    // same synthetic face each week, with slightly different light, so the comparison reads as one person over time
    const shot = await sharp(await portrait(11, 'front')).modulate({ brightness: light }).jpeg({ quality: 90 }).toBuffer();
    const photoId = await upload(shot, { kind: 'progress', pose: 'front', geometry: DEMO_GEOMETRY });
    must(await call('POST', '/api/progress/entries', { photoId, date: dayOffset(daysAgo), checkin: { sleepHours: sleep, workouts, skincareDays: 4 + n, mood, energy: mood }, note: n === 2 ? 'Same window, same lamp.' : undefined }));
  });
}

console.log(`\nDone. Sign in at ${BASE} with ${EMAIL} / ${PASSWORD}`);
