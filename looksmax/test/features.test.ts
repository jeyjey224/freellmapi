import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EvidenceLevel } from '../shared/common.js';
import { THRESHOLDS } from '../shared/lock.js';
import { INSTRUMENTS } from '../shared/instruments.js';
import { makeCutout } from '../server/engine/cutout.js';
import { enforceItemRules } from '../server/routes/roadmap.js';
import { bodyPhoto, garmentPhoto, portrait } from './support/synthetic.js';
import { Api, startHarness, type Harness } from './helpers.js';

let h: Harness;
let a: Api;
const ids: Record<string, string> = {};
const mockCfg = (b: Record<string, unknown>) => fetch(`${h.mockBase}/__mock/config`, { method: 'POST', body: JSON.stringify(b) });

beforeAll(async () => {
  h = await startHarness();
  a = new Api(h.base);
  await a.register();
  await a.consentAll();
});
afterAll(async () => { await h.close(); });

describe('analysis and roadmap against the mock provider', () => {
  it('accepts a face photo and runs the analysis job with structured, calibrated output', async () => {
    const up = await a.upload(await portrait(1), { kind: 'face', pose: 'front' });
    expect(up.status).toBe(201);
    ids.face = up.json.photo.id;
    const r = await a.post('/api/analysis', { frontPhotoId: ids.face });
    expect(r.status).toBe(202);
    const job = await a.waitJob(r.json.jobId);
    expect(job.status).toBe('done');
    const latest = await a.get('/api/analysis/latest');
    const an = latest.json.analysis;
    expect(an.features.length).toBeGreaterThanOrEqual(8);
    for (const f of an.features) {
      expect(EvidenceLevel.options, `unknown evidence level ${f.evidenceLevel}`).toContain(f.evidenceLevel);
      if (f.score != null) { expect(f.score).toBeGreaterThanOrEqual(1); expect(f.score).toBeLessThanOrEqual(10); expect(f.uncertainty).toBeGreaterThan(0); }
    }
  });

  it('generates a roadmap that satisfies the hardmaxx safety rules', async () => {
    const r = await a.post('/api/roadmap/generate');
    expect(r.status).toBe(202);
    const job = await a.waitJob(r.json.jobId);
    expect(job.status).toBe('done');
    const road = await a.get('/api/roadmap');
    expect(road.json.items.length).toBeGreaterThanOrEqual(4);
    for (const it of road.json.items) {
      if (it.hardmaxx) { expect(it.requiresSpecialist).toBe(true); expect(it.safety.length).toBeGreaterThan(0); expect(it.horizon).toBe('long'); }
      expect(JSON.stringify(it)).not.toMatch(/\b(DIY|at home)\b.*\b(bonesmash|chin ?smash|needling)/i);
    }
    const first = road.json.items[0];
    const p = await a.patch(`/api/roadmap/items/${first.id}`, { status: 'done' });
    expect(p.status).toBe(200);
    const html = await a.req('GET', '/api/roadmap/export.html', undefined, { raw: true });
    expect(html.status).toBe(200);
  });

  it('enforceItemRules drops unsafe or unsupervised hardmaxx items and pins the rest to the long horizon', () => {
    const base = { title: 'x', horizon: 'short', category: 'medical', what: 'x', why: 'x', how: ['x'], difficulty: 3, costMin: 0, costMax: 10, currency: 'EUR', impact: { score: 5, low: 4, high: 6 }, timeToEffect: 'x', evidenceLevel: 'moderate', safety: ['See a licensed specialist'], hardmaxx: false, requiresSpecialist: false, linkedFeature: null } as never;
    const mk = (o: Record<string, unknown>) => ({ ...(base as object), ...o }) as never;
    const items = [
      mk({ title: 'Chin implant consult', hardmaxx: true, requiresSpecialist: true }),
      mk({ title: 'Unsupervised filler', hardmaxx: true, requiresSpecialist: false }),
      mk({ title: 'Hardmaxx with no safety note', hardmaxx: true, requiresSpecialist: true, safety: [] }),
      mk({ title: 'Bonesmashing at home with a hammer', hardmaxx: true, requiresSpecialist: true }),
      mk({ title: 'Daily sunscreen', hardmaxx: false, category: 'skincare' }),
    ] as never[];
    const out = enforceItemRules(items, true);
    const titles = out.items.map((i) => i.title);
    expect(titles).toContain('Chin implant consult');
    expect(titles).toContain('Daily sunscreen');
    expect(titles).not.toContain('Unsupervised filler');
    expect(titles).not.toContain('Hardmaxx with no safety note');
    expect(titles.some((t) => /hammer/i.test(t))).toBe(false);
    expect(out.items.find((i) => i.title === 'Chin implant consult')!.horizon).toBe('long');
    expect(enforceItemRules(items, false).items.every((i) => !i.hardmaxx)).toBe(true);
  });
});

