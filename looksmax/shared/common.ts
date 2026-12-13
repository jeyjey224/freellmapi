import { z } from 'zod';

export const LOCALES = ['en', 'de'] as const;
export type Locale = (typeof LOCALES)[number];
export const LocaleSchema = z.enum(LOCALES);

export const EvidenceLevel = z.enum(['strong', 'moderate', 'weak', 'aesthetic-opinion']);
export type EvidenceLevel = z.infer<typeof EvidenceLevel>;
export const Changeability = z.enum(['changeable', 'partly-changeable', 'largely-genetic']);
export type Changeability = z.infer<typeof Changeability>;
export const Confidence = z.enum(['low', 'medium', 'high']);
export type Confidence = z.infer<typeof Confidence>;

export const NormPoint = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type NormPoint = z.infer<typeof NormPoint>;
export const NormBox = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1) });
export type NormBox = z.infer<typeof NormBox>;

export const PHOTO_KINDS = ['face', 'body', 'garment', 'cutout', 'progress', 'tryon', 'preview', 'aligned'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const POSES = ['front', 'left-profile', 'right-profile', 'three-quarter-left', 'three-quarter-right', 'full-body', 'other'] as const;
export type Pose = (typeof POSES)[number];
export const PoseSchema = z.enum(POSES);

export const CONSENT_SCOPES = ['biometric', 'ai_transfer', 'progress_retention'] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];
export const CONSENT_VERSION = '2026-12-v1';

export const GARMENT_CATEGORIES = ['tshirt', 'shirt', 'pants', 'shorts', 'jacket', 'shoes', 'accessory'] as const;
export type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];
export const GarmentCategorySchema = z.enum(GARMENT_CATEGORIES);

export const AESTHETICS = ['minimalist', 'old-money', 'smart-casual', 'streetwear', 'business-casual', 'sporty', 'classic-masculine'] as const;
export type Aesthetic = (typeof AESTHETICS)[number];

/** Result of the deterministic + vision photo quality gate. */
export interface QualityIssue {
  code: string;
  severity: 'block' | 'warn';
  message: string;
  guidance: string;
}
export interface QualityReport {
  accepted: boolean;
  checks: {
    resolution: { width: number; height: number; ok: boolean };
    blur: { laplacianVariance: number; ok: boolean };
    exposure: { mean: number; clippedLow: number; clippedHigh: number; contrast: number; ok: boolean };
    faceOccupancy?: { ratio: number; ok: boolean };
  };
  vision: 'passed' | 'failed' | 'skipped';
  visionNote?: string;
  issues: QualityIssue[];
}

export interface Comparability {
  yaw: number | null;
  pitch: number | null;
  faceRatio: number | null;
  luma: number;
  lumaBalance: number;
  expression: string | null;
  filterSuspected: boolean;
  pose: string | null;
  faceBox: NormBox | null;
}

export interface CapabilityItem {
  key: 'vision' | 'text' | 'imageGenerate' | 'imageEdit' | 'faceLandmarks';
  state: 'ok' | 'needs_integration' | 'error';
  label: string;
  detail: string;
  envVars: string[];
  latencyMs?: number;
}
export interface CapabilityReport {
  provider: string;
  providerHost: string;
  mock: boolean;
  checkedAt: string;
  items: CapabilityItem[];
  notes: string[];
}
