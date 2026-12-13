import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { sanitizeUserText, systemPrompt, userData } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import { AiError } from '../ai/types.js';
import { generateOutfits, scoreOutfit, type EngineContext, type EngineItem, type OutfitScore } from '../engine/outfit.js';
import { gapAnalysis } from '../engine/gap.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { screenText } from '../lib/wellbeing.js';
import { AESTHETICS, type Aesthetic } from '../../shared/common.js';
import { BodyAi, GapNarrativeAi, OutfitCritiqueAi, StyleProfileAi, StyleQuiz, type GarmentAttrs } from '../../shared/schemas-style.js';
import { hasConsent } from './consent.js';
import { itemView } from './wardrobe.js';

interface ItemRow { id: string; category: EngineItem['category']; name: string; attrs_json: string }

const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
const OCCASION_FORMALITY: Record<string, number> = { sport: 1, casual: 2, travel: 2, social: 3, dates: 3, work: 3, formal: 5 };

/** The stylist note a client sends back when it saves an outfit. Same limits as the AI schema, so the stored JSON is always whole and bounded. */
const SavedCritique = z.object({
  verdict: z.string().max(160),
  why: z.string().max(380),
  proportionTips: z.array(z.string().max(200)).max(3).optional(),
  fitFlags: z.array(z.string().max(200)).max(3).optional(),
  colourNotes: z.string().max(220).optional(),
});

