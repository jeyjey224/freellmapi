import sharp from 'sharp';
import type { Comparability, QualityIssue, QualityReport } from '../../shared/common.js';
import type { PhotoPrecheck } from '../../shared/schemas-photo.js';
import type { Pose } from '../../shared/common.js';

export interface DeterministicStats {
  width: number;
  height: number;
  laplacianVariance: number;
  mean: number;
  clippedLow: number;
  clippedHigh: number;
  contrast: number;
  lumaBalance: number;
}

export const MIN_SHORT_EDGE = { face: 600, body: 700, garment: 320, progress: 600 } as const;
export const BLUR_MIN = 45; // Laplacian variance on a 640px-wide grayscale; below this we call it blurry

/** Deterministic photo statistics: resolution, blur (Laplacian variance), exposure histogram, left/right lighting balance. */
export async function measure(buf: Buffer, originalSize?: { width: number; height: number }): Promise<DeterministicStats> {
  const base = sharp(buf).rotate();
  const meta = await base.metadata();
  const oriented = meta.orientation && meta.orientation >= 5;
  const width = originalSize?.width ?? (oriented ? (meta.height ?? 0) : (meta.width ?? 0));
  const height = originalSize?.height ?? (oriented ? (meta.width ?? 0) : (meta.height ?? 0));
  const { data, info } = await base.clone().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  let sum = 0, low = 0, high = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i]!;
    sum += v;
    if (v < 8) low++;
    if (v > 247) high++;
  }
  const n = data.length || 1;
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < data.length; i++) varSum += (data[i]! - mean) ** 2;
  const contrast = Math.sqrt(varSum / n);
  // Laplacian variance (4-neighbour kernel)
  let lsum = 0, lsq = 0, lc = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const l = 4 * data[i]! - data[i - 1]! - data[i + 1]! - data[i - w]! - data[i + w]!;
    lsum += l; lsq += l * l; lc++;
  }
  const lmean = lsum / (lc || 1);
  const laplacianVariance = lsq / (lc || 1) - lmean * lmean;
  let left = 0, right = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) (x < w / 2 ? (left += data[y * w + x]!) : (right += data[y * w + x]!));
  const lumaBalance = (left - right) / ((left + right) || 1);
  return { width, height, laplacianVariance, mean, clippedLow: low / n, clippedHigh: high / n, contrast, lumaBalance };
}

export interface GateInput {
  kind: 'face' | 'body' | 'garment' | 'progress';
  expectedPose?: Pose;
  stats: DeterministicStats;
  precheck?: PhotoPrecheck | null;
  visionSkippedReason?: string;
}

const issue = (code: string, severity: QualityIssue['severity'], message: string, guidance: string): QualityIssue => ({ code, severity, message, guidance });

