import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAdult, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { clientGeometryFacts, systemPrompt } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import { runHairPreview } from '../engine/tryonPipeline.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import type { NormBox } from '../../shared/common.js';
import type { GeometryMetrics, PhotoPrecheck } from '../../shared/schemas-photo.js';
import { GroomingAi, HAIR_ARCHETYPES } from '../../shared/schemas-style.js';
import { requireConsent } from './consent.js';

export const HAIR_DESC: Record<(typeof HAIR_ARCHETYPES)[number], { name: string; desc: string }> = {
  'crew-cut': { name: 'Crew cut', desc: 'short uniform sides, slightly longer on top, tidy and brushed forward' },
  'textured-crop': { name: 'Textured crop', desc: 'short sides with a choppy, textured fringe and matte finish' },
  'taper-fade': { name: 'Taper fade', desc: 'gradual taper on sides and nape with medium-length styled top' },
  'side-part': { name: 'Side part', desc: 'classic neat side parting with tapered sides and combed top' },
  quiff: { name: 'Quiff', desc: 'volume lifted at the front, swept up and back, short tapered sides' },
  'slick-back': { name: 'Slick back', desc: 'hair combed straight back with a polished finish' },
  buzz: { name: 'Buzz cut', desc: 'very short even clipper cut all over' },
  'long-layers': { name: 'Long layers', desc: 'collar-length layered hair with natural movement' },
  'curly-top': { name: 'Curly top', desc: 'defined natural curls on top with short faded sides' },
  undercut: { name: 'Undercut', desc: 'sharply short sides contrasting with a longer styled top' },
  'french-crop': { name: 'French crop', desc: 'short blunt fringe with faded sides' },
  'ivy-league': { name: 'Ivy league', desc: 'slightly longer crew cut with a soft side part' },
};

