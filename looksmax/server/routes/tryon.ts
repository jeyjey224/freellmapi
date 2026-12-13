import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAdult, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import type { ImageInput } from '../ai/types.js';
import { personLayout, runTryOn, type AttemptReport, type Garment } from '../engine/tryonPipeline.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import type { NormBox } from '../../shared/common.js';
import type { PersonLayout, PhotoPrecheck } from '../../shared/schemas-photo.js';
import type { TryOnVerdictAi } from '../../shared/schemas-style.js';
import { requireConsent } from './consent.js';

const SLOT: Record<string, string> = { tshirt: 'top', shirt: 'top', pants: 'bottom', shorts: 'bottom', jacket: 'outer', shoes: 'shoes', accessory: 'accessory' };

interface Row { id: string; person_photo_id: string; item_ids_json: string; status: string; attempts: number; result_photo_id: string | null; similarity_json: string | null; verdict_json: string | null; warning: string | null; favourite: number; created_at: string }

export function tryonView(r: Row) {
  const sim = j<{ final?: unknown; attempts?: unknown[] } | null>(r.similarity_json, null);
  return { id: r.id, status: r.status as 'verified' | 'warning' | 'withheld', personPhotoId: r.person_photo_id, itemIds: j<string[]>(r.item_ids_json, []), attempts: r.attempts, resultPhotoId: r.result_photo_id, similarity: sim?.final ?? null, attemptLog: sim?.attempts ?? [], verdict: j<TryOnVerdictAi | null>(r.verdict_json, null), warning: r.warning, favourite: r.favourite === 1, createdAt: r.created_at };
}

