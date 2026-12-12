import type { Confidence } from '../../shared/common.js';
import type { FaceAnalysisAi, FeatureDelta, FeatureKey, StoredFeature } from '../../shared/schemas-analysis.js';
import { FEATURE_KEYS } from '../../shared/schemas-analysis.js';

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const r1 = (n: number) => Math.round(n * 10) / 10;
const CONF_PAD: Record<Confidence, number> = { low: 0.6, medium: 0.3, high: 0.1 };
const CONF_RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

/**
 * Ensemble aggregation across independent samples: median score, observed spread, and an uncertainty that
 * combines sample disagreement with the model's own stated confidence. Never narrower than +-0.4.
 */
export function aggregateFeatures(samples: FaceAnalysisAi[], geometryNotes: Partial<Record<FeatureKey, string>> = {}): StoredFeature[] {
  const out: StoredFeature[] = [];
  for (const key of FEATURE_KEYS) {
    const per = samples.map((s) => s.features.find((f) => f.key === key)).filter((f): f is NonNullable<typeof f> => Boolean(f));
    if (!per.length) continue;
    const scored = per.filter((f) => !f.notAssessable && f.score != null);
    const naMajority = scored.length * 2 <= per.length;
    if (naMajority) {
      const f = per.find((x) => x.notAssessable) ?? per[0]!;
      out.push({ key, score: null, low: null, high: null, uncertainty: null, samples: [], confidence: 'low', notAssessable: true, reason: f.notAssessableReason ?? 'Not assessable from the supplied photos.', evidence: f.evidence, summary: f.summary, recommendations: f.recommendations, changeability: f.changeability, achievableChange: f.achievableChange, evidenceLevel: f.evidenceLevel, geometryNote: geometryNotes[key] ?? null });
      continue;
    }
    const scores = scored.map((f) => f.score as number);
    const med = median(scores);
    const closest = scored.reduce((a, b) => (Math.abs((a.score as number) - med) <= Math.abs((b.score as number) - med) ? a : b));
    const spread = Math.max(...scores) - Math.min(...scores);
    const conf = scored.reduce<Confidence>((acc, f) => (CONF_RANK[f.confidence] < CONF_RANK[acc] ? f.confidence : acc), 'high');
    const unc = Math.max(0.4, r1(spread / 2 + CONF_PAD[conf] + (scores.length < 2 ? 0.3 : 0)));
    out.push({ key, score: r1(med), low: r1(Math.max(1, med - unc)), high: r1(Math.min(10, med + unc)), uncertainty: unc, samples: scores.map(r1), confidence: conf, notAssessable: false, reason: null, evidence: closest.evidence, summary: closest.summary, recommendations: closest.recommendations, changeability: closest.changeability, achievableChange: closest.achievableChange, evidenceLevel: closest.evidenceLevel, geometryNote: geometryNotes[key] ?? null });
  }
  return out;
}

export function overall(features: StoredFeature[]): { score: number | null; uncertainty: number | null } {
  const f = features.filter((x) => x.score != null);
  if (f.length < 4) return { score: null, uncertainty: null };
  const mean = f.reduce((s, x) => s + (x.score as number), 0) / f.length;
  const rms = Math.sqrt(f.reduce((s, x) => s + (x.uncertainty as number) ** 2, 0)) / f.length;
  return { score: r1(mean), uncertainty: Math.max(0.3, r1(rms + 0.2)) };
}

export function rankFeatures(features: StoredFeature[]): { strongest: FeatureKey[]; weakest: FeatureKey[] } {
  const s = features.filter((f) => f.score != null).sort((a, b) => (b.score as number) - (a.score as number));
  return { strongest: s.slice(0, 2).map((f) => f.key), weakest: s.slice(-2).reverse().map((f) => f.key) };
}

/** Delta between two analyses: only called "likely change" when it exceeds the combined measurement noise. */
export function compareFeatures(now: StoredFeature[], prev: StoredFeature[], comparable: boolean): FeatureDelta[] {
  return FEATURE_KEYS.flatMap((key): FeatureDelta[] => {
    const a = now.find((f) => f.key === key), b = prev.find((f) => f.key === key);
    if (!a || !b || a.score == null || b.score == null) return [{ key, delta: null, noise: null, verdict: 'n/a' }];
    const noise = r1(Math.sqrt((a.uncertainty ?? 0.5) ** 2 + (b.uncertainty ?? 0.5) ** 2));
    const delta = r1(a.score - b.score);
    if (!comparable) return [{ key, delta: null, noise, verdict: 'not-comparable' }];
    return [{ key, delta, noise, verdict: Math.abs(delta) <= noise ? 'within-noise' : 'likely-change' }];
  });
}
