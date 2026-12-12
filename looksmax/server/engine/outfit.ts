import type { Aesthetic, GarmentCategory } from '../../shared/common.js';
import { hexToHsl, hueDistance, isNeutral, type Hsl } from './color.js';

/** Deterministic outfit engine (spec 3.6): same wardrobe + context always yields the same ranked outfits. */
export interface EngineItem {
  id: string;
  category: GarmentCategory;
  name: string;
  colors: { hex: string; share: number }[];
  pattern: string;
  fit: string;
  formality: number;
  season: string[];
  tags: string[];
}

export interface EngineContext {
  season?: 'spring' | 'summer' | 'autumn' | 'winter' | null;
  aesthetic?: Aesthetic | null;
  targetFormality?: number | null;
  torsoToLeg?: 'short-torso' | 'balanced' | 'long-torso' | 'not_assessable' | null;
  likedColours?: string[];
  dislikedColours?: string[];
}

export const WEIGHTS = { colour: 0.27, contrast: 0.12, formality: 0.2, season: 0.1, pattern: 0.1, silhouette: 0.13, style: 0.08 } as const;
export type ComponentKey = keyof typeof WEIGHTS | 'preference';

export interface OutfitScore {
  itemIds: string[];
  score: number;
  components: Partial<Record<ComponentKey, number>>;
  notes: string[];
  flags: string[];
}

const TOPS = new Set(['tshirt', 'shirt']);
const BOTTOMS = new Set(['pants', 'shorts']);
const AESTHETIC_TAGS: Record<Aesthetic, { tags: string[]; formality: [number, number] }> = {
  minimalist: { tags: ['minimalist', 'clean', 'monochrome', 'neutral'], formality: [2, 4] },
  'old-money': { tags: ['old-money', 'classic', 'preppy', 'tailored'], formality: [3, 5] },
  'smart-casual': { tags: ['smart-casual', 'smart', 'classic', 'minimalist'], formality: [2, 4] },
  streetwear: { tags: ['streetwear', 'oversized', 'graphic', 'urban'], formality: [1, 3] },
  'business-casual': { tags: ['business-casual', 'smart-casual', 'tailored', 'classic'], formality: [3, 4] },
  sporty: { tags: ['sporty', 'athletic', 'technical', 'casual'], formality: [1, 2] },
  'classic-masculine': { tags: ['classic-masculine', 'classic', 'heritage', 'workwear', 'tailored'], formality: [2, 4] },
};
const VOLUME: Record<string, number> = { slim: -1, tailored: 0, regular: 0, cropped: 0, relaxed: 1, oversized: 2, unknown: 0 };
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const r2 = (n: number) => Math.round(n * 100) / 100;

const main = (i: EngineItem): Hsl => hexToHsl(i.colors[0]?.hex ?? '#808080');

function colourHarmony(items: EngineItem[], notes: string[]): number {
  const core = items.filter((i) => i.category !== 'accessory');
  const hsl = core.map(main);
  const chromatic = hsl.filter((c) => !isNeutral(c));
  const loud = chromatic.filter((c) => c.s > 0.35);
  if (chromatic.length === 0) {
    const spread = Math.max(...hsl.map((c) => c.l)) - Math.min(...hsl.map((c) => c.l));
    notes.push(spread > 0.25 ? 'Neutral palette with clear light/dark layering.' : 'Tonal neutral palette: safe, a little flat without a contrast piece.');
    return spread > 0.25 ? 0.92 : 0.8;
  }
  const hues: number[] = [];
  for (const c of chromatic) if (!hues.some((h) => hueDistance(h, c.h) < 18)) hues.push(c.h);
  if (hues.length === 1) {
    notes.push(`Neutral base with one colour family (${Math.round(hues[0]!)}° hue): easy to wear.`);
    return loud.length > 1 ? 0.84 : 0.95;
  }
  let sum = 0, n = 0;
  for (let a = 0; a < hues.length; a++) for (let b = a + 1; b < hues.length; b++) {
    const d = hueDistance(hues[a]!, hues[b]!);
    const s = d <= 35 ? 0.9 : d <= 65 ? 0.52 : d < 100 ? 0.42 : d < 150 ? 0.64 : 0.82;
    sum += s; n++;
  }
  let score = sum / n - (hues.length > 2 ? 0.15 : 0);
  const clashed = score < 0.55;
  notes.push(clashed ? 'Two or more colour families sit in an awkward hue relationship.' : hues.length > 2 ? 'Several colour families: keep one dominant.' : 'The two colour families are analogous or complementary.');
  const shoes = items.find((i) => i.category === 'shoes');
  if (shoes && !isNeutral(main(shoes)) && hues.length >= 2) score -= 0.08;
  return clamp01(score);
}

