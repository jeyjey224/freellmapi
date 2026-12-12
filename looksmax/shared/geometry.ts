import type { GeometryMetrics } from './schemas-photo.js';

/**
 * Deterministic facial metrics from MediaPipe Face Mesh landmarks (478 points, normalised image coordinates).
 * Pure functions, shared by the browser (computes them) and the tests/server (validates them).
 * Limits are part of the output: this is a single 2D photo; lens distortion, head tilt and expression bias it.
 */
export interface Pt {
  x: number;
  y: number;
}

export const LM = {
  glabella: 9, trichionMesh: 10, bridge: 168, noseTip: 1, subnasale: 2, upperLip: 0, menton: 152,
  eyeOuterR: 33, eyeInnerR: 133, eyeOuterL: 263, eyeInnerL: 362,
  cheekR: 234, cheekL: 454, gonionR: 172, gonionL: 397, mouthR: 61, mouthL: 291,
  browMidR: 105, browMidL: 334, browInnerR: 107, browInnerL: 336, browOuterR: 70, browOuterL: 300,
  eyeUpR: 159, eyeLowR: 145, eyeUpL: 386, eyeLowL: 374, jawR: 58, jawL: 288,
} as const;

const PAIRS: [number, number][] = [
  [LM.eyeOuterR, LM.eyeOuterL], [LM.eyeInnerR, LM.eyeInnerL], [LM.eyeUpR, LM.eyeUpL], [LM.eyeLowR, LM.eyeLowL],
  [LM.browOuterR, LM.browOuterL], [LM.browMidR, LM.browMidL], [LM.browInnerR, LM.browInnerL],
  [LM.mouthR, LM.mouthL], [LM.cheekR, LM.cheekL], [LM.gonionR, LM.gonionL], [LM.jawR, LM.jawL],
];

export const GEOMETRY_LIMITS = [
  'Measured on one 2D photo: lens distortion and camera distance change ratios by several percent.',
  'Head tilt, rotation and expression bias symmetry and tilt readings; hold the head level and neutral.',
  'The "upper third" starts at the top of the landmark mesh, not at the true hairline.',
  'Ratios such as the golden ratio or an ideal canthal tilt are aesthetic opinion, not clinical norms.',
];

