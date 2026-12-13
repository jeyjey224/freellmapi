import { z } from 'zod';
import { AESTHETICS, Confidence, EvidenceLevel, GarmentCategorySchema } from './common.js';

const str = (n: number) => z.string().max(n);
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// ---- Hair & grooming ----
export const HAIR_ARCHETYPES = ['crew-cut', 'textured-crop', 'taper-fade', 'side-part', 'quiff', 'slick-back', 'buzz', 'long-layers', 'curly-top', 'undercut', 'french-crop', 'ivy-league'] as const;
export const FACIAL_HAIR_STYLES = ['clean-shaven', 'stubble', 'short-boxed', 'full-beard', 'goatee', 'moustache'] as const;

const Step = z.object({ step: str(80), productType: str(80), keyIngredients: z.array(str(40)).max(5), why: str(220), evidenceLevel: EvidenceLevel });
export const GroomingAi = z.object({
  summary: str(700),
  faceShape: z.enum(['oval', 'round', 'square', 'oblong', 'heart', 'diamond', 'triangle', 'not_assessable']),
  faceShapeNotes: str(300),
  hair: z.object({
    type: z.enum(['straight', 'wavy', 'curly', 'coily', 'not_assessable']),
    texture: z.enum(['fine', 'medium', 'coarse', 'not_assessable']),
    density: z.enum(['thin', 'medium', 'thick', 'not_assessable']),
    hairline: z.enum(['straight', 'rounded', 'receding', 'widows-peak', 'not_assessable']),
    notes: str(300),
  }),
  hairstyles: z.array(z.object({ key: z.enum(HAIR_ARCHETYPES), name: str(60), fit: z.enum(['strong', 'good', 'situational']), why: str(300), askBarber: str(240), maintenance: z.enum(['low', 'medium', 'high']) })).min(3).max(6),
  avoidStyles: z.array(z.object({ key: z.enum(HAIR_ARCHETYPES), reason: str(220) })).max(3),
  facialHair: z.array(z.object({ key: z.enum(FACIAL_HAIR_STYLES), fit: z.enum(['strong', 'good', 'situational', 'avoid']), why: str(260) })).min(2).max(5),
  eyebrows: z.object({ advice: str(300), shape: str(120), avoid: z.array(str(120)).max(3) }),
  skincare: z.object({ goal: str(200), am: z.array(Step).min(2).max(5), pm: z.array(Step).min(2).max(5), weekly: z.array(Step).max(3), budget: z.object({ lean: str(200), standard: str(200), premium: str(200) }) }),
  productTypes: z.array(z.object({ type: str(60), keyIngredients: z.array(str(40)).max(5), notes: str(200) })).max(8),
  cautions: z.array(str(220)).max(4),
});
export type GroomingAi = z.infer<typeof GroomingAi>;

// ---- Lifestyle recommendations (scores come from instruments, deterministic) ----
export const LifestyleRecsAi = z.object({
  summary: str(600),
  recommendations: z
    .array(z.object({ title: str(80), dimension: z.enum(['confidence', 'social', 'motivation', 'sleep', 'stress', 'exercise', 'routine', 'wellbeing']), why: str(300), how: z.array(str(200)).min(1).max(4), evidenceLevel: EvidenceLevel, roadmapCategory: z.enum(['routine', 'fitness', 'lifestyle', 'posture', 'skincare']) }))
    .min(3)
    .max(8),
  supportNote: str(400).nullable(),
});
export type LifestyleRecsAi = z.infer<typeof LifestyleRecsAi>;

// ---- Wardrobe ----
export const PATTERNS = ['solid', 'stripe', 'check', 'plaid', 'graphic', 'floral', 'textured', 'other'] as const;
export const FITS = ['slim', 'regular', 'relaxed', 'oversized', 'cropped', 'tailored', 'unknown'] as const;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export const GarmentAttrsAi = z.object({
  category: GarmentCategorySchema,
  name: str(60),
  subtype: str(40),
  colors: z.array(z.object({ hex: Hex, name: str(30), share: z.number().min(0).max(1) })).min(1).max(3),
  pattern: z.enum(PATTERNS),
  fit: z.enum(FITS),
  fabricGuess: str(40),
  formality: z.number().int().min(1).max(5),
  season: z.array(z.enum(SEASONS)).min(1).max(4),
  styleTags: z.array(str(24)).max(6),
  confidence: Confidence,
  notes: str(180),
});
export type GarmentAttrsAi = z.infer<typeof GarmentAttrsAi>;