/** Applies the quality gate; returns specific retake guidance for each problem. */
export function evaluateQuality(input: GateInput): { report: QualityReport; comparability: Comparability } {
  const { stats: s, precheck: p, kind } = input;
  const issues: QualityIssue[] = [];
  const minEdge = MIN_SHORT_EDGE[kind];
  const resOk = Math.min(s.width, s.height) >= minEdge;
  if (!resOk) issues.push(issue('low_resolution', 'block', `The photo is only ${s.width}×${s.height}px.`, `Use a photo with at least ${minEdge}px on the short side. Avoid screenshots and heavily compressed chat copies.`));
  const blurOk = s.laplacianVariance >= BLUR_MIN;
  if (!blurOk) issues.push(issue('blurry', 'block', 'The photo looks out of focus or motion-blurred.', 'Tap to focus on your eyes, hold the phone steady or prop it up, and clean the lens.'));
  const exposureOk = s.clippedLow < 0.35 && s.clippedHigh < 0.25 && s.mean > 38 && s.mean < 218 && s.contrast > 14;
  if (s.mean <= 38 || s.clippedLow >= 0.35) issues.push(issue('underexposed', 'block', 'The photo is too dark to read skin and structure.', 'Face a window or soft lamp so light falls evenly on your face. Avoid backlight.'));
  else if (s.mean >= 218 || s.clippedHigh >= 0.25) issues.push(issue('overexposed', 'block', 'The photo is overexposed; highlights have clipped.', 'Move away from direct sun or flash and use soft, even light.'));
  else if (s.contrast <= 14) issues.push(issue('flat', 'warn', 'The photo has very low contrast.', 'Use brighter, directional but soft light so features show some shading.'));
  if (Math.abs(s.lumaBalance) > 0.22) issues.push(issue('uneven_light', 'warn', 'Lighting is much stronger on one side.', 'Face the light source so both sides of the face are lit evenly. Uneven light distorts symmetry readings.'));

  let faceOcc: { ratio: number; ok: boolean } | undefined;
  let vision: QualityReport['vision'] = 'skipped';
  let visionNote = input.visionSkippedReason;
  let comp: Comparability = { yaw: null, pitch: null, faceRatio: null, luma: s.mean, lumaBalance: s.lumaBalance, expression: null, filterSuspected: false, pose: null, faceBox: null };
  if (p) {
    vision = 'passed';
    visionNote = p.notes;
    comp = { yaw: p.yawDegreesEstimate, pitch: p.pitchDegreesEstimate, faceRatio: p.faceBox ? p.faceBox.h : null, luma: s.mean, lumaBalance: s.lumaBalance, expression: p.expression, filterSuspected: p.beautyFilterSuspected, pose: p.pose, faceBox: p.faceBox };
    if (kind === 'face' || kind === 'progress') {
      if (!p.faceDetected || p.facesCount === 0) issues.push(issue('no_face', 'block', 'No face was found in this photo.', 'Frame your head and shoulders, look at the camera, and keep the whole face inside the frame.'));
      else if (p.facesCount > 1) issues.push(issue('multiple_faces', 'block', 'More than one face is visible.', 'Retake alone against a plain background so the right face is analysed.'));
      if (p.faceBox) {
        const ratio = p.faceBox.h;
        faceOcc = { ratio, ok: ratio >= 0.22 && ratio <= 0.9 };
        if (ratio < 0.22) issues.push(issue('face_too_small', 'block', 'Your face fills too little of the frame.', 'Move closer or crop in: the face should span roughly 35–60% of the photo height.'));
        else if (ratio > 0.9) issues.push(issue('face_too_large', 'warn', 'The face is cropped very tightly.', 'Step back slightly so the full head including hairline and chin is visible.'));
      }
      if (p.occlusions.some((o) => o === 'hat')) issues.push(issue('hat', 'block', 'A hat covers the hairline.', 'Remove headwear so hairline and hair density can be assessed.'));
      if (p.occlusions.includes('glasses')) issues.push(issue('glasses', 'warn', 'Glasses hide the eye area.', 'Take them off for this photo: frames distort eye-shape and brow readings.'));
      if (p.occlusions.includes('hair-over-face')) issues.push(issue('hair_occlusion', 'warn', 'Hair covers part of the forehead or face.', 'Sweep hair back so the hairline, forehead and ears are visible.'));
      if (p.occlusions.includes('hand') || p.occlusions.includes('mask')) issues.push(issue('occluded', 'block', 'Something covers part of the face.', 'Keep hands and masks away from the face.'));
      if (p.occlusions.includes('harsh-shadow') || p.lighting === 'harsh-side' || p.lighting === 'backlit') issues.push(issue('harsh_light', 'warn', 'Harsh shadows or backlight hide detail.', 'Use soft frontal light, for example facing a window on an overcast day.'));
      if (p.expression !== 'neutral' && kind === 'face') issues.push(issue('expression', 'warn', 'The expression is not neutral.', 'Relax the face with lips closed. Smiles change cheek, eye and jaw geometry.'));
      if (p.beautyFilterSuspected) issues.push(issue('filter', 'block', 'This photo looks beauty-filtered or heavily retouched.', `Turn off beauty/AR filters and portrait smoothing in the camera app. ${p.filterEvidence}`.trim()));
      const exp = input.expectedPose;
      if (exp && kind === 'face') {
        const profile = (x: string) => x.includes('profile');
        const quarter = (x: string) => x.includes('three-quarter');
        if (p.pose === 'none') { /* handled by no_face */ }
        else if ((exp === 'front' && (profile(p.pose) || quarter(p.pose))) || (profile(exp) && !profile(p.pose)) || (quarter(exp) && p.pose === 'front')) {
          const hard = (exp === 'front') !== (p.pose === 'front') && (profile(exp) || profile(p.pose));
          issues.push(issue('wrong_pose', hard ? 'block' : 'warn', `This looks like a ${p.pose.replace(/-/g, ' ')} photo, but a ${exp.replace(/-/g, ' ')} was requested.`, exp === 'front' ? 'Look straight into the lens with the chin level.' : profile(exp) ? 'Turn your head fully sideways (90°) and keep the chin level.' : 'Turn your head about 45° from the camera and keep the chin level.'));
        }
        if (exp === 'front' && Math.abs(p.pitchDegreesEstimate) > 12) issues.push(issue('head_tilt', 'warn', 'The head is tilted up or down.', 'Hold the camera at eye level and keep the chin parallel to the floor.'));
      }
    } else if (kind === 'body') {
      if (!p.personBox) issues.push(issue('no_person', 'block', 'No full body was found in this photo.', 'Stand 2–3 m from the camera, head to feet in frame, arms slightly away from the body.'));
      else if (p.personBox.h < 0.6) issues.push(issue('body_too_small', 'block', 'The body fills too little of the frame.', 'Step closer or crop so the person covers at least 70% of the photo height, feet included.'));
      if (p.beautyFilterSuspected) issues.push(issue('filter', 'block', 'This photo looks filtered or reshaped.', 'Disable body-reshaping and beauty filters.'));
    }
  } else if (kind === 'face' || kind === 'body' || kind === 'progress') {
    issues.push(issue('vision_unchecked', 'warn', 'Pose, expression and filters could not be verified (AI not available).', 'Photos are stored; analysis stays locked until the AI provider is configured.'));
  }
  const accepted = !issues.some((i) => i.severity === 'block');
  return {
    report: { accepted, checks: { resolution: { width: s.width, height: s.height, ok: resOk }, blur: { laplacianVariance: Math.round(s.laplacianVariance * 10) / 10, ok: blurOk }, exposure: { mean: Math.round(s.mean), clippedLow: round(s.clippedLow), clippedHigh: round(s.clippedHigh), contrast: Math.round(s.contrast), ok: exposureOk }, ...(faceOcc ? { faceOccupancy: faceOcc } : {}) }, vision, ...(visionNote ? { visionNote } : {}), issues },
    comparability: comp,
  };
}
const round = (n: number) => Math.round(n * 1000) / 1000;

