import { z } from 'zod';
import { NormBox } from './common.js';

/** Vision pre-check on a person photo (run after deterministic checks). */
export const PhotoPrecheck = z.object({
  faceDetected: z.boolean(),
  facesCount: z.number().int().min(0).max(20),
  pose: z.enum(['front', 'left-profile', 'right-profile', 'three-quarter-left', 'three-quarter-right', 'full-body', 'other', 'none']),
  yawDegreesEstimate: z.number().min(-120).max(120),
  pitchDegreesEstimate: z.number().min(-60).max(60),
  expression: z.enum(['neutral', 'smiling', 'other']),
  occlusions: z.array(z.enum(['glasses', 'hat', 'hair-over-face', 'hand', 'mask', 'harsh-shadow', 'none'])),
  beautyFilterSuspected: z.boolean(),
  filterEvidence: z.string().max(240),
  faceBox: NormBox.nullable(),
  personBox: NormBox.nullable(),
  lighting: z.enum(['even', 'harsh-side', 'backlit', 'dim', 'overexposed']),
  notes: z.string().max(300),
});
export type PhotoPrecheck = z.infer<typeof PhotoPrecheck>;

/** Client-computed geometry (MediaPipe Face Landmarker). Treated as untrusted measurements. */
export const GeometryMetrics = z.object({
  source: z.literal('mediapipe-face-landmarker'),
  symmetryDeviationPct: z.number().min(0).max(60),
  thirds: z.object({ upper: z.number().min(0).max(1), middle: z.number().min(0).max(1), lower: z.number().min(0).max(1) }),
  eyeSpacingRatio: z.number().min(0.3).max(2.5),
  canthalTiltDegLeft: z.number().min(-30).max(30),
  canthalTiltDegRight: z.number().min(-30).max(30),
  fwhr: z.number().min(0.8).max(3.5),
  jawToCheekRatio: z.number().min(0.4).max(1.4),
  rollDeg: z.number().min(-45).max(45),
  yawEstimate: z.number().min(-1).max(1),
  keyPoints: z.record(z.string().max(24), z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).refine((o) => Object.keys(o).length <= 40),
  limits: z.array(z.string().max(200)).max(8),
});
export type GeometryMetrics = z.infer<typeof GeometryMetrics>;

export const PersonLayout = z.object({
  personBox: NormBox,
  headBox: NormBox,
  torsoBox: NormBox,
  legsBox: NormBox,
  feetBox: NormBox,
  bodyType: z.enum(['slim', 'average', 'athletic', 'broad', 'heavy', 'not_assessable']),
  clothingVisible: z.boolean(),
});
export type PersonLayout = z.infer<typeof PersonLayout>;
