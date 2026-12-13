import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit.js';
import { authenticate, requireAdult, requireAuth } from '../auth/sessions.js';
import type { Ctx } from '../context.js';
import { now } from '../db.js';
import { aggregateFeatures, compareFeatures, overall, rankFeatures } from '../engine/aggregate.js';
import { clientGeometryFacts, systemPrompt, userData } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import type { ImageInput } from '../ai/types.js';
import { asyncH, HttpError, j, parse } from '../lib/http.js';
import { screenText } from '../lib/wellbeing.js';
import { assessPair } from '../photos/quality.js';
import { requireConsent } from './consent.js';
import type { Comparability, Locale } from '../../shared/common.js';
import { FEATURE_KEYS, FaceAnalysisAi, type FeatureKey, type StoredAnalysis, type StoredFeature } from '../../shared/schemas-analysis.js';
import type { GeometryMetrics } from '../../shared/schemas-photo.js';

const Body = z.object({ frontPhotoId: z.string().uuid(), sidePhotoId: z.string().uuid().optional(), quarterPhotoId: z.string().uuid().optional(), notes: z.string().max(400).optional() });

const FEATURE_BRIEF: Record<FeatureKey, string> = {
  symmetry: 'facial symmetry / asymmetry (note head tilt and expression effects)',
  proportions: 'proportions and harmony relative to this person\'s own feature set (thirds, spacing) - label ideals as aesthetic opinion',
  jawline: 'jawline definition (leanness, gonial angle visibility, masseter)',
  chin: 'chin projection and shape (needs a true profile view, otherwise not assessable)',
  cheekbones: 'cheekbone structure and midface support',
  eyes: 'eye shape, eye area (under-eye, lids, canthal tilt) and spacing',
  brows: 'eyebrow position, density and shape relative to the eye',
  nose: 'nose proportions and balance with the face',
  lips: 'lip proportions and balance',
  skin: 'skin quality, texture, acne, visible imperfections, evenness',
  hairline: 'hairline shape and any visible recession',
  hair: 'hair density, texture and how well the current hairstyle suits the head and face',
  facialHair: 'facial-hair suitability (growth pattern, jaw/chin coverage)',
  structure: 'overall structure and balance of the face',
};

export function presentAnalysis(a: StoredAnalysis, supportive: boolean): StoredAnalysis {
  if (!supportive) return a;
  return {
    ...a,
    scoresHidden: true,
    overallScore: null,
    overallUncertainty: null,
    features: a.features.map((f) => ({ ...f, score: null, low: null, high: null, uncertainty: null, samples: [] })),
    comparison: null,
  };
}