export function styleRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const engineItems = (userId: string): EngineItem[] =>
    (ctx.db.prepare('SELECT id, category, name, attrs_json FROM wardrobe_items WHERE user_id=? AND archived=0 ORDER BY id').all(userId) as ItemRow[]).map((row) => {
      const a = j<GarmentAttrs>(row.attrs_json, {} as GarmentAttrs);
      return { id: row.id, category: row.category, name: row.name, colors: (a.colors ?? []).map((c) => ({ hex: c.hex, share: c.share ?? 1 })), pattern: a.pattern ?? 'solid', fit: a.fit ?? 'regular', formality: a.formality ?? 3, season: a.season ?? [...SEASONS], tags: a.styleTags ?? [] };
    });

  const quizOf = (userId: string): StyleQuiz | null => {
    const row = ctx.db.prepare('SELECT quiz_json FROM style_profiles WHERE user_id=?').get(userId) as { quiz_json: string } | undefined;
    return row ? j<StyleQuiz | null>(row.quiz_json, null) : null;
  };
  const profileOf = (userId: string): StyleProfileAi | null => {
    const row = ctx.db.prepare('SELECT result_json FROM style_profiles WHERE user_id=?').get(userId) as { result_json: string | null } | undefined;
    return row?.result_json ? j<StyleProfileAi | null>(row.result_json, null) : null;
  };
  const torsoOf = (userId: string): EngineContext['torsoToLeg'] => {
    const b = ctx.db.prepare('SELECT proportions_json FROM body_profiles WHERE user_id=?').get(userId) as { proportions_json: string | null } | undefined;
    const p = j<{ ratios?: { torsoToLeg?: string }; ai?: BodyAi | null } | null>(b?.proportions_json, null);
    if (p?.ai?.torsoToLeg && p.ai.torsoToLeg !== 'not_assessable') return p.ai.torsoToLeg;
    if (p?.ratios?.torsoToLeg === 'longer legs relative to torso') return 'short-torso';
    if (p?.ratios?.torsoToLeg === 'longer torso relative to legs') return 'long-torso';
    return null;
  };
  const contextFor = (userId: string, q: { season?: EngineContext['season']; aesthetic?: Aesthetic | null; occasion?: string | null }): EngineContext => {
    const quiz = quizOf(userId);
    const prof = profileOf(userId);
    const top = prof?.aesthetics.slice().sort((a, b) => b.fit - a.fit)[0]?.key ?? quiz?.liked[0] ?? null;
    return {
      season: q.season ?? null, aesthetic: q.aesthetic ?? top ?? null, targetFormality: q.occasion ? OCCASION_FORMALITY[q.occasion] ?? null : null,
      torsoToLeg: torsoOf(userId), likedColours: quiz?.colours ?? [], dislikedColours: quiz?.dislikedColours ?? [],
    };
  };

  // ---- Style profile ----
  r.get('/profile', (req, res) => res.json({ quiz: quizOf(req.user!.id), profile: profileOf(req.user!.id) }));

  r.put('/profile', asyncH(async (req, res) => {
    const u = req.user!;
    const quiz = parse(StyleQuiz, req.body);
    const distress = screenText(ctx, u, quiz.notes, req.ip);
    ctx.db.prepare('INSERT INTO style_profiles(user_id,quiz_json,result_json,updated_at) VALUES (?,?,NULL,?) ON CONFLICT(user_id) DO UPDATE SET quiz_json=excluded.quiz_json, result_json=NULL, updated_at=excluded.updated_at').run(u.id, JSON.stringify(quiz), now());
    let aiNote: string | null = null;
    let profile: StyleProfileAi | null = null;
    const gw = ctx.ai.scoped(u.id);
    if (!gw.isConfigured('text')) aiNote = 'AI not configured: your answers are saved and are used by the outfit engine. The written style profile needs a text model.';
    else if (!hasConsent(ctx, u.id, 'ai_transfer')) aiNote = 'AI transfer consent is off: your answers are saved but the written profile was not generated.';
    else {
      try {
        const analysis = ctx.db.prepare('SELECT result_json FROM analyses WHERE user_id=? ORDER BY version DESC LIMIT 1').get(u.id) as { result_json: string } | undefined;
        const out = await gw.text({
          system: systemPrompt('You are a personal stylist. You build a style profile from a quiz: which aesthetics fit the person, with palettes, silhouette rules and wearable outfit formulas. You only judge style and colour; you never comment on attractiveness and never infer ethnicity.', u.locale, 'Use hex palettes (3-6 colours) with common colour names. Rank 5-7 aesthetics by fit 0-100 and be honest that preferences are subjective.'),
          prompt: `Build the style profile.\nQUIZ: liked aesthetics ${quiz.liked.join(', ') || 'none chosen'}; favourite colours ${quiz.colours.map((c) => sanitizeUserText(c, 24)).join(', ') || 'none'}; avoided colours ${quiz.dislikedColours.map((c) => sanitizeUserText(c, 24)).join(', ') || 'none'}; occasions ${quiz.occasions.join(', ') || 'general'}; climate ${quiz.climate}; lifestyle ${quiz.lifestyle}; budget ${quiz.budget}; skin undertone ${quiz.undertone}; contrast level ${quiz.contrast}.${quiz.notes ? '\n' + userData('style_note', quiz.notes, 300) : ''}\n${analysis ? 'A face analysis exists; use it only for general colouring and frame cues, with caution.' : ''}`,
          schema: StyleProfileAi, schemaName: 'style_profile', locale: u.locale, samples: 1,
        });
        profile = redact(out.data).value;
        ctx.db.prepare('UPDATE style_profiles SET result_json=?, updated_at=? WHERE user_id=?').run(JSON.stringify(profile), now(), u.id);
      } catch (e) {
        if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
        aiNote = e instanceof AiError ? e.message : 'The style profile could not be written.';
      }
    }
    res.json({ quiz, profile, aiNote, distress: distress.distress, resources: distress.resources });
  }));

  // ---- Outfits ----
  const GenBody = z.object({
    season: z.enum(SEASONS).nullable().optional(),
    aesthetic: z.enum(AESTHETICS).nullable().optional(),
    occasion: z.enum(['work', 'dates', 'social', 'casual', 'formal', 'sport', 'travel']).nullable().optional(),
    limit: z.number().int().min(1).max(24).optional(),
    critique: z.boolean().optional(),
  });

  r.post('/outfits/generate', asyncH(async (req, res) => {
    const u = req.user!;
    const b = parse(GenBody, req.body ?? {});
    const items = engineItems(u.id);
    const cat = (c: string) => items.filter((i) => i.category === c).length;
    if (!(cat('tshirt') + cat('shirt')) || !(cat('pants') + cat('shorts'))) throw new HttpError(409, 'wardrobe_incomplete', 'Add at least one top and one pair of trousers or shorts to build outfits.');
    const ectx = contextFor(u.id, b);
    const limit = b.limit ?? 8;
    let outfits: (OutfitScore & { critique?: OutfitCritiqueAi['outfits'][number] })[] = generateOutfits(items, ectx, limit);
    let aiNote: string | null = null;
    let summary: string | null = null;
    if (b.critique !== false) {
      const gw = ctx.ai.scoped(u.id);
      if (!gw.isConfigured('text')) aiNote = 'AI not configured: scores come from the deterministic engine only.';
      else if (!hasConsent(ctx, u.id, 'ai_transfer')) aiNote = 'AI transfer consent is off: only deterministic scores are shown.';
      else {
        try {
          const byId = new Map(items.map((i) => [i.id, i]));
          const desc = outfits.map((o, i) => `#${i} score ${o.score}: ${o.itemIds.map((id) => { const it = byId.get(id)!; return `${userData('garment', it.name, 60)} (${it.category}, ${it.colors[0]?.hex}, ${it.pattern}, ${it.fit}, formality ${it.formality})`; }).join(' + ')}; engine notes: ${o.notes.slice(0, 3).join(' / ')}`).join('\n');
          const out = await gw.text({
            system: systemPrompt('You are a personal stylist reviewing outfits assembled from the client\'s own wardrobe. A deterministic engine has already scored colour, contrast, formality, season, pattern and silhouette; you add a short human critique with proportion tips. Be specific and kind; never comment on body weight or attractiveness.', u.locale),
            prompt: `Critique each outfit (index = the # number). rankAdjust (-2..2) nudges ranking only when you see a real issue the engine missed.\nContext: ${JSON.stringify({ season: ectx.season, aesthetic: ectx.aesthetic, occasion: b.occasion ?? null, torsoToLeg: ectx.torsoToLeg })}\n${desc}`,
            schema: OutfitCritiqueAi, schemaName: 'outfit_critique', locale: u.locale, samples: 1,
          });
          const red = redact(out.data).value;
          summary = red.summary;
          const cmap = new Map(red.outfits.map((c) => [c.index, c]));
          outfits = outfits.map((o, i) => ({ ...o, critique: cmap.get(i) }));
          outfits.sort((x, y) => (y.score + (y.critique?.rankAdjust ?? 0) * 2) - (x.score + (x.critique?.rankAdjust ?? 0) * 2) || x.itemIds.join().localeCompare(y.itemIds.join()));
        } catch (e) {
          if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
          aiNote = e instanceof AiError ? e.message : 'The AI critique failed; deterministic scores are shown.';
        }
      }
    }
    res.json({ outfits, context: ectx, summary, aiNote, wardrobeSize: items.length });
  }));

  r.post('/outfits/score', (req, res) => {
    const b = parse(z.object({ itemIds: z.array(z.string().uuid()).min(2).max(6), season: z.enum(SEASONS).nullable().optional(), occasion: z.enum(['work', 'dates', 'social', 'casual', 'formal', 'sport', 'travel']).nullable().optional() }), req.body);
    const all = engineItems(req.user!.id);
    const chosen = b.itemIds.map((id) => all.find((i) => i.id === id)).filter((x): x is EngineItem => Boolean(x));
    if (chosen.length !== b.itemIds.length) throw new HttpError(404, 'not_found', 'One of the items was not found.');
    res.json({ outfit: scoreOutfit(chosen, contextFor(req.user!.id, b)) });
  });

  const outfitRow = (o: { id: string; item_ids_json: string; score: number; detail_json: string; critique_json: string | null; aesthetic: string | null; name: string | null; created_at: string }) => ({ id: o.id, itemIds: j<string[]>(o.item_ids_json, []), score: o.score, detail: j(o.detail_json, {}), critique: j(o.critique_json, null), aesthetic: o.aesthetic, name: o.name, createdAt: o.created_at });

  r.get('/outfits', (req, res) => {
    const rows = ctx.db.prepare('SELECT * FROM outfits WHERE user_id=? ORDER BY created_at DESC').all(req.user!.id) as Parameters<typeof outfitRow>[0][];
    res.json({ outfits: rows.map(outfitRow) });
  });

  r.post('/outfits', (req, res) => {
    const u = req.user!;
    const b = parse(z.object({ itemIds: z.array(z.string().uuid()).min(2).max(6), name: z.string().trim().max(60).optional(), aesthetic: z.enum(AESTHETICS).nullable().optional(), season: z.enum(SEASONS).nullable().optional(), occasion: z.string().max(20).nullable().optional(), critique: SavedCritique.nullable().optional() }), req.body);
    const all = engineItems(u.id);
    const chosen = b.itemIds.map((id) => all.find((i) => i.id === id)).filter((x): x is EngineItem => Boolean(x));
    if (chosen.length !== b.itemIds.length) throw new HttpError(404, 'not_found', 'One of the items was not found.');
    const sc = scoreOutfit(chosen, contextFor(u.id, { season: b.season, aesthetic: b.aesthetic ?? undefined, occasion: b.occasion ?? null }));
    const id = randomUUID();
    ctx.db.prepare('INSERT INTO outfits(id,user_id,item_ids_json,score,detail_json,critique_json,aesthetic,name,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, u.id, JSON.stringify(b.itemIds), sc.score, JSON.stringify({ components: sc.components, notes: sc.notes, flags: sc.flags }), b.critique ? JSON.stringify(b.critique) : null, b.aesthetic ?? null, b.name ?? null, now());
    res.status(201).json({ outfit: outfitRow(ctx.db.prepare('SELECT * FROM outfits WHERE id=?').get(id) as Parameters<typeof outfitRow>[0]) });
  });

  r.delete('/outfits/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const del = ctx.db.prepare('DELETE FROM outfits WHERE id=? AND user_id=?').run(id, req.user!.id);
    if (!del.changes) throw new HttpError(404, 'not_found', 'Outfit not found.');
    ctx.db.prepare("DELETE FROM collection_items WHERE kind='outfit' AND ref_id=? AND user_id=?").run(id, req.user!.id);
    res.json({ ok: true });
  });

  // ---- Gap analysis ----
  r.get('/gaps', asyncH(async (req, res) => {
    const u = req.user!;
    const q = parse(z.object({ climate: z.enum(['cold', 'temperate', 'warm']).optional(), aesthetic: z.enum(AESTHETICS).optional(), narrative: z.enum(['0', '1']).optional() }), req.query);
    const items = engineItems(u.id);
    const quiz = quizOf(u.id);
    const climate = q.climate ?? quiz?.climate ?? 'temperate';
    const ectx = contextFor(u.id, { aesthetic: q.aesthetic ?? null });
    const g = gapAnalysis(items, ectx, climate, 6);
    let narrative: GapNarrativeAi | null = null;
    let aiNote: string | null = null;
    if (q.narrative === '1' && g.gaps.length) {
      const gw = ctx.ai.scoped(u.id);
      if (!gw.isConfigured('text')) aiNote = 'AI not configured: showing the engine analysis without written rationale.';
      else if (!hasConsent(ctx, u.id, 'ai_transfer')) aiNote = 'AI transfer consent is off.';
      else {
        try {
          const out = await gw.text({
            system: systemPrompt('You are a personal stylist writing a short capsule-wardrobe shopping brief. The engine already decided which pieces are missing; you explain why each matters and suggest a fabric and a price tier. No brand names.', u.locale),
            prompt: `Aesthetic: ${ectx.aesthetic ?? 'general'}; climate: ${climate}; budget: ${quiz?.budget ?? 'mid'}.\nMissing pieces (slot | category | colour | unlocks N new outfits):\n${g.gaps.map((x) => `${x.slot} | ${x.category} | ${x.colour.name} | ${x.unlocks}`).join('\n')}`,
            schema: GapNarrativeAi, schemaName: 'gap_narrative', locale: u.locale, samples: 1,
          });
          narrative = redact(out.data).value;
        } catch (e) {
          if (e instanceof AiError && (e.code === 'rate_limited' || e.code === 'budget_exceeded')) throw e;
          aiNote = e instanceof AiError ? e.message : 'The written rationale failed.';
        }
      }
    }
    res.json({ ...g, climate, aesthetic: ectx.aesthetic ?? null, narrative, aiNote, wardrobeSize: items.length });
  }));

  // ---- Collections / lookbook ----
  const COLL_KINDS = ['outfit', 'tryon', 'item'] as const;
  const owns = (userId: string, kind: (typeof COLL_KINDS)[number], ref: string): boolean => {
    const t = kind === 'outfit' ? 'outfits' : kind === 'tryon' ? 'tryon_jobs' : 'wardrobe_items';
    return Boolean(ctx.db.prepare(`SELECT 1 FROM ${t} WHERE id=? AND user_id=?`).get(ref, userId));
  };
  const collectionView = (userId: string, id: string) => {
    const c = ctx.db.prepare('SELECT id,name,note,sort,created_at FROM collections WHERE id=? AND user_id=?').get(id, userId) as { id: string; name: string; note: string | null; sort: number; created_at: string } | undefined;
    if (!c) return null;
    const items = ctx.db.prepare('SELECT id,kind,ref_id,note,sort FROM collection_items WHERE collection_id=? AND user_id=? ORDER BY sort, created_at').all(id, userId) as { id: string; kind: string; ref_id: string; note: string | null; sort: number }[];
    return { id: c.id, name: c.name, note: c.note, createdAt: c.created_at, items: items.map((i) => ({ id: i.id, kind: i.kind, refId: i.ref_id, note: i.note })) };
  };

  r.get('/collections', (req, res) => {
    const ids = ctx.db.prepare('SELECT id FROM collections WHERE user_id=? ORDER BY sort, created_at').all(req.user!.id) as { id: string }[];
    res.json({ collections: ids.map((x) => collectionView(req.user!.id, x.id)) });
  });
  r.post('/collections', (req, res) => {
    const b = parse(z.object({ name: z.string().trim().min(1).max(60), note: z.string().trim().max(300).optional() }), req.body);
    const n = (ctx.db.prepare('SELECT COUNT(*) c FROM collections WHERE user_id=?').get(req.user!.id) as { c: number }).c;
    if (n >= 40) throw new HttpError(409, 'limit', 'You have reached the limit of 40 collections.');
    const id = randomUUID();
    ctx.db.prepare('INSERT INTO collections(id,user_id,name,note,sort,created_at) VALUES (?,?,?,?,?,?)').run(id, req.user!.id, b.name, b.note ?? null, n, now());
    res.status(201).json({ collection: collectionView(req.user!.id, id) });
  });
  r.patch('/collections/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const b = parse(z.object({ name: z.string().trim().min(1).max(60).optional(), note: z.string().trim().max(300).nullable().optional() }), req.body);
    const cur = collectionView(req.user!.id, id);
    if (!cur) throw new HttpError(404, 'not_found', 'Collection not found.');
    ctx.db.prepare('UPDATE collections SET name=?, note=? WHERE id=? AND user_id=?').run(b.name ?? cur.name, b.note === undefined ? cur.note : b.note, id, req.user!.id);
    res.json({ collection: collectionView(req.user!.id, id) });
  });
  r.delete('/collections/:id', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const d = ctx.db.prepare('DELETE FROM collections WHERE id=? AND user_id=?').run(id, req.user!.id);
    if (!d.changes) throw new HttpError(404, 'not_found', 'Collection not found.');
    res.json({ ok: true });
  });
  r.post('/collections/:id/items', (req, res) => {
    const u = req.user!;
    const id = z.string().uuid().parse(req.params.id);
    const b = parse(z.object({ kind: z.enum(COLL_KINDS), refId: z.string().uuid(), note: z.string().trim().max(200).optional() }), req.body);
    if (!collectionView(u.id, id)) throw new HttpError(404, 'not_found', 'Collection not found.');
    if (!owns(u.id, b.kind, b.refId)) throw new HttpError(404, 'not_found', 'That item does not exist.');
    ctx.db.prepare('INSERT OR IGNORE INTO collection_items(id,collection_id,user_id,kind,ref_id,note,sort,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), id, u.id, b.kind, b.refId, b.note ?? null, 0, now());
    res.status(201).json({ collection: collectionView(u.id, id) });
  });
  r.delete('/collections/:id/items/:itemId', (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const itemId = z.string().uuid().parse(req.params.itemId);
    ctx.db.prepare('DELETE FROM collection_items WHERE id=? AND collection_id=? AND user_id=?').run(itemId, id, req.user!.id);
    res.json({ collection: collectionView(req.user!.id, id) });
  });

  /** Lookbook = saved looks + try-on gallery highlights, resolved with their garments in a single call for the client. */
  r.get('/lookbook', (req, res) => {
    const u = req.user!;
    const outfits = (ctx.db.prepare('SELECT * FROM outfits WHERE user_id=? ORDER BY created_at DESC').all(u.id) as Parameters<typeof outfitRow>[0][]).map(outfitRow);
    const items = (ctx.db.prepare('SELECT * FROM wardrobe_items WHERE user_id=? AND archived=0').all(u.id) as Parameters<typeof itemView>[0][]).map(itemView);
    const tryons = ctx.db.prepare("SELECT id, status, result_photo_id, item_ids_json, favourite, created_at FROM tryon_jobs WHERE user_id=? AND status IN ('verified','warning') ORDER BY favourite DESC, created_at DESC LIMIT 60").all(u.id) as { id: string; status: string; result_photo_id: string | null; item_ids_json: string; favourite: number; created_at: string }[];
    const colls = (ctx.db.prepare('SELECT id FROM collections WHERE user_id=? ORDER BY sort, created_at').all(u.id) as { id: string }[]).map((c) => collectionView(u.id, c.id));
    res.json({ outfits, items, tryons: tryons.map((t) => ({ id: t.id, status: t.status, resultPhotoId: t.result_photo_id, itemIds: j<string[]>(t.item_ids_json, []), favourite: t.favourite === 1, createdAt: t.created_at })), collections: colls });
  });

  return r;
}