export interface PairAssessment {
  comparable: boolean;
  score: number;
  reasons: string[];
}

/** Whether two photos can be compared fairly. Pure + deterministic. */
export function assessPair(a: Comparability, b: Comparability): PairAssessment {
  const reasons: string[] = [];
  let score = 100;
  if (a.yaw != null && b.yaw != null) {
    const d = Math.abs(a.yaw - b.yaw);
    if (d > 8) { score -= Math.min(45, d * 2.4); reasons.push(`Head turn differs by about ${Math.round(d)}°.`); }
  }
  if (a.pitch != null && b.pitch != null) {
    const d = Math.abs(a.pitch - b.pitch);
    if (d > 7) { score -= Math.min(20, d * 2); reasons.push(`Camera pitch differs by about ${Math.round(d)}°.`); }
  }
  if (a.faceRatio && b.faceRatio) {
    const d = Math.abs(a.faceRatio - b.faceRatio) / Math.max(a.faceRatio, b.faceRatio);
    if (d > 0.18) { score -= Math.min(25, d * 80); reasons.push('Camera distance differs, which changes perspective.'); }
  }
  const ld = Math.abs(a.luma - b.luma);
  if (ld > 35) { score -= Math.min(20, ld / 2); reasons.push('Overall lighting brightness differs a lot.'); }
  if (Math.abs(a.lumaBalance - b.lumaBalance) > 0.25) { score -= 10; reasons.push('Light direction differs between the photos.'); }
  if (a.expression && b.expression && a.expression !== b.expression) { score -= 12; reasons.push('Expression differs.'); }
  if (a.filterSuspected || b.filterSuspected) { score -= 40; reasons.push('One photo looks filtered.'); }
  score = Math.max(0, Math.round(score));
  return { comparable: score >= 70, score, reasons };
}