export function analysisRoutes(ctx: Ctx): Router {
  const r = Router();
  r.use(authenticate(ctx), requireAuth);

  const load = (userId: string, id: string): StoredAnalysis => {
    const row = ctx.db.prepare('SELECT result_json FROM analyses WHERE id=? AND user_id=?').get(id, userId) as { result_json: string } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Analysis not found.');
    return JSON.parse(row.result_json) as StoredAnalysis;
  };

  r.get('/', (req, res) => {
    const rows = ctx.db.prepare('SELECT id, version, created_at, result_json FROM analyses WHERE user_id=? ORDER BY version DESC').all(req.user!.id) as { id: string; version: number; created_at: string; result_json: string }[];
    const sup = req.user!.supportive;
    res.json({
      analyses: rows.map((x) => {
        const a = presentAnalysis(JSON.parse(x.result_json) as StoredAnalysis, sup);
        return { id: x.id, version: x.version, createdAt: x.created_at, headline: a.headline, overallScore: a.overallScore, overallUncertainty: a.overallUncertainty, scoresHidden: a.scoresHidden };
      }),
    });
  });

  r.get('/latest', (req, res) => {
    const row = ctx.db.prepare('SELECT id FROM analyses WHERE user_id=? ORDER BY version DESC LIMIT 1').get(req.user!.id) as { id: string } | undefined;
    res.json({ analysis: row ? presentAnalysis(load(req.user!.id, row.id), req.user!.supportive) : null });
  });

  r.get('/:id', (req, res) => res.json({ analysis: presentAnalysis(load(req.user!.id, z.string().uuid().parse(req.params.id)), req.user!.supportive) }));

  r.post('/', requireAdult, requireConsent(ctx, 'biometric', 'ai_transfer'), asyncH(async (req, res) => {
    const b = parse(Body, req.body);
    const u = req.user!;
    // A note that shows distress switches the account to supportive mode before anything is analysed (SPEC 9.3).
    const distress = screenText(ctx, u, b.notes, req.ip);
    const ai0 = ctx.ai.scoped(u.id);
    if (!ai0.isConfigured('vision')) throw new HttpError(503, 'not_configured', 'AI is not configured: face analysis needs a vision model. See the Status page for the exact environment variables.');
    const front = ctx.photos.row(u.id, b.frontPhotoId);
    if (front.kind !== 'face' || front.pose !== 'front') throw new HttpError(400, 'bad_photo', 'The main photo must be an accepted front-facing face photo.');
    const side = b.sidePhotoId ? ctx.photos.row(u.id, b.sidePhotoId) : null;
    const quarter = b.quarterPhotoId ? ctx.photos.row(u.id, b.quarterPhotoId) : null;
    if (side && !side.pose?.includes('profile')) throw new HttpError(400, 'bad_photo', 'The side photo must be a profile photo.');
    if (quarter && !quarter.pose?.includes('three-quarter')) throw new HttpError(400, 'bad_photo', 'The 45 degree photo must be a three-quarter photo.');
    const locale: Locale = u.locale;
    const jobId = ctx.jobs.start(u.id, 'analysis', { front: front.id }, async (job) => {
      const ai = ctx.ai.scoped(u.id);
      job.progress(0.05, 'Preparing photos');
      const images: ImageInput[] = [await ctx.photos.forAi(u.id, front.id, 'FRONT view, neutral expression')];
      const views = ['front'];
      if (side) { images.push(await ctx.photos.forAi(u.id, side.id, 'SIDE PROFILE view')); views.push('side profile'); }
      if (quarter) { images.push(await ctx.photos.forAi(u.id, quarter.id, 'THREE-QUARTER (about 45 degree) view')); views.push('three-quarter'); }
      const geometry = j<GeometryMetrics | null>(front.geometry_json, null);
      const facts = geometry ? `CLIENT-REPORTED MEASUREMENTS (a face-landmark model ran in the user's browser and sent these numbers; the server cannot verify them, so they are a hint and not ground truth). Reconcile them with what you see: if a number clearly contradicts the image, say so in the evidence and trust the image; otherwise prefer the numbers for symmetry and proportions unless head tilt, rotation or expression explains the gap.\n${clientGeometryFacts(geometry)}` : 'No landmark measurements are available for this photo set; rely on visible evidence only and say so in the limitations.';
      const prompt = `Analyse this adult's face from the supplied photos. Views supplied: ${views.join(', ')}.
Return one entry for EACH of these 14 feature keys (exact keys), assessing:
${FEATURE_KEYS.map((k) => `- ${k}: ${FEATURE_BRIEF[k]}`).join('\n')}
For every feature give: score (1-10 or null), confidence, 1-4 pieces of visible evidence, a direct specific summary, up to 3 concrete recommendations, whether the trait is changeable / partly-changeable / largely-genetic with the realistic degree of change achievable, and the evidence level (strong | moderate | weak | aesthetic-opinion).
Also give: a headline, an honest overall assessment (direct, evidence-linked, no flattery, no cruelty), the 1-3 strongest and weakest feature keys, limitations of single-photo analysis, and up to 12 annotations (normalised 0-1 coordinates relative to the named view) marking where you looked.
${facts}
${b.notes ? userData('user_note', b.notes) : ''}`;
      job.progress(0.15, 'Analysing (3 independent passes)');
      const result = await ai.vision({ system: systemPrompt('You are a rigorous, honest facial-aesthetics analyst for a personal improvement product. You describe what is visible and measurable and what can realistically change. You are blunt but never demeaning.', locale), prompt, images, schema: FaceAnalysisAi, schemaName: 'face_analysis', samples: 3, locale });
      job.progress(0.8, 'Aggregating');
      const clean = result.samples.map((s) => redact(s));
      const safetyNotes = [...new Set(clean.flatMap((c) => c.violations.map((v) => `Removed unsafe or inappropriate wording (${v.rule}).`)))];
      const samples = clean.map((c) => c.value);
      const geoNotes: Partial<Record<FeatureKey, string>> = geometry
        ? { symmetry: `Measured symmetry deviation ${geometry.symmetryDeviationPct}% (head roll ${geometry.rollDeg} deg).`, proportions: `Measured thirds ${Math.round(geometry.thirds.upper * 100)}/${Math.round(geometry.thirds.middle * 100)}/${Math.round(geometry.thirds.lower * 100)} %.`, eyes: `Measured canthal tilt L ${geometry.canthalTiltDegLeft} deg / R ${geometry.canthalTiltDegRight} deg; eye spacing ratio ${geometry.eyeSpacingRatio}.`, jawline: `Measured jaw-to-cheek width ratio ${geometry.jawToCheekRatio}.`, structure: `Measured FWHR ${geometry.fwhr}.` }
        : {};
      const features: StoredFeature[] = aggregateFeatures(samples, geoNotes);
      const { score, uncertainty } = overall(features);
      const rank = rankFeatures(features);
      const first = samples[0]!;
      const prevRow = ctx.db.prepare('SELECT id, version, photo_ids_json, result_json FROM analyses WHERE user_id=? ORDER BY version DESC LIMIT 1').get(u.id) as { id: string; version: number; photo_ids_json: string; result_json: string } | undefined;
      let comparison: StoredAnalysis['comparison'] = null;
      if (prevRow) {
        const prev = JSON.parse(prevRow.result_json) as StoredAnalysis;
        const prevFront = ctx.photos.tryRow(u.id, prev.photoIds.front);
        const pair = prevFront ? assessPair(j<Comparability>(prevFront.comparability_json, nullComp()), j<Comparability>(front.comparability_json, nullComp())) : { comparable: false, score: 0, reasons: ['The earlier photo is no longer available.'] };
        const deltas = compareFeatures(features, prev.features, pair.comparable);
        const likely = deltas.filter((d) => d.verdict === 'likely-change');
        const noise = deltas.filter((d) => d.verdict === 'within-noise').length;
        comparison = { previousId: prev.id, previousVersion: prev.version, comparable: pair.comparable, reasons: pair.reasons, deltas, summary: !pair.comparable ? 'These photo sets are not comparable (see reasons), so score changes are not reported.' : likely.length ? `${likely.length} feature(s) moved beyond measurement noise; ${noise} stayed within noise.` : 'No change exceeds the measurement noise. Differences are most likely photo variation.' };
      }
      const id = randomUUID();
      const version = (prevRow?.version ?? 0) + 1;
      const stored: StoredAnalysis = {
        id, version, createdAt: now(), locale, photoIds: { front: front.id, ...(side ? { side: side.id } : {}), ...(quarter ? { threeQuarter: quarter.id } : {}) },
        headline: first.headline, overall: first.overall, overallScore: score, overallUncertainty: uncertainty, scoresHidden: false, features,
        strongest: rank.strongest, weakest: rank.weakest, limitations: [...new Set(samples.flatMap((s) => s.limitations))].slice(0, 6), annotations: first.annotations, geometry,
        ensemble: { samples: result.samples.length, provider: result.provider, model: result.model, mock: ctx.ai.info.mock, repaired: result.repaired }, comparison, safetyNotes,
      };
      ctx.db.prepare('INSERT INTO analyses(id,user_id,version,locale,photo_ids_json,result_json,created_at) VALUES (?,?,?,?,?,?,?)').run(id, u.id, version, locale, JSON.stringify(stored.photoIds), JSON.stringify(stored), stored.createdAt);
      if (score != null) ctx.db.prepare('INSERT INTO progress_metrics(user_id,kind,value,at,source) VALUES (?,?,?,?,?)').run(u.id, 'analysis_overall', score, stored.createdAt, 'analysis');
      audit(ctx.db, u.id, 'analysis', { id, version, samples: result.samples.length }, req.ip);
      return { analysisId: id };
    });
    res.status(202).json({ jobId, distress: distress.distress, resources: distress.resources });
  }));

  return r;
}

const nullComp = (): Comparability => ({ yaw: null, pitch: null, faceRatio: null, luma: 120, lumaBalance: 0, expression: null, filterSuspected: false, pose: null, faceBox: null });