export function tryonRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  r.get('/', (req, res) => {
    const rows = ctx.db.prepare('SELECT * FROM tryon_jobs WHERE user_id=? ORDER BY favourite DESC, created_at DESC LIMIT 100').all(req.user!.id) as Row[];
    res.json({ tryons: rows.map(tryonView) });
  });

  r.get('/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const row = ctx.db.prepare('SELECT * FROM tryon_jobs WHERE id=? AND user_id=?').get(id, req.user!.id) as Row | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Try-on not found.');
    res.json({ tryon: tryonView(row) });
  });

  r.post('/', requireAdult, requireConsent(ctx, 'biometric', 'ai_transfer'), asyncH(async (req, res) => {
    const u = req.user!;
    const b = parse(z.object({ personPhotoId: z.string().uuid(), itemIds: z.array(z.string().uuid()).min(1).max(5) }), req.body);
    const gw = ctx.ai.scoped(u.id);
    if (!gw.isConfigured('imageEdit') || !gw.isConfigured('vision')) {
      throw new HttpError(503, 'not_configured', 'Virtual try-on needs a provider that supports image editing and vision. See the Status page for how to configure one; nothing is faked.');
    }
    const person = ctx.photos.row(u.id, b.personPhotoId);
    if (person.kind !== 'body') throw new HttpError(400, 'bad_photo', 'Choose a full-body photo for virtual try-on.');
    const rows = b.itemIds.map((id) => ctx.db.prepare('SELECT id, category, name, photo_id, cutout_photo_id FROM wardrobe_items WHERE id=? AND user_id=? AND archived=0').get(id, u.id) as { id: string; category: string; name: string; photo_id: string; cutout_photo_id: string | null } | undefined);
    if (rows.some((x) => !x)) throw new HttpError(404, 'not_found', 'One of the garments was not found.');
    const items = rows as NonNullable<(typeof rows)[number]>[];
    const slots = items.map((i) => SLOT[i.category]);
    if (new Set(slots).size !== slots.length) throw new HttpError(400, 'duplicate_slot', 'Pick at most one garment per slot (top, bottom, outerwear, shoes, accessory).');

    const jobId = ctx.jobs.start(u.id, 'tryon', { items: b.itemIds }, async (job) => {
      job.progress(0.03, 'Reading your photo');
      const base = (await ctx.photos.read(u.id, person.id, 'full')).data;
      const garments: Garment[] = [];
      for (const it of items) {
        const image: ImageInput = await ctx.photos.forAi(u.id, it.cutout_photo_id ?? it.photo_id, it.name, 1024);
        garments.push({ id: it.id, category: it.category, name: it.name, image });
      }
      // Person layout is computed once per photo and cached in its (encrypted) metadata record.
      const meta = j<{ layout?: PersonLayout; precheck?: PhotoPrecheck | null }>(person.meta_json, {});
      let layout = meta.layout;
      if (!layout) {
        const small = await ctx.photos.forAi(u.id, person.id, 'full-body photo');
        const fb: { personBox?: NormBox | null; faceBox?: NormBox | null } = { personBox: meta.precheck?.personBox ?? null, faceBox: meta.precheck?.faceBox ?? null };
        layout = await personLayout(gw, small, fb, u.locale);
        ctx.photos.setMeta(u.id, person.id, { layout });
      }
      const outcome = await runTryOn({ ai: gw, base, garments, layout, locale: u.locale, openAiStyleMask: ctx.ai.provider.name !== 'gemini-native', onProgress: (p, s) => job.progress(p, s) });
      job.progress(0.95, 'Saving');
      let resultId: string | null = null;
      if (outcome.image) resultId = (await ctx.photos.ingest(u.id, outcome.image, { kind: 'tryon', meta: { person: person.id, items: b.itemIds } })).id;
      const id = randomUUID();
      const log = outcome.attempts.map((a: AttemptReport) => ({ attempt: a.attempt, passed: a.passed, critical: a.critical, reasons: a.reasons.slice(0, 4), headSsim: a.similarity.headSsim, headHist: a.similarity.headHistDistance, headPhash: a.similarity.headPhashDistance, backgroundSsim: a.similarity.backgroundSsim, rawHeadSsim: a.similarity.rawHeadSsim }));
      ctx.db.prepare('INSERT INTO tryon_jobs(id,user_id,job_id,person_photo_id,item_ids_json,status,attempts,result_photo_id,raw_photo_id,similarity_json,verdict_json,warning,favourite,created_at) VALUES (?,?,?,?,?,?,?,?,NULL,?,?,?,0,?)')
        .run(id, u.id, null, person.id, JSON.stringify(b.itemIds), outcome.status, outcome.attempts.length, resultId, JSON.stringify({ final: outcome.final.similarity, attempts: log }), outcome.final.verdict ? JSON.stringify(outcome.final.verdict) : null, outcome.warning, now());
      audit(ctx.db, u.id, 'tryon', { id, status: outcome.status, attempts: outcome.attempts.length }, req.ip);
      return { tryonId: id, status: outcome.status };
    });
    res.status(202).json({ jobId });
  }));

  r.patch('/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = parse(z.object({ favourite: z.boolean() }), req.body);
    const d = ctx.db.prepare('UPDATE tryon_jobs SET favourite=? WHERE id=? AND user_id=?').run(b.favourite ? 1 : 0, id, req.user!.id);
    if (!d.changes) throw new HttpError(404, 'not_found', 'Try-on not found.');
    res.json({ tryon: tryonView(ctx.db.prepare('SELECT * FROM tryon_jobs WHERE id=?').get(id) as Row) });
  });

  r.delete('/:id', (req, res) => {
    const u = req.user!;
    const id = z.string().uuid().parse(req.params.id);
    const row = ctx.db.prepare('SELECT result_photo_id FROM tryon_jobs WHERE id=? AND user_id=?').get(id, u.id) as { result_photo_id: string | null } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Try-on not found.');
    ctx.db.prepare('DELETE FROM tryon_jobs WHERE id=?').run(id);
    ctx.db.prepare("DELETE FROM collection_items WHERE kind='tryon' AND ref_id=? AND user_id=?").run(id, u.id);
    if (row.result_photo_id && ctx.photos.tryRow(u.id, row.result_photo_id)) ctx.photos.remove(u.id, row.result_photo_id);
    res.json({ ok: true });
  });

  return r;
}