function contrast(items: EngineItem[], notes: string[]): number {
  const top = items.find((i) => TOPS.has(i.category)), bottom = items.find((i) => BOTTOMS.has(i.category));
  if (!top || !bottom) return 0.7;
  const a = main(top).l, b = main(bottom).l;
  const d = Math.abs(a - b);
  if (d < 0.08) {
    const dark = Math.max(a, b) < 0.28;
    notes.push(dark ? 'Dark-on-dark tonal look: sleek, add texture for interest.' : 'Top and bottom sit at the same lightness: low contrast, can look muddy.');
    return dark ? 0.8 : 0.5;
  }
  if (d > 0.75) { notes.push('Very high top/bottom contrast cuts the body in half visually.'); return 0.65; }
  notes.push('Top and bottom contrast in lightness gives a clear structure.');
  return d >= 0.18 && d <= 0.6 ? 0.95 : 0.78;
}

function formality(items: EngineItem[], ctx: EngineContext, notes: string[]): number {
  const f = items.filter((i) => i.category !== 'accessory').map((i) => i.formality);
  const spread = Math.max(...f) - Math.min(...f);
  let s = [1, 0.88, 0.6, 0.3, 0.05][Math.min(4, spread)]!;
  if (ctx.targetFormality) s -= Math.min(0.3, Math.abs(f.reduce((a, b) => a + b, 0) / f.length - ctx.targetFormality) * 0.1);
  notes.push(spread <= 1 ? 'Formality levels agree.' : `Formality spread of ${spread} steps: some pieces fight each other.`);
  return clamp01(s);
}

function season(items: EngineItem[], ctx: EngineContext, flags: string[]): number {
  if (!ctx.season) return 1;
  const fit = items.filter((i) => i.category !== 'accessory').map((i) => (i.season.length === 0 || i.season.includes(ctx.season!) ? 1 : 0));
  const s = fit.reduce<number>((a, b) => a + b, 0) / fit.length;
  if (s < 1) flags.push(`Some pieces are not meant for ${ctx.season}.`);
  const shorts = items.find((i) => i.category === 'shorts'), jacket = items.find((i) => i.category === 'jacket');
  return shorts && jacket && ctx.season !== 'spring' && ctx.season !== 'autumn' ? s * 0.6 : s;
}

function pattern(items: EngineItem[], notes: string[]): number {
  const patterned = items.filter((i) => ['top', 'bottom', 'jacket'].includes(i.category === 'tshirt' || i.category === 'shirt' ? 'top' : i.category === 'pants' || i.category === 'shorts' ? 'bottom' : i.category) && i.pattern !== 'solid' && i.pattern !== 'textured');
  if (patterned.length === 0) return 1;
  if (patterned.length === 1) { notes.push('One patterned piece: it becomes the focal point.'); return 0.95; }
  const same = patterned.every((p) => p.pattern === patterned[0]!.pattern);
  notes.push(same ? 'Same pattern on several pieces: only works at clearly different scales.' : 'Mixed patterns: hard to pull off.');
  return patterned.length >= 3 ? 0.2 : same ? 0.5 : 0.4;
}

function silhouette(items: EngineItem[], ctx: EngineContext, notes: string[], flags: string[]): number {
  const top = items.find((i) => TOPS.has(i.category)), bottom = items.find((i) => BOTTOMS.has(i.category));
  if (!top || !bottom) return 0.75;
  const vt = VOLUME[top.fit] ?? 0, vb = VOLUME[bottom.fit] ?? 0;
  let s: number;
  if (vt >= 2 && vb >= 2) s = ctx.aesthetic === 'streetwear' ? 0.85 : 0.45;
  else if (vt >= 1 && vb >= 1) s = 0.7;
  else if (vt <= -1 && vb <= -1) s = 0.62;
  else if (Math.abs(vt - vb) === 1 || Math.abs(vt - vb) === 2) s = 0.97;
  else s = 0.9;
  notes.push(s >= 0.9 ? 'Volume is balanced: one piece fitted, one relaxed or both clean.' : s >= 0.7 ? 'Silhouette reads comfortable but shapeless.' : 'Both pieces share the same volume: the outfit loses shape.');
  if (ctx.torsoToLeg === 'short-torso' && (top.fit === 'oversized' || top.fit === 'cropped')) flags.push('Short torso: tuck in or pick a fitted top so legs do not look swallowed.');
  if (ctx.torsoToLeg === 'long-torso' && top.fit === 'cropped') flags.push('Long torso: a cropped top can exaggerate proportions; try a half-tuck.');
  if (bottom.category === 'shorts' && (VOLUME[bottom.fit] ?? 0) >= 2) flags.push('Very wide shorts: check the length ends at or above the knee.');
  return s;
}

