import { describe, expect, it } from 'vitest';
import { computeGeometry, LM, type Pt } from '../shared/geometry.js';
import { GeometryMetrics } from '../shared/schemas-photo.js';
import { aggregateFeatures, compareFeatures, median } from '../server/engine/aggregate.js';
import { assessPair } from '../server/photos/quality.js';
import type { FaceAnalysisAi } from '../shared/schemas-analysis.js';

/** Builds a symmetric synthetic landmark set around x=0.5 so metrics have known answers. */
function synthetic(opts: { roll?: number; skew?: number } = {}): Pt[] {
  const pts: Pt[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i: number, x: number, y: number) => { pts[i] = { x, y }; };
  const pair = (l: number, r: number, dx: number, y: number, skew = 0) => { set(l, 0.5 - dx, y); set(r, 0.5 + dx, y + skew); };
  pair(LM.eyeOuterR, LM.eyeOuterL, 0.16, 0.4, opts.skew ?? 0);
  pair(LM.eyeInnerR, LM.eyeInnerL, 0.05, 0.405);
  pair(LM.eyeUpR, LM.eyeUpL, 0.1, 0.39);
  pair(LM.eyeLowR, LM.eyeLowL, 0.1, 0.415);
  pair(LM.browOuterR, LM.browOuterL, 0.17, 0.35);
  pair(LM.browMidR, LM.browMidL, 0.11, 0.34);
  pair(LM.browInnerR, LM.browInnerL, 0.05, 0.35);
  pair(LM.mouthR, LM.mouthL, 0.08, 0.7);
  pair(LM.cheekR, LM.cheekL, 0.22, 0.5);
  pair(LM.gonionR, LM.gonionL, 0.17, 0.72);
  pair(LM.jawR, LM.jawL, 0.13, 0.78);
  set(LM.bridge, 0.5, 0.4); set(LM.subnasale, 0.5, 0.62); set(LM.menton, 0.5, 0.88); set(LM.upperLip, 0.5, 0.67);
  set(LM.glabella, 0.5, 0.37); set(LM.trichionMesh, 0.5, 0.1); set(LM.noseTip, 0.5, 0.58);
  if (opts.roll) {
    const a = (opts.roll * Math.PI) / 180;
    return pts.map((p) => ({ x: 0.5 + (p.x - 0.5) * Math.cos(a) - (p.y - 0.5) * Math.sin(a), y: 0.5 + (p.x - 0.5) * Math.sin(a) + (p.y - 0.5) * Math.cos(a) }));
  }
  return pts;
}

describe('geometry grounding', () => {
  it('measures a perfectly symmetric face as ~0 deviation with sane ratios', () => {
    const g = computeGeometry(synthetic(), { w: 1000, h: 1000 })!;
    expect(g.symmetryDeviationPct).toBeLessThan(0.5);
    expect(g.thirds.upper + g.thirds.middle + g.thirds.lower).toBeCloseTo(1, 2);
    expect(g.fwhr).toBeGreaterThan(1.2);
    expect(g.jawToCheekRatio).toBeCloseTo(0.77, 1);
    expect(Math.abs(g.rollDeg)).toBeLessThan(0.5);
    expect(GeometryMetrics.safeParse(g).success).toBe(true);
  });
  it('detects asymmetry and compensates for head roll', () => {
    const sym = computeGeometry(synthetic(), { w: 1000, h: 1000 })!;
    const skewed = computeGeometry(synthetic({ skew: 0.02 }), { w: 1000, h: 1000 })!;
    expect(skewed.symmetryDeviationPct).toBeGreaterThan(sym.symmetryDeviationPct + 1);
    const rolled = computeGeometry(synthetic({ roll: 10 }), { w: 1000, h: 1000 })!;
    expect(rolled.rollDeg).toBeGreaterThan(8);
    expect(rolled.symmetryDeviationPct).toBeLessThan(1.5);
  });
  it('returns null for too few landmarks', () => {
    expect(computeGeometry([{ x: 0, y: 0 }], { w: 100, h: 100 })).toBeNull();
  });
});

const sample = (score: number, conf: 'low' | 'medium' | 'high' = 'medium'): FaceAnalysisAi => ({
  headline: 'h', overall: 'o', strongest: [], weakest: [], limitations: [], annotations: [],
  features: ['symmetry', 'proportions', 'jawline', 'chin', 'cheekbones', 'eyes', 'skin', 'hair'].map((key) => ({ key: key as 'symmetry', notAssessable: key === 'chin', notAssessableReason: key === 'chin' ? 'no profile' : null, score: key === 'chin' ? null : score, confidence: conf, evidence: ['e'], summary: 's', recommendations: [], changeability: 'changeable' as const, achievableChange: 'a', evidenceLevel: 'moderate' as const })),
});

describe('ensemble scoring and measurement-noise-aware deltas', () => {
  it('takes the median, exposes spread and widens uncertainty with disagreement', () => {
    const tight = aggregateFeatures([sample(6), sample(6.1), sample(5.9)]);
    const loose = aggregateFeatures([sample(4.5), sample(6.5), sample(8)]);
    const a = tight.find((f) => f.key === 'symmetry')!, b = loose.find((f) => f.key === 'symmetry')!;
    expect(a.score).toBe(6);
    expect(b.score).toBe(6.5);
    expect(b.uncertainty!).toBeGreaterThan(a.uncertainty!);
    expect(tight.find((f) => f.key === 'chin')!.notAssessable).toBe(true);
    expect(median([3, 1, 2])).toBe(2);
  });
  it('calls small changes "within-noise" and suppresses non-comparable pairs', () => {
    const prev = aggregateFeatures([sample(5), sample(5.2), sample(4.9)]);
    const small = aggregateFeatures([sample(5.3), sample(5.4), sample(5.2)]);
    const big = aggregateFeatures([sample(7.5), sample(7.6), sample(7.4)]);
    expect(compareFeatures(small, prev, true).find((d) => d.key === 'skin')!.verdict).toBe('within-noise');
    expect(compareFeatures(big, prev, true).find((d) => d.key === 'skin')!.verdict).toBe('likely-change');
    const nc = compareFeatures(big, prev, false).find((d) => d.key === 'skin')!;
    expect(nc.verdict).toBe('not-comparable');
    expect(nc.delta).toBeNull();
  });
  it('flags non-comparable photo pairs (pose, distance, lighting, filter)', () => {
    const base = { yaw: 0, pitch: 0, faceRatio: 0.5, luma: 120, lumaBalance: 0, expression: 'neutral', filterSuspected: false, pose: 'front', faceBox: null };
    expect(assessPair(base, { ...base }).comparable).toBe(true);
    expect(assessPair(base, { ...base, yaw: 25 }).comparable).toBe(false);
    expect(assessPair(base, { ...base, faceRatio: 0.8 }).reasons.join(' ')).toMatch(/distance/);
    expect(assessPair(base, { ...base, filterSuspected: true }).comparable).toBe(false);
    expect(assessPair(base, { ...base, luma: 200 }).reasons.join(' ')).toMatch(/lighting/i);
  });
});
