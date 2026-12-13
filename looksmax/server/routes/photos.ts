import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { asyncH, HttpError, parse } from '../lib/http.js';
import { MAX_UPLOAD_BYTES, hardenImage } from '../photos/pipeline.js';
import { evaluateQuality, measure } from '../photos/quality.js';
import { visionPrecheck } from '../photos/precheck.js';
import { hasConsent, requireConsent } from './consent.js';
import { AiError } from '../ai/types.js';
import { PoseSchema, type Pose } from '../../shared/common.js';
import { GeometryMetrics } from '../../shared/schemas-photo.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 8, fieldSize: 64 * 1024 } });

const Fields = z.object({ kind: z.enum(['face', 'body', 'progress']), pose: PoseSchema.optional(), geometry: z.string().max(60_000).optional() });

export function photoRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  r.post('/', requireConsent(ctx, 'biometric'), upload.single('file'), asyncH(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'no_file', 'Attach an image in the "file" field.');
    const f = parse(Fields, req.body);
    const u = req.user!;
    if (f.kind === 'progress' && !hasConsent(ctx, u.id, 'progress_retention')) throw new HttpError(403, 'consent_required', 'Consent is required before progress photos are kept over time.', { missing: ['progress_retention'] });
    const wait = ctx.limiters.account.take(`up:${u.id}`);
    if (wait) throw new HttpError(429, 'rate_limited', 'You are uploading too quickly. Wait a moment.');
    const hard = await hardenImage(req.file.buffer);
    const stats = await measure(hard.main, { width: hard.originalWidth, height: hard.originalHeight });
    const kind = f.kind;
    const pose: Pose | undefined = f.pose ?? (kind === 'body' ? 'full-body' : kind === 'progress' ? 'front' : undefined);
    let precheck = null;
    let skipped: string | undefined;
    const aiOk = ctx.ai.provider.isConfigured('vision') && hasConsent(ctx, u.id, 'ai_transfer');
    if (!ctx.ai.provider.isConfigured('vision')) skipped = 'AI not configured: pose, expression and filter checks were skipped.';
    else if (!hasConsent(ctx, u.id, 'ai_transfer')) skipped = 'AI transfer consent is off: pose, expression and filter checks were skipped.';
    // Fail fast on deterministic problems before spending an AI call.
    const pre = evaluateQuality({ kind, ...(pose ? { expectedPose: pose } : {}), stats, precheck: null });
    const detBlocked = pre.report.issues.some((i) => i.severity === 'block' && i.code !== 'vision_unchecked');
    if (aiOk && !detBlocked) {
      try {
        const sharp = (await import('sharp')).default;
        const small = await sharp(hard.main).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
        precheck = await visionPrecheck(ctx.ai.scoped(u.id), { data: small, mime: 'image/jpeg' }, kind, pose, u.locale);
      } catch (e) {
        if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
        skipped = e instanceof AiError ? `AI pre-check unavailable: ${e.message}` : 'AI pre-check failed.';
      }
    }
    const { report, comparability } = evaluateQuality({ kind, ...(pose ? { expectedPose: pose } : {}), stats, precheck, ...(skipped ? { visionSkippedReason: skipped } : {}) });
    if (!report.accepted) {
      audit(ctx.db, u.id, 'photo_rejected', { kind, codes: report.issues.map((i) => i.code) }, req.ip);
      res.status(422).json({ error: { code: 'photo_rejected', message: 'This photo did not pass the quality check.' }, quality: report });
      return;
    }
    let geometry = null;
    let geometryDropped = false;
    if (f.geometry && kind !== 'body') {
      try {
        const g = GeometryMetrics.safeParse(JSON.parse(f.geometry));
        if (g.success) geometry = g.data;
        else geometryDropped = true;
      } catch {
        geometryDropped = true;
      }
    }
    const row = await ctx.photos.storeHardened(u.id, hard.main, hard.thumb, hard.width, hard.height, { kind, pose: pose ?? null, quality: report, comparability, geometry, meta: { precheck } });
    audit(ctx.db, u.id, 'photo_upload', { kind, id: row.id }, req.ip);
    res.status(201).json({ photo: ctx.photos.view(row), geometryDropped });
  }));

  r.get('/', (req, res) => {
    const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
    res.json({ photos: ctx.photos.list(req.user!.id, kind) });
  });

  r.get('/:id/image', asyncH(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const variant = req.query.variant === 'thumb' ? 'thumb' : 'full';
    const { data, mime } = await ctx.photos.read(req.user!.id, id, variant);
    res.set({ 'content-type': mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; sandbox" });
    res.send(data);
  }));

  r.put('/:id/geometry', asyncH(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const g = parse(GeometryMetrics, req.body);
    ctx.photos.setGeometry(req.user!.id, id, g);
    res.json({ ok: true });
  }));

  /**
   * Deleting an original (a face or full-body photo) also deletes the images that were made from it: hairstyle previews
   * for a face photo, try-on results for a body photo. Check-in, garment, try-on and preview images belong to the item
   * they sit in and go with it, so deleting one of those directly is refused instead of leaving the item half empty.
   * Written results and numbers (an analysis, a body profile) are not images and stay in the history.
   */
  r.delete('/:id', asyncH(async (req, res) => {
    const u = req.user!;
    const id = z.string().uuid().parse(req.params.id);
    const row = ctx.photos.row(u.id, id);
    if (row.kind !== 'face' && row.kind !== 'body') {
      throw new HttpError(409, 'belongs_to_item', 'This image belongs to a check-in, garment, try-on or hairstyle preview. Delete that item instead; its image goes with it.');
    }
    const derived = ctx.db.transaction(() => {
      const hair = ctx.db.prepare('SELECT result_photo_id FROM hair_previews WHERE user_id=? AND base_photo_id=?').all(u.id, id) as { result_photo_id: string | null }[];
      const tryons = ctx.db.prepare('SELECT id, result_photo_id, raw_photo_id FROM tryon_jobs WHERE user_id=? AND person_photo_id=?').all(u.id, id) as { id: string; result_photo_id: string | null; raw_photo_id: string | null }[];
      ctx.db.prepare('DELETE FROM hair_previews WHERE user_id=? AND base_photo_id=?').run(u.id, id);
      for (const t of tryons) {
        ctx.db.prepare('DELETE FROM tryon_jobs WHERE id=?').run(t.id);
        ctx.db.prepare("DELETE FROM collection_items WHERE kind='tryon' AND ref_id=? AND user_id=?").run(t.id, u.id);
      }
      return { hair, tryons };
    })();
    const images = [...derived.hair.map((h) => h.result_photo_id), ...derived.tryons.flatMap((t) => [t.result_photo_id, t.raw_photo_id])];
    for (const pid of images) if (pid && ctx.photos.tryRow(u.id, pid)) ctx.photos.remove(u.id, pid);
    ctx.photos.remove(u.id, id);
    const removed = { hairPreviews: derived.hair.length, tryOns: derived.tryons.length };
    audit(ctx.db, u.id, 'photo_delete', { id, kind: row.kind, ...removed }, req.ip);
    res.json({ ok: true, removed });
  }));

  return r;
}