function style(items: EngineItem[], ctx: EngineContext): number | null {
  if (!ctx.aesthetic) return null;
  const a = AESTHETIC_TAGS[ctx.aesthetic];
  const core = items.filter((i) => i.category !== 'accessory');
  const tagHit = core.filter((i) => i.tags.some((t) => a.tags.includes(t.toLowerCase()))).length / core.length;
  const avg = core.reduce((s, i) => s + i.formality, 0) / core.length;
  const inRange = avg >= a.formality[0] - 0.5 && avg <= a.formality[1] + 0.5 ? 1 : 0.4;
  return clamp01(tagHit * 0.6 + inRange * 0.4);
}

function preference(items: EngineItem[], ctx: EngineContext): number | null {
  if (!ctx.likedColours?.length && !ctx.dislikedColours?.length) return null;
  let s = 0.6;
  const near = (hex: string, list: string[]) => list.some((l) => { const a = hexToHsl(hex), b = hexToHsl(l); return a.s < 0.14 && b.s < 0.14 ? Math.abs(a.l - b.l) < 0.25 : hueDistance(a.h, b.h) < 25; });
  for (const i of items) {
    const hex = i.colors[0]?.hex ?? '#808080';
    if (ctx.likedColours && near(hex, ctx.likedColours)) s += 0.12;
    if (ctx.dislikedColours && near(hex, ctx.dislikedColours)) s -= 0.2;
  }
  return clamp01(s);
}

export function scoreOutfit(items: EngineItem[], ctx: EngineContext = {}): OutfitScore {
  const notes: string[] = [], flags: string[] = [];
  const components: OutfitScore['components'] = {
    colour: colourHarmony(items, notes), contrast: contrast(items, notes), formality: formality(items, ctx, notes), season: season(items, ctx, flags), pattern: pattern(items, notes), silhouette: silhouette(items, ctx, notes, flags),
  };
  const st = style(items, ctx);
  if (st != null) components.style = st;
  const pref = preference(items, ctx);
  if (pref != null) components.preference = pref;
  let total = 0, w = 0;
  for (const [k, v] of Object.entries(components) as [ComponentKey, number][]) {
    const wt = k === 'preference' ? 0.08 : WEIGHTS[k as keyof typeof WEIGHTS];
    total += v * wt; w += wt;
  }
  for (const k of Object.keys(components) as ComponentKey[]) components[k] = r2(components[k]!);
  return { itemIds: items.map((i) => i.id), score: Math.round((total / w) * 100), components, notes, flags };
}

/** Generates complete outfits (top, bottom, optional outer, shoes, optional accessory) and ranks them. */
export function generateOutfits(items: EngineItem[], ctx: EngineContext = {}, limit = 12): OutfitScore[] {
  const by = (pred: (i: EngineItem) => boolean) => items.filter(pred).sort((a, b) => a.id.localeCompare(b.id));
  const tops = by((i) => TOPS.has(i.category)), bottoms = by((i) => BOTTOMS.has(i.category));
  const outers: (EngineItem | null)[] = [null, ...by((i) => i.category === 'jacket')];
  const shoes = by((i) => i.category === 'shoes');
  const accs: (EngineItem | null)[] = [null, ...by((i) => i.category === 'accessory')];
  const shoeOpts: (EngineItem | null)[] = shoes.length ? shoes : [null];
  const out: OutfitScore[] = [];
  for (const t of tops) for (const b of bottoms) for (const o of outers) for (const s of shoeOpts) {
    const base = [t, b, ...(o ? [o] : []), ...(s ? [s] : [])];
    // accessory only added when it improves the score, keeps the candidate count manageable
    const scored = scoreOutfit(base, ctx);
    let best = scored;
    for (const a of accs) if (a) { const withA = scoreOutfit([...base, a], ctx); if (withA.score > best.score) best = withA; }
    out.push(best);
  }
  return out.sort((x, y) => y.score - x.score || x.itemIds.join().localeCompare(y.itemIds.join())).slice(0, limit);
}

export function countGood(items: EngineItem[], ctx: EngineContext, threshold = 70): number {
  return generateOutfits(items, ctx, 100000).filter((o) => o.score >= threshold).length;
}

/** Completeness: which slots an outfit actually covers. */
export function slotsOf(items: EngineItem[]): Record<'top' | 'bottom' | 'outer' | 'shoes' | 'accessory', string | null> {
  const f = (pred: (i: EngineItem) => boolean) => items.find(pred)?.id ?? null;
  return { top: f((i) => TOPS.has(i.category)), bottom: f((i) => BOTTOMS.has(i.category)), outer: f((i) => i.category === 'jacket'), shoes: f((i) => i.category === 'shoes'), accessory: f((i) => i.category === 'accessory') };
}
