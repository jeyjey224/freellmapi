import { z } from 'zod';
import { Changeability, Confidence, EvidenceLevel, NormPoint } from './common.js';

export const FEATURE_KEYS = ['symmetry', 'proportions', 'jawline', 'chin', 'cheekbones', 'eyes', 'brows', 'nose', 'lips', 'skin', 'hairline', 'hair', 'facialHair', 'structure'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export const FeatureKeySchema = z.enum(FEATURE_KEYS);

const str = (n: number) => z.string().max(n);

export const FeatureAi = z.object({
  key: FeatureKeySchema,
  notAssessable: z.boolean(),
  notAssessableReason: str(240).nullable(),
  score: z.number().min(1).max(10).nullable(),
  confidence: Confidence,
  evidence: z.array(str(240)).max(5),
  summary: str(460),
  recommendations: z.array(str(240)).max(4),
  changeability: Changeability,
  achievableChange: str(280),
  evidenceLevel: EvidenceLevel,
});
export type FeatureAi = z.infer<typeof FeatureAi>;

export const AnnotationAi = z.object({
  feature: FeatureKeySchema,
  kind: z.enum(['point', 'line', 'region']),
  view: z.enum(['front', 'profile', 'three-quarter']),
  points: z.array(NormPoint).min(1).max(8),
  label: str(60),
});
export type AnnotationAi = z.infer<typeof AnnotationAi>;

export const FaceAnalysisAi = z.object({
  headline: str(160),
  overall: str(1600),
  features: z.array(FeatureAi).min(8).max(14),
  strongest: z.array(FeatureKeySchema).max(3),
  weakest: z.array(FeatureKeySchema).max(3),
  limitations: z.array(str(220)).max(6),
  annotations: z.array(AnnotationAi).max(24),
});
export type FaceAnalysisAi = z.infer<typeof FaceAnalysisAi>;

/** Aggregated, stored shape served to the client. */
export interface StoredFeature {
  key: FeatureKey;
  score: number | null;
  low: number | null;
  high: number | null;
  uncertainty: number | null;
  samples: number[];
  confidence: 'low' | 'medium' | 'high';
  notAssessable: boolean;
  reason: string | null;
  evidence: string[];
  summary: string;
  recommendations: string[];
  changeability: 'changeable' | 'partly-changeable' | 'largely-genetic';
  achievableChange: string;
  evidenceLevel: 'strong' | 'moderate' | 'weak' | 'aesthetic-opinion';
  geometryNote: string | null;
}

export interface FeatureDelta {
  key: FeatureKey;
  delta: number | null;
  noise: number | null;
  verdict: 'within-noise' | 'likely-change' | 'not-comparable' | 'n/a';
}

export interface StoredAnalysis {
  id: string;
  version: number;
  createdAt: string;
  locale: 'en' | 'de';
  photoIds: { front: string; side?: string; threeQuarter?: string };
  headline: string;
  overall: string;
  overallScore: number | null;
  overallUncertainty: number | null;
  scoresHidden: boolean;
  features: StoredFeature[];
  strongest: FeatureKey[];
  weakest: FeatureKey[];
  limitations: string[];
  annotations: AnnotationAi[];
  geometry: import('./schemas-photo.js').GeometryMetrics | null;
  ensemble: { samples: number; provider: string; model: string; mock: boolean; repaired: boolean };
  comparison: { previousId: string; previousVersion: number; comparable: boolean; reasons: string[]; deltas: FeatureDelta[]; summary: string } | null;
  safetyNotes: string[];
}

// ---- Roadmap ----
export const ROADMAP_CATEGORIES = ['haircut', 'grooming', 'skincare', 'eyebrows', 'clothing', 'routine', 'fitness', 'posture', 'styling', 'dental', 'dermatology', 'medical', 'lifestyle'] as const;
export const RoadmapItemAi = z.object({
  title: str(90),
  horizon: z.enum(['immediate', 'short', 'long']),
  category: z.enum(ROADMAP_CATEGORIES),
  what: str(320),
  why: str(320),
  how: z.array(str(220)).min(1).max(6),
  difficulty: z.number().int().min(1).max(5),
  costMin: z.number().min(0).max(100000),
  costMax: z.number().min(0).max(100000),
  currency: str(3),
  impact: z.object({ score: z.number().min(1).max(10), low: z.number().min(0).max(10), high: z.number().min(0).max(10) }),
  timeToEffect: str(60),
  evidenceLevel: EvidenceLevel,
  safety: z.array(str(220)).max(4),
  hardmaxx: z.boolean(),
  requiresSpecialist: z.boolean(),
  linkedFeature: FeatureKeySchema.nullable(),
});
export type RoadmapItemAi = z.infer<typeof RoadmapItemAi>;
export const RoadmapAi = z.object({ summary: str(500), items: z.array(RoadmapItemAi).min(6).max(26) });
export type RoadmapAi = z.infer<typeof RoadmapAi>;

export interface RoadmapItemView extends RoadmapItemAi {
  id: string;
  status: 'todo' | 'doing' | 'done';
  priority: number;
  updatedAt: string;
  /** Added by the user from a lifestyle recommendation: nobody estimated cost, effort or impact, so none is shown. */
  unrated?: boolean;
}