export interface GarmentColor {
  hex: string;
  name: string;
  share: number;
}
export interface GarmentAttrs {
  subtype: string;
  colors: GarmentColor[];
  pattern: (typeof PATTERNS)[number];
  fit: (typeof FITS)[number];
  fabric: string;
  formality: number;
  season: (typeof SEASONS)[number][];
  styleTags: string[];
  confidence: 'low' | 'medium' | 'high' | 'manual';
  cutout: 'alpha' | 'crop-only';
  /** ai = read by the model, manual = the user edited it, default = automatic reading was off, so these are placeholders. */
  source: 'ai' | 'manual' | 'default';
  notes: string;
}
export interface WardrobeItemView {
  id: string;
  name: string;
  category: z.infer<typeof GarmentCategorySchema>;
  attrs: GarmentAttrs;
  photoId: string;
  cutoutPhotoId: string | null;
  userEdited: boolean;
  createdAt: string;
}

export const BodyAi = z.object({
  frameSize: z.enum(['small', 'medium', 'large', 'not_assessable']),
  shoulderWaistHip: z.enum(['v-taper', 'balanced', 'rectangular', 'soft-midsection', 'broad-hip', 'not_assessable']),
  torsoToLeg: z.enum(['short-torso', 'balanced', 'long-torso', 'not_assessable']),
  confidence: Confidence,
  uncertaintyNote: str(240),
  fitConsiderations: z.array(str(200)).max(5),
  dressingNotes: z.array(str(200)).max(5),
});
export type BodyAi = z.infer<typeof BodyAi>;

export const OutfitCritiqueAi = z.object({
  summary: str(500),
  outfits: z.array(z.object({ index: z.number().int().min(0).max(30), verdict: str(160), why: str(380), proportionTips: z.array(str(200)).max(3), fitFlags: z.array(str(200)).max(3), colourNotes: str(220), rankAdjust: z.number().int().min(-2).max(2) })).max(12),
});
export type OutfitCritiqueAi = z.infer<typeof OutfitCritiqueAi>;

export const GapNarrativeAi = z.object({ summary: str(500), items: z.array(z.object({ slot: str(60), rationale: str(300), fabricSuggestion: str(80), priceTier: z.enum(['budget', 'mid', 'premium']) })).max(10) });
export type GapNarrativeAi = z.infer<typeof GapNarrativeAi>;

// ---- Style profile ----
export const StyleQuiz = z.object({
  liked: z.array(z.enum(AESTHETICS)).max(7),
  colours: z.array(str(24)).max(8),
  dislikedColours: z.array(str(24)).max(8),
  occasions: z.array(z.enum(['work', 'dates', 'social', 'casual', 'formal', 'sport', 'travel'])).max(7),
  climate: z.enum(['cold', 'temperate', 'warm']),
  lifestyle: z.enum(['office', 'student', 'active', 'creative', 'remote']),
  budget: z.enum(['budget', 'mid', 'premium']),
  undertone: z.enum(['warm', 'cool', 'neutral', 'unsure']),
  contrast: z.enum(['low', 'medium', 'high', 'unsure']),
  notes: str(300).optional(),
});
export type StyleQuiz = z.infer<typeof StyleQuiz>;

export const StyleProfileAi = z.object({
  summary: str(600),
  colourNote: str(400),
  aesthetics: z.array(z.object({ key: z.enum(AESTHETICS), fit: z.number().int().min(0).max(100), why: str(320), palette: z.array(Hex).min(3).max(6), paletteNames: z.array(str(24)).min(3).max(6), silhouetteRules: z.array(str(200)).min(2).max(4), formulas: z.array(str(200)).min(2).max(4), wear: z.array(str(120)).max(5), avoid: z.array(str(120)).max(5) })).min(5).max(7),
});
export type StyleProfileAi = z.infer<typeof StyleProfileAi>;

// ---- Try-on verification ----
export const TryOnVerdictAi = z.object({
  identityPreserved: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(260) }),
  bodyUnaltered: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(260) }),
  garmentFidelity: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(260) }),
  backgroundPreserved: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(200) }),
});
export type TryOnVerdictAi = z.infer<typeof TryOnVerdictAi>;

export const HairVerdictAi = z.object({
  identityPreserved: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(260) }),
  styleMatches: z.object({ ok: z.boolean(), confidence: z.number().min(0).max(1), reason: str(260) }),
});
export type HairVerdictAi = z.infer<typeof HairVerdictAi>;