export function groomingRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const latestPlan = (userId: string) => {
    const row = ctx.db.prepare('SELECT id, result_json, created_at FROM grooming_plans WHERE user_id=? ORDER BY created_at DESC LIMIT 1').get(userId) as { id: string; result_json: string; created_at: string } | undefined;
    return row ? { id: row.id, createdAt: row.created_at, plan: j<GroomingAi | null>(row.result_json, null) } : null;
  };
  const previewsOf = (userId: string) =>
    (ctx.db.prepare('SELECT id, plan_id, style_key, base_photo_id, result_photo_id, status, verdict_json, created_at FROM hair_previews WHERE user_id=? ORDER BY created_at DESC LIMIT 40').all(userId) as { id: string; plan_id: string; style_key: string; base_photo_id: string; result_photo_id: string | null; status: string; verdict_json: string | null; created_at: string }[])
      .map((p) => ({ id: p.id, styleKey: p.style_key, basePhotoId: p.base_photo_id, resultPhotoId: p.result_photo_id, status: p.status, detail: j(p.verdict_json, null), createdAt: p.created_at }));

  r.get('/latest', (req, res) => res.json({ grooming: latestPlan(req.user!.id), previews: previewsOf(req.user!.id), styles: Object.fromEntries(Object.entries(HAIR_DESC).map(([k, v]) => [k, v.name])) }));

  r.post('/', requireAdult, requireConsent(ctx, 'biometric', 'ai_transfer'), asyncH(async (req, res) => {
    const u = req.user!;
    const b = parse(z.object({ photoId: z.string().uuid() }), req.body);
    if (!ctx.ai.provider.isConfigured('vision')) throw new HttpError(503, 'not_configured', 'AI is not configured: the grooming plan needs a vision model. See the Status page.');
    const photo = ctx.photos.row(u.id, b.photoId);
    if (photo.kind !== 'face') throw new HttpError(400, 'bad_photo', 'Choose a face photo.');
    const geo = j<GeometryMetrics | null>(photo.geometry_json, null);
    const jobId = ctx.jobs.start(u.id, 'grooming', {}, async (job) => {
      job.progress(0.1, 'Looking at hair, skin and face shape');
      const img = await ctx.photos.forAi(u.id, photo.id, 'FRONT view');
      const quiz = ctx.db.prepare('SELECT quiz_json FROM style_profiles WHERE user_id=?').get(u.id) as { quiz_json: string } | undefined;
      const out = await ctx.ai.scoped(u.id).vision({
        system: systemPrompt('You are a grooming and skincare advisor. You describe visible hair, skin and face-shape traits, then recommend hairstyles, facial-hair styles, eyebrow grooming and a gentle skincare routine. You never recommend prescription drugs, injections, DIY procedures or anything unsafe; you name ingredient classes, not brands. You never infer ethnicity.', u.locale, 'Hairstyle keys must come from the allowed list. Cite visible evidence. Be honest when something is not assessable from the photo.'),
        prompt: `Create a grooming plan: face shape, hair type/texture/density/hairline, 3-6 hairstyle recommendations (with what to ask the barber), up to 3 styles to avoid, facial-hair options, eyebrow guidance, an AM/PM/weekly skincare routine with budget tiers, and cautions.\n${geo ? `CLIENT-REPORTED MEASUREMENTS (from the user's browser, unverified; trust the image where they disagree):\n${clientGeometryFacts(geo)}` : 'No landmark measurements available.'}${quiz ? '\nThe user also answered a style quiz (preferences only).' : ''}`,
        images: [img], schema: GroomingAi, schemaName: 'grooming', locale: u.locale, samples: 1, temperature: 0.2,
      });
      job.progress(0.9, 'Applying safety rules');
      const plan = redact(out.data).value;
      const id = randomUUID();
      ctx.db.prepare('INSERT INTO grooming_plans(id,user_id,locale,result_json,created_at) VALUES (?,?,?,?,?)').run(id, u.id, u.locale, JSON.stringify(plan), now());
      audit(ctx.db, u.id, 'grooming_generated', { id }, req.ip);
      return { planId: id };
    });
    res.status(202).json({ jobId });
  }));

  r.post('/previews', requireAdult, requireConsent(ctx, 'biometric', 'ai_transfer'), asyncH(async (req, res) => {
    const u = req.user!;
    const b = parse(z.object({ photoId: z.string().uuid(), styleKey: z.enum(HAIR_ARCHETYPES) }), req.body);
    const gw = ctx.ai.scoped(u.id);
    if (!gw.isConfigured('imageEdit') || !gw.isConfigured('vision')) throw new HttpError(503, 'not_configured', 'Hairstyle previews need a provider that supports image editing. See the Status page; no fake preview is produced.');
    const plan = latestPlan(u.id);
    if (!plan) throw new HttpError(409, 'needs_plan', 'Generate your grooming plan first.');
    const photo = ctx.photos.row(u.id, b.photoId);
    if (photo.kind !== 'face') throw new HttpError(400, 'bad_photo', 'Choose a face photo.');
    const meta = j<{ precheck?: PhotoPrecheck | null }>(photo.meta_json, {});
    const face: NormBox = meta.precheck?.faceBox ?? { x: 0.25, y: 0.18, w: 0.5, h: 0.55 };
    const style = HAIR_DESC[b.styleKey];
    const jobId = ctx.jobs.start(u.id, 'hair_preview', { style: b.styleKey }, async (job) => {
      job.progress(0.1, 'Styling preview');
      const base = (await ctx.photos.read(u.id, photo.id, 'full')).data;
      const out = await runHairPreview({ ai: gw, base, face, styleName: style.name, description: style.desc, locale: u.locale });
      job.progress(0.9, 'Saving');
      const resultId = out.image ? (await ctx.photos.ingest(u.id, out.image, { kind: 'preview', meta: { style: b.styleKey } })).id : null;
      const id = randomUUID();
      ctx.db.prepare('INSERT INTO hair_previews(id,user_id,plan_id,style_key,base_photo_id,result_photo_id,status,verdict_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id, u.id, plan.id, b.styleKey, photo.id, resultId, out.status, JSON.stringify({ similarity: out.similarity, verdict: out.verdict, attempts: out.attempts, warning: out.warning }), now());
      return { previewId: id, status: out.status };
    });
    res.status(202).json({ jobId });
  }));

  r.delete('/previews/:id', (req, res) => {
    const u = req.user!;
    const id = z.string().uuid().parse(req.params.id);
    const row = ctx.db.prepare('SELECT result_photo_id FROM hair_previews WHERE id=? AND user_id=?').get(id, u.id) as { result_photo_id: string | null } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Preview not found.');
    ctx.db.prepare('DELETE FROM hair_previews WHERE id=?').run(id);
    if (row.result_photo_id && ctx.photos.tryRow(u.id, row.result_photo_id)) ctx.photos.remove(u.id, row.result_photo_id);
    res.json({ ok: true });
  });

  return r;
}