const deg = (r: number) => (r * 180) / Math.PI;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export function computeGeometry(landmarks: Pt[], image: { w: number; h: number }): GeometryMetrics | null {
  if (landmarks.length < 468 || !Number.isFinite(image.w) || image.w <= 0) return null;
  // work in pixel space so x/y distances are comparable
  const P = (i: number): Pt => {
    const p = landmarks[i]!;
    return { x: p.x * image.w, y: p.y * image.h };
  };
  const eyeR = P(LM.eyeOuterR), eyeL = P(LM.eyeOuterL);
  const roll = deg(Math.atan2(eyeL.y - eyeR.y, eyeL.x - eyeR.x));
  const cx = (eyeR.x + eyeL.x) / 2, cy = (eyeR.y + eyeL.y) / 2;
  const a = (-roll * Math.PI) / 180;
  const level = (i: number): Pt => {
    const p = P(i);
    const dx = p.x - cx, dy = p.y - cy;
    return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
  };
  const io = dist(level(LM.eyeOuterR), level(LM.eyeOuterL));
  if (io < 4) return null;
  const mid = (level(LM.bridge).x + level(LM.subnasale).x + level(LM.menton).x + level(LM.upperLip).x) / 4;
  let dev = 0;
  for (const [l, r] of PAIRS) {
    const pl = level(l), pr = level(r);
    dev += Math.hypot(pl.x - (2 * mid - pr.x), pl.y - pr.y);
  }
  const symmetryDeviationPct = (dev / PAIRS.length / io) * 100;
  const upper = Math.max(0.0001, level(LM.glabella).y - level(LM.trichionMesh).y);
  const middle = Math.max(0.0001, level(LM.subnasale).y - level(LM.glabella).y);
  const lower = Math.max(0.0001, level(LM.menton).y - level(LM.subnasale).y);
  const sum = upper + middle + lower;
  const width = (i: number, j: number) => dist(level(i), level(j));
  const eyeWidth = (width(LM.eyeOuterR, LM.eyeInnerR) + width(LM.eyeOuterL, LM.eyeInnerL)) / 2;
  const tilt = (inner: number, outer: number) => {
    const i = level(inner), o = level(outer);
    return deg(Math.atan2(i.y - o.y, Math.abs(o.x - i.x))); // positive: outer corner higher than inner
  };
  const browY = (level(LM.browMidR).y + level(LM.browMidL).y) / 2;
  const fwhr = width(LM.cheekR, LM.cheekL) / Math.max(1, level(LM.upperLip).y - browY);
  const yaw = ((P(LM.noseTip).x - (P(LM.cheekR).x + P(LM.cheekL).x) / 2) / Math.max(1, Math.abs(P(LM.cheekL).x - P(LM.cheekR).x))) * 2;
  const keyNames: Record<string, number> = { glabella: LM.glabella, trichionMesh: LM.trichionMesh, subnasale: LM.subnasale, menton: LM.menton, eyeInnerR: LM.eyeInnerR, eyeOuterR: LM.eyeOuterR, eyeInnerL: LM.eyeInnerL, eyeOuterL: LM.eyeOuterL, cheekR: LM.cheekR, cheekL: LM.cheekL, gonionR: LM.gonionR, gonionL: LM.gonionL, mouthR: LM.mouthR, mouthL: LM.mouthL, noseTip: LM.noseTip, bridge: LM.bridge, upperLip: LM.upperLip };
  const keyPoints: Record<string, Pt> = {};
  for (const [k, i] of Object.entries(keyNames)) {
    const p = landmarks[i]!;
    keyPoints[k] = { x: round(Math.min(1, Math.max(0, p.x)), 4), y: round(Math.min(1, Math.max(0, p.y)), 4) };
  }
  const clampTo = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  return {
    source: 'mediapipe-face-landmarker',
    symmetryDeviationPct: round(clampTo(symmetryDeviationPct, 0, 60), 2),
    thirds: { upper: round(upper / sum), middle: round(middle / sum), lower: round(lower / sum) },
    eyeSpacingRatio: round(clampTo(width(LM.eyeInnerR, LM.eyeInnerL) / Math.max(1, eyeWidth), 0.3, 2.5), 2),
    canthalTiltDegLeft: round(clampTo(tilt(LM.eyeInnerL, LM.eyeOuterL), -30, 30), 1),
    canthalTiltDegRight: round(clampTo(tilt(LM.eyeInnerR, LM.eyeOuterR), -30, 30), 1),
    fwhr: round(clampTo(fwhr, 0.8, 3.5), 2),
    jawToCheekRatio: round(clampTo(width(LM.gonionR, LM.gonionL) / Math.max(1, width(LM.cheekR, LM.cheekL)), 0.4, 1.4), 2),
    rollDeg: round(clampTo(roll, -45, 45), 1),
    yawEstimate: round(clampTo(yaw, -1, 1), 2),
    keyPoints,
    limits: [...GEOMETRY_LIMITS],
  };
}

/** Human-readable "measured facts" block for the vision prompt. */
export function geometryFacts(g: GeometryMetrics): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const tooTilted = Math.abs(g.rollDeg) > 6;
  const turned = Math.abs(g.yawEstimate) > 0.18;
  return [
    `symmetry deviation: ${g.symmetryDeviationPct.toFixed(1)}% of eye-corner distance (lower = more symmetric; ~2-4% is common)`,
    `facial thirds (mesh-top to glabella / glabella to subnasale / subnasale to chin): ${pct(g.thirds.upper)} / ${pct(g.thirds.middle)} / ${pct(g.thirds.lower)}`,
    `inner-eye distance / eye width: ${g.eyeSpacingRatio.toFixed(2)}`,
    `canthal tilt: left ${g.canthalTiltDegLeft.toFixed(1)} deg, right ${g.canthalTiltDegRight.toFixed(1)} deg (positive = outer corner higher)`,
    `facial width-to-height ratio (FWHR): ${g.fwhr.toFixed(2)}`,
    `jaw width / cheek width: ${g.jawToCheekRatio.toFixed(2)}`,
    `head roll: ${g.rollDeg.toFixed(1)} deg${tooTilted ? ' (tilted: symmetry and tilt readings are less reliable)' : ''}; yaw estimate ${g.yawEstimate.toFixed(2)}${turned ? ' (head turned: symmetry readings are unreliable)' : ''}`,
    `limits: ${g.limits.join(' ')}`,
  ].join('\n');
}