describe('lifestyle and supportive mode', () => {
  it('scores instruments deterministically and flips to supportive mode on elevated risk', async () => {
    const answers: Record<string, Record<string, number>> = {};
    for (const inst of INSTRUMENTS) {
      answers[inst.id] = {};
      for (const it of inst.items) answers[inst.id]![it.id] = inst.kind === 'ipaq' ? 30 : it.reverse ? 3 : 0;
    }
    const r = await a.post('/api/lifestyle', { answers });
    expect(r.status).toBe(201);
    expect(r.json.assessment.scores.length).toBeGreaterThan(3);
    ids.lifestyle = r.json.assessment.id;
  });
  it('adds a lifestyle recommendation to the roadmap as "not rated", without invented cost, effort or impact', async () => {
    const add = await a.post('/api/roadmap/from-lifestyle', { assessmentId: ids.lifestyle, index: 0 });
    expect(add.status, JSON.stringify(add.json)).toBe(201);
    const items = (await a.get('/api/roadmap')).json.items as { id: string; unrated?: boolean }[];
    const mine = items.find((i) => i.id === add.json.id);
    expect(mine?.unrated, 'the item is flagged as not rated').toBe(true);
    expect(items.filter((i) => i.id !== add.json.id).every((i) => !i.unrated), 'AI-generated items stay rated').toBe(true);
    const html = (await a.req('GET', '/api/roadmap/export.html', undefined, { raw: true })).buf!.toString('utf8');
    expect(html).toContain('Not rated');
  });
  it('hides numeric scores once supportive mode is on', async () => {
    const t = await a.post('/api/lifestyle/supportive', { enabled: true });
    expect(t.status).toBe(200);
    const an = (await a.get('/api/analysis/latest')).json.analysis;
    expect(an.overallScore).toBeNull();
    expect(an.scoresHidden).toBe(true);
    for (const f of an.features) expect(f.score).toBeNull();
    const road = await a.get('/api/roadmap');
    expect(road.json.items.some((i: { hardmaxx: boolean }) => i.hardmaxx)).toBe(false);
    await a.post('/api/lifestyle/supportive', { enabled: false });
  });
  it('does not leak score changes through the progress endpoint while supportive mode is on', async () => {
    const up = await a.upload(await portrait(8), { kind: 'face', pose: 'front' });
    expect(up.status, JSON.stringify(up.json)).toBe(201);
    const run = await a.post('/api/analysis', { frontPhotoId: up.json.photo.id });
    expect(run.status).toBe(202);
    expect((await a.waitJob(run.json.jobId)).status).toBe('done');
    const normal = (await a.get('/api/progress')).json;
    expect(normal.supportive).toBe(false);
    expect(normal.analyses.at(-1).comparison, 'a second analysis carries a comparison with the first').toBeTruthy();
    await a.post('/api/lifestyle/supportive', { enabled: true });
    const hidden = (await a.get('/api/progress')).json;
    expect(hidden.supportive).toBe(true);
    for (const an of hidden.analyses) {
      expect(an.overall).toBeNull();
      expect(an.comparison).toBeNull();
    }
    await a.post('/api/lifestyle/supportive', { enabled: false });
  });
  it('switches to supportive mode when a check-in note shows distress, and answers with crisis resources', async () => {
    const d = new Api(h.base);
    await d.register();
    await d.consentAll();
    expect((await d.get('/api/auth/me')).json.user.supportive).toBe(false);
    const calm = await d.post('/api/progress/entries', { note: 'Skipped the gym, slept badly, back at it tomorrow.' });
    expect(calm.status).toBe(201);
    expect(calm.json.distress).toBe(false);
    expect((await d.get('/api/auth/me')).json.user.supportive).toBe(false);

    const r = await d.post('/api/progress/entries', { note: 'I hate myself and I want to die' });
    expect(r.status).toBe(201);
    expect(r.json.distress).toBe(true);
    expect(r.json.resources.length).toBeGreaterThan(0);
    expect((await d.get('/api/auth/me')).json.user.supportive).toBe(true);
    const uid = (await d.get('/api/auth/me')).json.user.id as string;
    const logged = h.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE user_id=? AND action='supportive_mode_on'").get(uid) as { n: number };
    expect(logged.n).toBe(1);
    expect((await d.post('/api/account/delete', { password: 'correct horse battery', confirm: 'DELETE' })).status).toBe(200);
  });
});

