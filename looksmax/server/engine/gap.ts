import type { Aesthetic } from '../../shared/common.js';
import { hexToHsl, hueDistance, nearestColorName } from './color.js';
import { countGood, type EngineContext, type EngineItem } from './outfit.js';

export interface SlotSpec {
  slot: string;
  category: EngineItem['category'];
  colour: { hex: string; name: string };
  fit: string;
  fabric: string;
  formality: number;
  season: string[];
  tags: string[];
  priceTier: 'budget' | 'mid' | 'premium';
  pattern?: string;
  climates?: ('cold' | 'temperate' | 'warm')[];
}

const S = (slot: string, category: SlotSpec['category'], hex: string, fit: string, fabric: string, formality: number, tags: string[], priceTier: SlotSpec['priceTier'] = 'mid', climates?: SlotSpec['climates'], season = ['spring', 'summer', 'autumn', 'winter']): SlotSpec => ({ slot, category, colour: { hex, name: nearestColorName(hex) }, fit, fabric, formality, season, tags, priceTier, climates });

const base = (t: string[]): SlotSpec[] => [
  S('Crisp white or ecru shirt', 'shirt', '#efe9dc', 'regular', 'cotton poplin or oxford', 3, t),
  S('Dark crew-neck tee', 'tshirt', '#1f2a3c', 'regular', 'heavy cotton jersey', 2, t, 'budget'),
  S('Neutral tee', 'tshirt', '#d9d4c8', 'regular', 'cotton', 2, t, 'budget'),
  S('Dark straight-leg jeans or trousers', 'pants', '#252b38', 'regular', 'raw or rinse denim', 3, t),
  S('Stone chinos', 'pants', '#b9ad95', 'tailored', 'cotton twill', 3, t),
  S('Neutral overshirt or lightweight jacket', 'jacket', '#6e6a58', 'regular', 'cotton or wool blend', 3, t, 'mid', undefined, ['spring', 'autumn']),
  S('Dark wool coat or insulated jacket', 'jacket', '#262a30', 'tailored', 'wool or technical insulation', 4, t, 'premium', ['cold', 'temperate'], ['autumn', 'winter']),
  S('Clean white leather sneakers', 'shoes', '#f1efe9', 'regular', 'smooth leather', 2, t),
  S('Brown or black leather shoes', 'shoes', '#4a3526', 'tailored', 'calf leather', 4, t, 'premium'),
  S('Leather belt or simple watch', 'accessory', '#4a3526', 'regular', 'leather', 3, t, 'budget'),
  S('Neutral shorts', 'shorts', '#cdbf9f', 'regular', 'cotton twill', 2, t, 'budget', ['warm', 'temperate'], ['summer', 'spring']),
];

const OVERRIDE: Partial<Record<Aesthetic, Partial<Record<string, Partial<SlotSpec>>>>> = {
  streetwear: { 'Dark crew-neck tee': { fit: 'oversized', tags: ['streetwear', 'oversized'] }, 'Dark straight-leg jeans or trousers': { fit: 'relaxed', tags: ['streetwear'] }, 'Clean white leather sneakers': { tags: ['streetwear'] }, 'Neutral overshirt or lightweight jacket': { fit: 'oversized', tags: ['streetwear'] } },
  sporty: { 'Dark crew-neck tee': { fabric: 'technical jersey', tags: ['sporty', 'athletic'], formality: 1 }, 'Dark straight-leg jeans or trousers': { slot: 'Tapered joggers', fit: 'slim', fabric: 'technical fleece', formality: 1, tags: ['sporty'] }, 'Clean white leather sneakers': { slot: 'Training sneakers', tags: ['sporty'], formality: 1 } },
  'old-money': { 'Dark crew-neck tee': { slot: 'Fine-gauge polo or knit tee', formality: 3, tags: ['old-money', 'classic'] }, 'Stone chinos': { slot: 'Pleated cream trousers', fit: 'tailored', formality: 4, tags: ['old-money', 'tailored'] }, 'Brown or black leather shoes': { slot: 'Penny loafers', tags: ['old-money', 'classic'] } },
  'business-casual': { 'Stone chinos': { formality: 4, tags: ['business-casual'] }, 'Dark straight-leg jeans or trousers': { slot: 'Dark tailored trousers', fabric: 'wool blend', formality: 4, fit: 'tailored', tags: ['business-casual', 'tailored'] } },
  minimalist: { 'Neutral tee': { colour: { hex: '#8f9298', name: 'grey' }, tags: ['minimalist', 'monochrome'] } },
};

export function capsule(aesthetic: Aesthetic | null, climate: 'cold' | 'temperate' | 'warm' = 'temperate'): SlotSpec[] {
  const tags = aesthetic ? [aesthetic, 'classic'] : ['classic'];
  return base(tags)
    .map((s) => ({ ...s, ...(aesthetic ? OVERRIDE[aesthetic]?.[s.slot] : undefined) }) as SlotSpec)
    .filter((s) => !s.climates || s.climates.includes(climate));
}

const toEngine = (s: SlotSpec, id: string): EngineItem => ({ id, category: s.category, name: s.slot, colors: [{ hex: s.colour.hex, share: 1 }], pattern: s.pattern ?? 'solid', fit: s.fit, formality: s.formality, season: s.season, tags: s.tags });

function covers(items: EngineItem[], s: SlotSpec): boolean {
  return items.some((i) => {
    if (i.category !== s.category && !(['tshirt', 'shirt'].includes(i.category) && ['tshirt', 'shirt'].includes(s.category) && s.slot.toLowerCase().includes('tee') === (i.category === 'tshirt'))) return false;
    if (Math.abs(i.formality - s.formality) > 1) return false;
    const a = hexToHsl(i.colors[0]?.hex ?? '#808080'), b = hexToHsl(s.colour.hex);
    const neutralBoth = a.s < 0.2 && b.s < 0.2;
    return neutralBoth ? Math.abs(a.l - b.l) < 0.28 : hueDistance(a.h, b.h) < 28 && Math.abs(a.l - b.l) < 0.3;
  });
}

export interface GapItem extends SlotSpec {
  unlocks: number;
  outfitsBefore: number;
  outfitsAfter: number;
  /** why this slot was considered missing */
  reason: string;
}

/** Capsule-wardrobe gap analysis; the "outfits unlocked" number comes from re-running the engine with the piece added. */
export function gapAnalysis(items: EngineItem[], ctx: EngineContext, climate: 'cold' | 'temperate' | 'warm', limit = 6): { gaps: GapItem[]; baselineOutfits: number; coverage: { have: number; of: number } } {
  const caps = capsule(ctx.aesthetic ?? null, climate);
  const before = countGood(items, ctx);
  const missing = caps.filter((s) => !covers(items, s));
  const gaps = missing.map((s): GapItem => {
    const v = toEngine(s, `virtual:${s.slot}`);
    const after = countGood([...items, v], ctx);
    return { ...s, unlocks: after - before, outfitsBefore: before, outfitsAfter: after, reason: `No owned ${s.category} in ${s.colour.name} at formality ${s.formality}±1.` };
  });
  gaps.sort((a, b) => b.unlocks - a.unlocks || a.slot.localeCompare(b.slot));
  return { gaps: gaps.slice(0, limit), baselineOutfits: before, coverage: { have: caps.length - missing.length, of: caps.length } };
}
