import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { nearestColorName, hexToRgb } from '../engine/color.js';
import { makeCutout } from '../engine/cutout.js';
import { systemPrompt, userData } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import { AiError } from '../ai/types.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { MAX_UPLOAD_BYTES, hardenImage } from '../photos/pipeline.js';
import { GarmentCategorySchema, type GarmentCategory } from '../../shared/common.js';
import { BodyAi, FITS, GarmentAttrsAi, PATTERNS, SEASONS, type GarmentAttrs, type WardrobeItemView } from '../../shared/schemas-style.js';
import { hasConsent, requireConsent } from './consent.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 6 } });

interface ItemRow { id: string; photo_id: string; cutout_photo_id: string | null; category: GarmentCategory; name: string; attrs_json: string; user_edited: number; created_at: string }
export const itemView = (r: ItemRow): WardrobeItemView => ({ id: r.id, name: r.name, category: r.category, attrs: j<GarmentAttrs>(r.attrs_json, {} as GarmentAttrs), photoId: r.photo_id, cutoutPhotoId: r.cutout_photo_id, userEdited: r.user_edited === 1, createdAt: r.created_at });

const Patch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  category: GarmentCategorySchema.optional(),
  subtype: z.string().max(40).optional(),
  colors: z.array(z.object({ hex: z.string().regex(/^#[0-9a-fA-F]{6}$/), name: z.string().max(30).optional(), share: z.number().min(0).max(1).optional() })).min(1).max(3).optional(),
  pattern: z.enum(PATTERNS).optional(),
  fit: z.enum(FITS).optional(),
  fabric: z.string().max(40).optional(),
  formality: z.number().int().min(1).max(5).optional(),
  season: z.array(z.enum(SEASONS)).min(1).max(4).optional(),
  styleTags: z.array(z.string().trim().max(24)).max(6).optional(),
});

const Body = z.object({
  heightCm: z.number().min(120).max(230).nullable().optional(),
  weightKg: z.number().min(30).max(250).nullable().optional(),
  shoulderCm: z.number().min(25).max(80).nullable().optional(),
  waistCm: z.number().min(40).max(160).nullable().optional(),
  hipCm: z.number().min(50).max(170).nullable().optional(),
  inseamCm: z.number().min(40).max(120).nullable().optional(),
  photoId: z.string().uuid().nullable().optional(),
});

export function ratios(b: { shoulderCm?: number | null; waistCm?: number | null; hipCm?: number | null; inseamCm?: number | null; heightCm?: number | null }) {
  const out: Record<string, number | string> = {};
  // shoulder width is a straight-line measure and waist/hip are circumferences: compare like with like (circumference / pi approximates width)
  if (b.shoulderCm && b.waistCm) out.shoulderToWaist = Math.round((b.shoulderCm / (b.waistCm / Math.PI)) * 100) / 100;
  if (b.waistCm && b.hipCm) out.waistToHip = Math.round((b.waistCm / b.hipCm) * 100) / 100;
  if (b.inseamCm && b.heightCm) out.legToHeight = Math.round((b.inseamCm / b.heightCm) * 100) / 100;
  if (typeof out.legToHeight === 'number') out.torsoToLeg = out.legToHeight > 0.47 ? 'longer legs relative to torso' : out.legToHeight < 0.44 ? 'longer torso relative to legs' : 'balanced';
  return out;
}

export function wardrobeRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  r.get('/items', (req, res) => {
    const rows = ctx.db.prepare('SELECT * FROM wardrobe_items WHERE user_id=? AND archived=0 ORDER BY created_at DESC').all(req.user!.id) as ItemRow[];
    res.json({ items: rows.map(itemView) });
  });

  r.post('/items', requireConsent(ctx, 'ai_transfer'), upload.single('file'), asyncH(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'no_file', 'Attach a garment photo in the "file" field.');
    const hint = z.object({ category: GarmentCategorySchema.optional() }).parse({ category: req.body?.category || undefined }).category;
    const u = req.user!;
    const wait = ctx.limiters.account.take(`up:${u.id}`);
    if (wait) throw new HttpError(429, 'rate_limited', 'You are uploading too quickly. Wait a moment.');
    const hard = await hardenImage(req.file.buffer, { maxEdge: 1600 });
    const orig = await ctx.photos.storeHardened(u.id, hard.main, hard.thumb, hard.width, hard.height, { kind: 'garment' });
    const cut = await makeCutout(hard.main);
    const cutRow = await ctx.photos.ingest(u.id, cut.image, { kind: 'cutout', alpha: cut.hasAlpha, maxEdge: 1200 });
    let ai: GarmentAttrsAi | null = null;
    let aiNote: string | null = null;
    const gw = ctx.ai.scoped(u.id);
    if (!gw.isConfigured('vision')) aiNote = 'AI not configured: attributes could not be read automatically. Check and complete them below.';
    else if (!hasConsent(ctx, u.id, 'ai_transfer')) aiNote = 'AI transfer consent is off.';
    else {
      try {
        const img = await ctx.photos.forAi(u.id, orig.id, 'garment photo', 1024);
        const out = await gw.vision({
          system: systemPrompt('You are a garment cataloguer for a digital wardrobe. You classify one clothing item from a photo and describe it precisely and factually.', u.locale, 'Categories: tshirt, shirt, pants, shorts, jacket, shoes, accessory. Colours are hex values you see on the garment itself, not the backdrop.'),
          prompt: `Catalogue the garment in the photo. Return its category, a short name, subtype, up to 3 dominant garment colours (hex + common name + share), pattern, fit, fabric guess, formality 1-5 (1 = gym/loungewear, 5 = black tie), suitable seasons, up to 6 style tags (e.g. minimalist, smart-casual, streetwear, old-money, sporty, classic) and your confidence.${hint ? `\nThe user suggests the category is: category hint: ${hint}.` : ''}`,
          images: [img], schema: GarmentAttrsAi, schemaName: 'garment_attrs', locale: u.locale, samples: 1, temperature: 0.1,
        });
        ai = redact(out.data).value;
      } catch (e) {
        if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
        aiNote = e instanceof AiError ? e.message : 'The AI could not read this garment.';
      }
    }
    const category = hint ?? ai?.category;
    if (!category) {
      ctx.photos.remove(u.id, orig.id);
      ctx.photos.remove(u.id, cutRow.id);
      throw new HttpError(422, 'category_required', 'The garment type could not be detected automatically. Choose a category and upload again.', { aiNote });
    }
    const colors = cut.colors.map((c, i) => ({ hex: c.hex, name: ai?.colors[i] && Math.hypot(...(['r', 'g', 'b'] as const).map((k) => hexToRgb(ai!.colors[i]!.hex)[k] - hexToRgb(c.hex)[k]) as [number, number, number]) < 70 ? ai.colors[i]!.name : c.name, share: c.share }));
    const attrs: GarmentAttrs = {
      subtype: ai?.subtype ?? category, colors, pattern: ai?.pattern ?? 'solid', fit: ai?.fit ?? 'regular', fabric: ai?.fabricGuess ?? '', formality: ai?.formality ?? 3, season: ai?.season ?? ['spring', 'summer', 'autumn', 'winter'], styleTags: ai?.styleTags ?? [], confidence: ai?.confidence ?? 'manual', cutout: cut.mode, source: ai ? 'ai' : 'manual', notes: ai?.notes ?? '',
    };
    const name = (ai?.name && ai.name.trim()) || `${nearestColorName(colors[0]?.hex ?? '#808080')} ${category}`.replace(/^./, (m) => m.toUpperCase());
    const id = randomUUID();
    ctx.db.prepare('INSERT INTO wardrobe_items(id,user_id,photo_id,cutout_photo_id,category,name,attrs_json,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, u.id, orig.id, cutRow.id, category, name, JSON.stringify(attrs), now());
    audit(ctx.db, u.id, 'wardrobe_add', { id }, req.ip);
    const row = ctx.db.prepare('SELECT * FROM wardrobe_items WHERE id=?').get(id) as ItemRow;
    res.status(201).json({ item: itemView(row), aiNote });
  }));

  r.patch('/items/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const p = parse(Patch, req.body);
    const row = ctx.db.prepare('SELECT * FROM wardrobe_items WHERE id=? AND user_id=?').get(id, req.user!.id) as ItemRow | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Item not found.');
    const a = j<GarmentAttrs>(row.attrs_json, {} as GarmentAttrs);
    const next: GarmentAttrs = {
      ...a,
      ...(p.subtype !== undefined ? { subtype: p.subtype } : {}), ...(p.pattern ? { pattern: p.pattern } : {}), ...(p.fit ? { fit: p.fit } : {}), ...(p.fabric !== undefined ? { fabric: p.fabric } : {}), ...(p.formality ? { formality: p.formality } : {}), ...(p.season ? { season: p.season } : {}), ...(p.styleTags ? { styleTags: p.styleTags } : {}),
      ...(p.colors ? { colors: p.colors.map((c) => ({ hex: c.hex.toLowerCase(), name: c.name ?? nearestColorName(c.hex), share: c.share ?? 1 })) } : {}), source: 'manual', confidence: 'manual',
    };
    ctx.db.prepare('UPDATE wardrobe_items SET name=?, category=?, attrs_json=?, user_edited=1 WHERE id=?').run(p.name ?? row.name, p.category ?? row.category, JSON.stringify(next), id);
    res.json({ item: itemView(ctx.db.prepare('SELECT * FROM wardrobe_items WHERE id=?').get(id) as ItemRow) });
  });

  r.delete('/items/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const row = ctx.db.prepare('SELECT photo_id, cutout_photo_id FROM wardrobe_items WHERE id=? AND user_id=?').get(id, req.user!.id) as { photo_id: string; cutout_photo_id: string | null } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Item not found.');
    ctx.db.prepare('DELETE FROM wardrobe_items WHERE id=?').run(id);
    for (const pid of [row.photo_id, row.cutout_photo_id]) if (pid && ctx.photos.tryRow(req.user!.id, pid)) ctx.photos.remove(req.user!.id, pid);
    res.json({ ok: true });
  });

  const bodyView = (userId: string) => {
    const b = ctx.db.prepare('SELECT * FROM body_profiles WHERE user_id=?').get(userId) as { photo_id: string | null; height_cm: number | null; weight_kg: number | null; measurements_json: string | null; proportions_json: string | null; updated_at: string } | undefined;
    if (!b) return null;
    return { photoId: b.photo_id, heightCm: b.height_cm, weightKg: b.weight_kg, measurements: j<Record<string, number | null>>(b.measurements_json, {}), proportions: j<{ ratios: Record<string, number | string>; ai: BodyAi | null; aiNote: string | null } | null>(b.proportions_json, null), updatedAt: b.updated_at };
  };
  r.get('/body', (req, res) => res.json({ body: bodyView(req.user!.id) }));

  r.put('/body', asyncH(async (req, res) => {
    const b = parse(Body, req.body);
    const u = req.user!;
    const m = { shoulderCm: b.shoulderCm ?? null, waistCm: b.waistCm ?? null, hipCm: b.hipCm ?? null, inseamCm: b.inseamCm ?? null };
    const rat = ratios({ ...m, heightCm: b.heightCm });
    let ai: BodyAi | null = null;
    let aiNote: string | null = null;
    if (b.photoId) {
      const photo = ctx.photos.row(u.id, b.photoId);
      if (photo.kind !== 'body') throw new HttpError(400, 'bad_photo', 'Choose a full-body photo.');
      const gw = ctx.ai.scoped(u.id);
      if (!gw.isConfigured('vision')) aiNote = 'AI not configured: only your measurements were used.';
      else if (!hasConsent(ctx, u.id, 'ai_transfer')) aiNote = 'AI transfer consent is off.';
      else {
        try {
          const img = await ctx.photos.forAi(u.id, photo.id, 'full-body photo');
          const out = await gw.vision({
            system: systemPrompt('You are a respectful fit-and-proportion advisor for a personal stylist. You describe proportion tendencies for dressing purposes with uncertainty, never judge bodies, and never use shaming or weight-loss language.', u.locale),
            prompt: `From this full-body photo${b.heightCm ? ` and a stated height of ${b.heightCm} cm` : ''}, estimate: frame size, the shoulder:waist:hip tendency, torso-to-leg balance, your confidence, an honest note on uncertainty (posture, clothing and lens distortion matter), up to 5 fit considerations and up to 5 dressing notes that help choose cuts and proportions.${rat.shoulderToWaist ? `\nMeasured by the user: ${JSON.stringify(rat)}.` : ''}`,
            images: [img], schema: BodyAi, schemaName: 'body_profile', locale: u.locale, samples: 1, temperature: 0.1,
          });
          ai = redact(out.data).value;
        } catch (e) {
          if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
          aiNote = e instanceof AiError ? e.message : 'The AI could not read the photo.';
        }
      }
    }
    ctx.db.prepare('INSERT INTO body_profiles(user_id,photo_id,height_cm,weight_kg,measurements_json,proportions_json,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET photo_id=excluded.photo_id,height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,measurements_json=excluded.measurements_json,proportions_json=excluded.proportions_json,updated_at=excluded.updated_at')
      .run(u.id, b.photoId ?? null, b.heightCm ?? null, b.weightKg ?? null, JSON.stringify(m), JSON.stringify({ ratios: rat, ai, aiNote }), now());
    res.json({ body: bodyView(u.id) });
  }));

  void userData;
  return r;
}