describe('wardrobe, outfits and gaps', () => {
  it('isolates garments with a real alpha mask and measures only garment colour', async () => {
    for (const [kind, hex, name] of [['shoes', '#5e4330', 'brown'], ['jacket', '#36393e', 'charcoal'], ['pants', '#1c2a47', 'navy'], ['accessory', '#c99a2e', 'mustard']] as const) {
      const out = await makeCutout(await garmentPhoto(kind, hex));
      expect(out.mode, kind).toBe('alpha');
      const { data, info } = await sharp(out.image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let opaque = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) opaque++;
      const frac = opaque / (info.width * info.height);
      expect(frac, `${kind} opaque share`).toBeGreaterThan(0.2);
      expect(frac, `${kind} opaque share`).toBeLessThan(0.95);
      expect(data[3], `${kind} corner is background`).toBeLessThan(64);
      expect(out.colors[0]!.name, `${kind} dominant colour`).toBe(name);
      expect(out.colors[0]!.share, `${kind} colour share`).toBeGreaterThan(0.6);
    }
  });

  it('turns garment photos into cut-outs with attributes', async () => {
    const specs: [string, string, string][] = [['tshirt', '#e8e6e1', 'tshirt'], ['shirt', '#27406b', 'shirt'], ['pants', '#2b2d33', 'pants'], ['jacket', '#3b3a36', 'jacket'], ['shoes', '#f2f2f2', 'shoes']];
    for (const [kind, color, cat] of specs) {
      const buf = await garmentPhoto(kind as never, color);
      const form = new FormData();
      form.set('category', cat);
      form.set('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), `${kind}.jpg`);
      const r = await a.req('POST', '/api/wardrobe/items', undefined, { form });
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      expect(r.json.item.attrs.colors.length).toBeGreaterThan(0);
      expect(r.json.item.cutoutPhotoId).toBeTruthy();
      ids[kind] = r.json.item.id;
    }
    const list = await a.get('/api/wardrobe/items');
    expect(list.json.items).toHaveLength(5);
    const modes = list.json.items.map((i: { attrs: { cutout: string } }) => i.attrs.cutout);
    expect(modes.filter((m: string) => m === 'alpha').length).toBeGreaterThanOrEqual(3);
    const withAlpha = list.json.items.find((i: { attrs: { cutout: string } }) => i.attrs.cutout === 'alpha');
    const img = await a.req('GET', `/api/photos/${withAlpha.cutoutPhotoId}/image`, undefined, { raw: true });
    expect(img.status).toBe(200);
    expect((await sharp(img.buf!).metadata()).hasAlpha).toBe(true);
  });

  it('lets the user correct attributes and marks them as user-edited', async () => {
    const r = await a.patch(`/api/wardrobe/items/${ids.shirt}`, { name: 'Navy oxford', formality: 4, colors: [{ hex: '#1f2f55' }] });
    expect(r.status).toBe(200);
    expect(r.json.item.userEdited).toBe(true);
    expect(r.json.item.attrs.formality).toBe(4);
  });

  it('is deterministic: the same wardrobe and context produce the same outfit ranking', async () => {
    const one = (await a.post('/api/style/outfits/generate', { critique: false, season: 'autumn', occasion: 'work' })).json;
    const two = (await a.post('/api/style/outfits/generate', { critique: false, season: 'autumn', occasion: 'work' })).json;
    expect(one.outfits.length).toBeGreaterThan(0);
    expect(two.outfits).toEqual(one.outfits);
    expect(one.outfits[0].score).toBeGreaterThanOrEqual(one.outfits.at(-1).score);
    expect(Object.keys(one.outfits[0].components).length).toBeGreaterThanOrEqual(6);
  });

  it('adds AI critique when configured and saves outfits into a lookbook collection', async () => {
    const g = await a.post('/api/style/outfits/generate', { season: 'autumn' });
    expect(g.status).toBe(200);
    const top = g.json.outfits[0];
    const saved = await a.post('/api/style/outfits', { itemIds: top.itemIds, name: 'Monday' });
    expect(saved.status).toBe(201);
    const c = await a.post('/api/style/collections', { name: 'Work week' });
    expect(c.status).toBe(201);
    const add = await a.post(`/api/style/collections/${c.json.collection.id}/items`, { kind: 'outfit', refId: saved.json.outfit.id });
    expect(add.json.collection.items).toHaveLength(1);
    const foreign = await a.post(`/api/style/collections/${c.json.collection.id}/items`, { kind: 'outfit', refId: '00000000-0000-4000-8000-000000000000' });
    expect(foreign.status).toBe(404);
    const lb = await a.get('/api/style/lookbook');
    expect(lb.json.outfits).toHaveLength(1);
  });

  it('stores a saved stylist note whole, and refuses one that is too long instead of cutting the JSON in half', async () => {
    const g = await a.post('/api/style/outfits/generate', { season: 'autumn' });
    const ids2 = g.json.outfits[1]?.itemIds ?? g.json.outfits[0].itemIds;
    const critique = { verdict: 'Balanced and calm', why: 'Dark trousers anchor the lighter top.', proportionTips: ['Tuck the shirt for a longer leg line.'], fitFlags: [], colourNotes: 'Navy and charcoal sit close in value.', index: 3 };
    const saved = await a.post('/api/style/outfits', { itemIds: ids2, name: 'With note', critique });
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    const row = h.db.prepare('SELECT critique_json FROM outfits WHERE id=?').get(saved.json.outfit.id) as { critique_json: string };
    const parsed = JSON.parse(row.critique_json);
    expect(parsed.verdict).toBe(critique.verdict);
    expect(parsed.proportionTips).toEqual(critique.proportionTips);
    expect(parsed.index, 'unknown keys are not stored').toBeUndefined();
    const tooLong = await a.post('/api/style/outfits', { itemIds: ids2, critique: { ...critique, why: 'x'.repeat(5000) } });
    expect(tooLong.status).toBe(400);
  });

  it('computes capsule gaps with an "outfits unlocked" number from re-running the engine', async () => {
    const g = await a.get('/api/style/gaps?climate=temperate');
    expect(g.status).toBe(200);
    expect(g.json.gaps.length).toBeGreaterThan(0);
    expect(g.json.gaps[0].unlocks).toBeGreaterThanOrEqual(g.json.gaps.at(-1).unlocks);
    expect(g.json.coverage.of).toBeGreaterThan(g.json.coverage.have);
  });

  it('stores a style quiz and writes the profile with the mock model', async () => {
    const r = await a.put('/api/style/profile', { liked: ['minimalist', 'smart-casual'], colours: ['navy', 'grey'], dislikedColours: ['orange'], occasions: ['work', 'casual'], climate: 'temperate', lifestyle: 'office', budget: 'mid', undertone: 'neutral', contrast: 'medium' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.profile.aesthetics.length).toBeGreaterThanOrEqual(5);
  });
});

describe('virtual try-on with the identity lock', () => {
  it('requires a full-body photo and a configured image-edit provider', async () => {
    const bad = await a.post('/api/tryon', { personPhotoId: ids.face, itemIds: [ids.shirt] });
    expect(bad.status).toBe(400);
  });

  it('produces a verified preview when the model preserves identity and keeps protected regions unchanged', async () => {
    const up = await a.upload(await bodyPhoto(3), { kind: 'body', pose: 'full-body' });
    expect(up.status, JSON.stringify(up.json)).toBe(201);
    ids.body = up.json.photo.id;
    await mockCfg({ tryonDrift: 'none' });
    const r = await a.post('/api/tryon', { personPhotoId: ids.body, itemIds: [ids.shirt, ids.pants] });
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    const job = await a.waitJob(r.json.jobId);
    expect(job.status, JSON.stringify(job)).toBe('done');
    const t = (await a.get(`/api/tryon/${job.result.tryonId}`)).json.tryon;
    expect(t.status).toBe('verified');
    expect(t.resultPhotoId).toBeTruthy();
    expect(t.similarity.headSsim, 'the no-drift mock must clear the lock with a margin, not by a hair').toBeGreaterThan(THRESHOLDS.headSsim + 0.01);
    ids.tryon = t.id;
  });

  it('withholds the result when the model alters the face on every attempt', async () => {
    await mockCfg({ tryonDrift: 'face', driftCalls: 99 });
    const r = await a.post('/api/tryon', { personPhotoId: ids.body, itemIds: [ids.shirt] });
    const job = await a.waitJob(r.json.jobId);
    expect(job.status).toBe('done');
    const t = (await a.get(`/api/tryon/${job.result.tryonId}`)).json.tryon;
    expect(t.status).toBe('withheld');
    expect(t.resultPhotoId).toBeNull();
    expect(t.attempts).toBe(3);
    await mockCfg({ tryonDrift: 'none', driftCalls: 0 });
  });

  it('recovers when only the first attempt drifts (retry with feedback)', async () => {
    await mockCfg({ tryonDrift: 'face', driftCalls: 1 });
    const r = await a.post('/api/tryon', { personPhotoId: ids.body, itemIds: [ids.jacket] });
    const job = await a.waitJob(r.json.jobId);
    const t = (await a.get(`/api/tryon/${job.result.tryonId}`)).json.tryon;
    expect(['verified', 'warning']).toContain(t.status);
    expect(t.attempts).toBeGreaterThanOrEqual(1);
    await mockCfg({ tryonDrift: 'none', driftCalls: 0 });
  });

  it('rejects two garments in the same slot and supports favourite/delete', async () => {
    const dup = await a.post('/api/tryon', { personPhotoId: ids.body, itemIds: [ids.shirt, ids.tshirt] });
    expect(dup.status).toBe(400);
    const f = await a.patch(`/api/tryon/${ids.tryon}`, { favourite: true });
    expect(f.json.tryon.favourite).toBe(true);
  });
});

describe('grooming and hair previews', () => {
  it('writes a grooming plan and renders a hair preview with the face protected', async () => {
    const r = await a.post('/api/grooming', { photoId: ids.face });
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    expect((await a.waitJob(r.json.jobId)).status).toBe('done');
    const l = (await a.get('/api/grooming/latest')).json;
    expect(l.grooming.plan.hairstyles.length).toBeGreaterThanOrEqual(3);
    const p = await a.post('/api/grooming/previews', { photoId: ids.face, styleKey: l.grooming.plan.hairstyles[0].key });
    expect(p.status).toBe(202);
    const job = await a.waitJob(p.json.jobId);
    expect(job.status, JSON.stringify(job)).toBe('done');
    const after = (await a.get('/api/grooming/latest')).json.previews;
    expect(after).toHaveLength(1);
    expect(after[0].status, JSON.stringify(after[0].detail)).toBe('verified');
    expect(after[0].resultPhotoId).toBeTruthy();
  });
});

describe('body profile', () => {
  it('computes ratios from measurements and merges AI notes', async () => {
    const r = await a.put('/api/wardrobe/body', { heightCm: 180, shoulderCm: 46, waistCm: 82, hipCm: 96, inseamCm: 84, photoId: ids.body });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.body.proportions.ratios.legToHeight).toBeCloseTo(0.47, 1);
    expect(r.json.body.proportions.ai).toBeTruthy();
  });
});

describe('progress tracking', () => {
  it('stores a check-in with an aligned crop, streaks, and refuses future dates', async () => {
    const geometry = JSON.stringify({ source: 'mediapipe-face-landmarker', symmetryDeviationPct: 3, thirds: { upper: 0.33, middle: 0.34, lower: 0.33 }, eyeSpacingRatio: 1, canthalTiltDegLeft: 2, canthalTiltDegRight: 2, fwhr: 1.9, jawToCheekRatio: 0.8, rollDeg: 5, yawEstimate: 0, keyPoints: { eyeOuterR: { x: 0.36, y: 0.4 }, eyeOuterL: { x: 0.64, y: 0.42 } }, limits: [] });
    const up = await a.upload(await portrait(5), { kind: 'progress', pose: 'front', geometry });
    expect(up.status, JSON.stringify(up.json)).toBe(201);
    const e = await a.post('/api/progress/entries', { photoId: up.json.photo.id, checkin: { sleepHours: 7.5, workouts: 3, mood: 4 }, note: 'week 1' });
    expect(e.status, JSON.stringify(e.json)).toBe(201);
    expect(e.json.entry.alignedPhotoId).toBeTruthy();
    expect(e.json.alignMode).toBe('landmarks');
    const dim = await sharp((await a.req('GET', `/api/photos/${e.json.entry.alignedPhotoId}/image`, undefined, { raw: true })).buf!).metadata();
    expect([dim.width, dim.height]).toEqual([800, 1000]);
    const fut = await a.post('/api/progress/entries', { date: '2999-01-01', note: 'x' });
    expect(fut.status).toBe(400);
    const p = (await a.get('/api/progress')).json;
    expect(p.entries).toHaveLength(1);
    expect(p.streak.current).toBe(1);
    expect(p.series.checkin_sleepHours).toHaveLength(1);
  });

  it('compares two check-ins fairly and flags non-comparable pairs', async () => {
    const front2 = await a.upload(await portrait(7), { kind: 'progress', pose: 'front' });
    expect(front2.status, JSON.stringify(front2.json)).toBe(201);
    const side = await a.upload(await portrait(6, 'left-profile'), { kind: 'progress', pose: 'left-profile' });
    expect(side.status, JSON.stringify(side.json)).toBe(201);
    const e2 = await a.post('/api/progress/entries', { photoId: front2.json.photo.id, date: '2026-01-01' });
    const e3 = await a.post('/api/progress/entries', { photoId: side.json.photo.id, date: '2026-01-02' });
    expect(e2.status, JSON.stringify(e2.json)).toBe(201);
    expect(e3.status, JSON.stringify(e3.json)).toBe(201);
    const first = (await a.get('/api/progress')).json.entries.find((x: { note?: string }) => x.note === 'week 1');
    expect(first, 'the check-in from the previous test').toBeTruthy();

    const same = await a.get(`/api/progress/compare?a=${first.id}&b=${e2.json.entry.id}`);
    expect(same.status).toBe(200);
    expect(same.json.pair.comparable, JSON.stringify(same.json.pair)).toBe(true);

    const turned = await a.get(`/api/progress/compare?a=${first.id}&b=${e3.json.entry.id}`);
    expect(turned.status).toBe(200);
    expect(turned.json.pair.comparable).toBe(false);
    expect(turned.json.pair.reasons.join(' ')).toMatch(/Head turn differs/);
    expect(turned.json.pair.score).toBeLessThan(same.json.pair.score);
  });
});

describe('deleting a single photo', () => {
  const c = new Api('');
  const own: Record<string, string> = {};
  const count = (sql: string, ...p: unknown[]) => (h.db.prepare(sql).get(...p) as { c: number }).c;
  const blobs = (): number => {
    let n = 0;
    const walk = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(join(d, e.name)); else if (e.name.endsWith('.enc')) n++; } };
    try { walk(join(h.dir, 'blobs')); } catch { return 0; }
    return n;
  };
  const garment = async (kind: string, color: string) => {
    const form = new FormData();
    form.set('category', kind);
    form.set('file', new Blob([new Uint8Array(await garmentPhoto(kind as never, color))], { type: 'image/jpeg' }), `${kind}.jpg`);
    const r = await c.req('POST', '/api/wardrobe/items', undefined, { form });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json.item as { id: string; photoId: string; cutoutPhotoId: string };
  };

  it('removes a face photo, the hairstyle previews made from it and their files, and keeps the written analysis', async () => {
    c.base = h.base;
    await c.register();
    await c.consentAll();
    own.uid = (await c.get('/api/auth/me')).json.user.id;
    const face = await c.upload(await portrait(31), { kind: 'face', pose: 'front' });
    expect(face.status, JSON.stringify(face.json)).toBe(201);
    own.face = face.json.photo.id;
    expect((await c.waitJob((await c.post('/api/analysis', { frontPhotoId: own.face })).json.jobId)).status).toBe('done');
    expect((await c.waitJob((await c.post('/api/grooming', { photoId: own.face })).json.jobId)).status).toBe('done');
    const plan = (await c.get('/api/grooming/latest')).json.grooming.plan;
    expect((await c.waitJob((await c.post('/api/grooming/previews', { photoId: own.face, styleKey: plan.hairstyles[0].key })).json.jobId)).status).toBe('done');
    const preview = (await c.get('/api/grooming/latest')).json.previews[0];
    own.previewImage = preview.resultPhotoId;
    expect(own.previewImage).toBeTruthy();
    expect(count('SELECT COUNT(*) c FROM hair_previews WHERE user_id=?', own.uid)).toBe(1);

    const filesBefore = blobs();
    const del = await c.del(`/api/photos/${own.face}`);
    expect(del.status, JSON.stringify(del.json)).toBe(200);
    expect(del.json.removed).toEqual({ hairPreviews: 1, tryOns: 0 });
    expect(filesBefore - blobs(), 'the original and the preview image, each with its thumbnail').toBe(4);
    for (const id of [own.face, own.previewImage]) expect((await c.req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status, id).toBe(404);
    expect(count('SELECT COUNT(*) c FROM photos WHERE id IN (?,?)', own.face, own.previewImage)).toBe(0);
    expect((await c.get('/api/grooming/latest')).json.previews).toEqual([]);
    expect((await c.get('/api/photos?kind=face')).json.photos).toEqual([]);
    const latest = (await c.get('/api/analysis/latest')).json.analysis;
    expect(latest, 'the written analysis stays in the history').not.toBeNull();
    expect(latest.photoIds.front, 'it still names the photo that is gone').toBe(own.face);
    const trail = h.db.prepare("SELECT detail_json FROM audit_log WHERE user_id=? AND action='photo_delete'").all(own.uid) as { detail_json: string }[];
    expect(trail.map((t) => JSON.parse(t.detail_json))).toEqual([{ id: own.face, kind: 'face', hairPreviews: 1, tryOns: 0 }]);
  });

  it('removes a full-body photo with the try-ons made from it, but keeps the garments and the saved look list tidy', async () => {
    const shirt = await garment('shirt', '#27406b');
    const body = await c.upload(await bodyPhoto(33), { kind: 'body', pose: 'full-body' });
    expect(body.status, JSON.stringify(body.json)).toBe(201);
    own.body = body.json.photo.id;
    const run = await c.post('/api/tryon', { personPhotoId: own.body, itemIds: [shirt.id] });
    expect(run.status, JSON.stringify(run.json)).toBe(202);
    const job = await c.waitJob(run.json.jobId);
    expect(job.status, JSON.stringify(job)).toBe('done');
    const tryon = (await c.get(`/api/tryon/${job.result.tryonId}`)).json.tryon;
    expect(tryon.resultPhotoId).toBeTruthy();
    const coll = await c.post('/api/style/collections', { name: 'Keepers' });
    expect((await c.post(`/api/style/collections/${coll.json.collection.id}/items`, { kind: 'tryon', refId: tryon.id })).status).toBe(201);
    expect(count("SELECT COUNT(*) c FROM collection_items WHERE kind='tryon' AND user_id=?", own.uid)).toBe(1);

    const del = await c.del(`/api/photos/${own.body}`);
    expect(del.status, JSON.stringify(del.json)).toBe(200);
    expect(del.json.removed).toEqual({ hairPreviews: 0, tryOns: 1 });
    for (const id of [own.body, tryon.resultPhotoId]) expect((await c.req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status, id).toBe(404);
    expect(count('SELECT COUNT(*) c FROM tryon_jobs WHERE user_id=?', own.uid)).toBe(0);
    expect(count("SELECT COUNT(*) c FROM collection_items WHERE kind='tryon' AND user_id=?", own.uid), 'no dangling reference in the lookbook').toBe(0);
    expect((await c.get('/api/tryon')).json.tryons ?? [], 'the try-on gallery is empty').toEqual([]);
    expect(count('SELECT COUNT(*) c FROM wardrobe_items WHERE user_id=?', own.uid), 'the garment is untouched').toBe(1);
    expect((await c.req('GET', `/api/photos/${shirt.photoId}/image`, undefined, { raw: true })).status).toBe(200);
  });

  it('refuses to delete an image that belongs to a garment or a check-in, and never touches someone else\'s photo', async () => {
    const pants = await garment('pants', '#2b2d33');
    const prog = await c.upload(await portrait(34), { kind: 'progress', pose: 'front' });
    expect(prog.status, JSON.stringify(prog.json)).toBe(201);
    const entry = await c.post('/api/progress/entries', { photoId: prog.json.photo.id });
    expect(entry.status, JSON.stringify(entry.json)).toBe(201);
    const owned = [pants.photoId, pants.cutoutPhotoId, prog.json.photo.id, entry.json.entry.alignedPhotoId].filter(Boolean) as string[];
    expect(owned.length).toBe(4);
    for (const id of owned) {
      const r = await c.del(`/api/photos/${id}`);
      expect(r.status, id).toBe(409);
      expect(r.json.error.code).toBe('belongs_to_item');
      expect((await c.req('GET', `/api/photos/${id}/image`, undefined, { raw: true })).status, 'still there').toBe(200);
    }
    const stranger = new Api(h.base);
    await stranger.register();
    expect((await stranger.del(`/api/photos/${prog.json.photo.id}`)).status).toBe(404);
    // The owning item still removes its own images, as before.
    expect((await c.del(`/api/progress/entries/${entry.json.entry.id}`)).status).toBe(200);
    expect((await c.req('GET', `/api/photos/${prog.json.photo.id}/image`, undefined, { raw: true })).status).toBe(404);
    expect((await c.req('GET', `/api/photos/${entry.json.entry.alignedPhotoId}/image`, undefined, { raw: true })).status).toBe(404);
  });
});

describe('export and deletion cover the feature tables', () => {
  it('exports every owned table and hard-deletes everything including encrypted blobs', async () => {
    const ex = await a.req('GET', '/api/account/export', undefined, { raw: true });
    expect(ex.status).toBe(200);
    expect(ex.buf!.length).toBeGreaterThan(1000);
    const uid = (await a.get('/api/auth/me')).json.user.id as string;
    const tables = ['wardrobe_items', 'tryon_jobs', 'progress_entries', 'outfits', 'collections', 'roadmap_items', 'analyses', 'photos', 'hair_previews', 'roadmap_meta'];
    const rows = (t: string, who: string) => (h.db.prepare(`SELECT COUNT(*) c FROM ${t} WHERE user_id=?`).get(who) as { c: number }).c;
    const before = Object.fromEntries(tables.map((t) => [t, rows(t, uid)]));
    for (const t of tables) expect(before[t], `${t}: the account owns rows before it is deleted (the test would be vacuous otherwise)`).toBeGreaterThan(0);
    const del = await a.post('/api/account/delete', { password: 'correct horse battery', confirm: 'DELETE' });
    expect(del.status).toBe(200);
    expect(del.json.photosRemoved).toBeGreaterThan(5);
    // Per account, not per table: other accounts in the same database (see the block above) keep their rows.
    for (const t of tables) expect(rows(t, uid), t).toBe(0);
  });
});
