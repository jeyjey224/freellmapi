import sharp from 'sharp';
import type { AiGateway, ImageInput } from '../ai/types.js';
import { AiError } from '../ai/types.js';
import { systemPrompt, userData } from '../ai/prompts.js';
import { redact } from '../ai/safety.js';
import type { Locale, NormBox } from '../../shared/common.js';
import { PersonLayout } from '../../shared/schemas-photo.js';
import { HairVerdictAi, TryOnVerdictAi } from '../../shared/schemas-style.js';
import { editMask, measureSimilarity, normalizeResult, restoreProtected, type ProtectSpec, type SimilarityReport } from './identityLock.js';

export const MAX_ATTEMPTS = 3;

export interface Garment {
  id: string;
  category: string;
  name: string;
  image: ImageInput;
}

export const IDENTITY_RULES = `PRESERVE EXACTLY: the person's face, facial features, expression, hair, skin tone, body shape and proportions, pose, hands, background, lighting, camera framing and image size.
NEVER slim, bulk, reshape, retouch, smooth skin, de-age, beautify, change expression, or alter the body in any way. Do not add accessories that were not requested.`;

export function tryOnPrompt(garments: Garment[], retryHint?: string): string {
  return `Edit the FIRST image (a full-body photo of a real person). Dress the person in the garments shown in the following reference images, in this order: ${garments.map((g, i) => `Garment ${i + 1} (${g.category}): ${userData('garment', g.name, 60)}`).join('; ')}.
Use each garment EXACTLY as shown: same colour, pattern, cut, fabric look and details. Replace only the clothing of the matching categories; leave every other item of clothing as it is.
${IDENTITY_RULES}
The result must be a single photorealistic photo that looks like the same person, in the same place, simply wearing these garments.${retryHint ? `\nA previous attempt failed verification: ${retryHint} Fix exactly that.` : ''}`;
}

export function hairPrompt(styleName: string, description: string, retryHint?: string): string {
  return `Edit this portrait photo. Change ONLY the hairstyle to: ${styleName} (${description}). Keep the person's hair colour and natural texture unless the style requires otherwise.
${IDENTITY_RULES} The face, skin, eyebrows, ears position, neck, clothing and background stay pixel-faithful.${retryHint ? `\nA previous attempt failed verification: ${retryHint} Fix exactly that.` : ''}`;
}

/** Person layout from the vision model, with deterministic fallbacks from the earlier photo pre-check. */
export async function personLayout(ai: AiGateway, photo: ImageInput, fallback: { personBox?: NormBox | null; faceBox?: NormBox | null }, locale: Locale): Promise<PersonLayout> {
  try {
    const r = await ai.vision({
      system: systemPrompt('You locate body regions in a full-body photo for an image-editing pipeline. You never judge appearance.', locale),
      prompt: 'Return normalised boxes (0-1 of width/height, x,y = top-left) for: the whole person, the head including hair, the torso including upper arms, the legs from waist to ankle, and the feet. Also a coarse neutral body-type label and whether clothing is visible.',
      images: [photo], schema: PersonLayout, schemaName: 'person_layout', locale, samples: 1, temperature: 0,
    });
    return r.data;
  } catch (e) {
    if (e instanceof AiError && ['not_configured', 'rate_limited', 'budget_exceeded'].includes(e.code)) throw e;
    const p = fallback.personBox ?? { x: 0.25, y: 0.03, w: 0.5, h: 0.94 };
    const head = fallback.faceBox ?? { x: p.x + p.w * 0.3, y: p.y, w: p.w * 0.4, h: p.h * 0.15 };
    return { personBox: p, headBox: head, torsoBox: { x: p.x, y: p.y + p.h * 0.17, w: p.w, h: p.h * 0.38 }, legsBox: { x: p.x + p.w * 0.1, y: p.y + p.h * 0.55, w: p.w * 0.8, h: p.h * 0.38 }, feetBox: { x: p.x, y: p.y + p.h * 0.92, w: p.w, h: p.h * 0.08 }, bodyType: 'not_assessable', clothingVisible: true };
  }
}

export function protectSpecFor(layout: PersonLayout, categories: string[]): ProtectSpec {
  const editable: NormBox[] = [];
  if (categories.some((c) => ['tshirt', 'shirt', 'jacket', 'accessory'].includes(c))) editable.push(layout.torsoBox);
  if (categories.some((c) => ['pants', 'shorts'].includes(c))) editable.push(layout.legsBox);
  if (categories.includes('shoes')) editable.push(layout.feetBox);
  return { head: layout.headBox, person: layout.personBox, editable };
}

export interface AttemptReport {
  attempt: number;
  similarity: SimilarityReport;
  verdict: TryOnVerdictAi | null;
  passed: boolean;
  critical: boolean;
  reasons: string[];
}

export interface TryOnOutcome {
  status: 'verified' | 'warning' | 'withheld';
  image: Buffer | null;
  attempts: AttemptReport[];
  final: AttemptReport;
  warning: string | null;
}

async function verify(ai: AiGateway, before: ImageInput, after: ImageInput, garments: Garment[], locale: Locale): Promise<TryOnVerdictAi> {
  const r = await ai.vision({
    system: systemPrompt('You are a strict verification inspector for a virtual try-on system. You compare a BEFORE photo with an AFTER photo and report only observable facts. Be sceptical: any change to face, hair, skin tone, body shape or background counts as a failure.', locale),
    prompt: `Image 1 is BEFORE, image 2 is AFTER, the remaining images are the garment references (${garments.map((g, i) => `Garment ${i + 1} (${g.category})`).join(', ')}).
Judge: identityPreserved (same face, hair, skin tone, expression), bodyUnaltered (same body shape, width, height and pose; nothing slimmed, bulked or reshaped), garmentFidelity (the person wears these exact garments: colour, pattern, cut), backgroundPreserved. For each give ok, confidence 0-1 and a one-sentence reason citing what you see.`,
    images: [{ ...before, label: 'BEFORE' }, { ...after, label: 'AFTER' }, ...garments.map((g, i) => ({ ...g.image, label: `Garment ${i + 1} (${g.category})` }))],
    schema: TryOnVerdictAi, schemaName: 'tryon_verdict', locale, samples: 1, temperature: 0, noCache: true,
  });
  return r.data;
}

export async function runTryOn(args: {
  ai: AiGateway;
  base: Buffer; // hardened original (jpeg)
  garments: Garment[];
  layout: PersonLayout;
  locale: Locale;
  openAiStyleMask: boolean;
  onProgress?: (p: number, stage: string) => void;
}): Promise<TryOnOutcome> {
  const { ai, base, garments, layout, locale } = args;
  const spec = protectSpecFor(layout, garments.map((g) => g.category));
  const meta = await sharp(base).metadata();
  const W = meta.width ?? 1, H = meta.height ?? 1;
  const baseInput: ImageInput = { data: await sharp(base).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), mime: 'image/jpeg', label: 'PERSON (base photo)' };
  const attempts: AttemptReport[] = [];
  let hint: string | undefined;
  let best: { image: Buffer; report: AttemptReport } | null = null;
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    args.onProgress?.(0.1 + (i - 1) * 0.28, `Generating preview (attempt ${i}/${MAX_ATTEMPTS})`);
    const raw = await ai.imageEdit({
      base: baseInput,
      references: garments.map((g, k) => ({ ...g.image, label: `Garment ${k + 1} (${g.category})` })),
      prompt: tryOnPrompt(garments, hint),
      ...(args.openAiStyleMask && spec.editable?.length ? { mask: { data: await editMask(W, H, spec.editable), mime: 'image/png' } } : {}),
    });
    args.onProgress?.(0.1 + (i - 1) * 0.28 + 0.1, 'Restoring protected regions');
    const restored = await restoreProtected(base, raw.data, spec);
    const finalJpeg = await normalizeResult(restored.image, W, H);
    const similarity = await measureSimilarity(base, finalJpeg, spec, raw.data);
    args.onProgress?.(0.1 + (i - 1) * 0.28 + 0.16, 'Verifying identity');
    const afterInput: ImageInput = { data: await sharp(finalJpeg).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), mime: 'image/jpeg' };
    let verdict: TryOnVerdictAi | null = null;
    try {
      verdict = redact(await verify(ai, baseInput, afterInput, garments, locale)).value;
    } catch (e) {
      if (e instanceof AiError && ['rate_limited', 'budget_exceeded', 'not_configured'].includes(e.code)) throw e;
    }
    const reasons = [...similarity.reasons];
    let critical = !similarity.passed;
    if (!verdict) reasons.push('The AI verification step could not run, so the result is unverified.');
    else {
      if (!verdict.identityPreserved.ok) { reasons.push(`Identity check: ${verdict.identityPreserved.reason}`); critical = true; }
      if (!verdict.bodyUnaltered.ok) { reasons.push(`Body check: ${verdict.bodyUnaltered.reason}`); critical = true; }
      if (!verdict.backgroundPreserved.ok) reasons.push(`Background: ${verdict.backgroundPreserved.reason}`);
      if (!verdict.garmentFidelity.ok) reasons.push(`Garment fidelity: ${verdict.garmentFidelity.reason}`);
    }
    const passed = reasons.length === 0 && verdict != null;
    const report: AttemptReport = { attempt: i, similarity, verdict, passed, critical, reasons };
    attempts.push(report);
    if (!best || (!report.critical && best.report.critical) || (report.critical === best.report.critical && report.reasons.length <= best.report.reasons.length)) best = { image: finalJpeg, report };
    if (passed) return { status: 'verified', image: finalJpeg, attempts, final: report, warning: null };
    hint = reasons.slice(0, 3).join(' ');
  }
  const b = best!;
  if (b.report.critical) return { status: 'withheld', image: null, attempts, final: b.report, warning: `Preview withheld: it did not pass identity verification after ${MAX_ATTEMPTS} attempts. ${b.report.reasons.slice(0, 2).join(' ')}` };
  return { status: 'warning', image: b.image, attempts, final: b.report, warning: `Shown with a warning: ${b.report.reasons.slice(0, 2).join(' ') || 'the result could not be fully verified.'}` };
}

export interface HairOutcome {
  status: 'verified' | 'warning' | 'withheld';
  image: Buffer | null;
  similarity: SimilarityReport;
  verdict: HairVerdictAi | null;
  attempts: number;
  warning: string | null;
}

export async function runHairPreview(args: { ai: AiGateway; base: Buffer; face: NormBox; styleName: string; description: string; locale: Locale }): Promise<HairOutcome> {
  const { ai, base, face, locale } = args;
  const meta = await sharp(base).metadata();
  const W = meta.width ?? 1, H = meta.height ?? 1;
  // Protect the face from brow to chin; hair above the brow line may change.
  const spec: ProtectSpec = { head: { x: face.x, y: face.y + face.h * 0.22, w: face.w, h: face.h * 0.78 } };
  const baseInput: ImageInput = { data: await sharp(base).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), mime: 'image/jpeg', label: 'PERSON' };
  let hint: string | undefined;
  let last: HairOutcome | null = null;
  for (let i = 1; i <= 2; i++) {
    const raw = await ai.imageEdit({ base: baseInput, prompt: hairPrompt(args.styleName, args.description, hint) });
    const restored = await restoreProtected(base, raw.data, spec);
    const finalJpeg = await normalizeResult(restored.image, W, H);
    const similarity = await measureSimilarity(base, finalJpeg, spec, raw.data);
    let verdict: HairVerdictAi | null = null;
    try {
      verdict = redact((await ai.vision({
        system: systemPrompt('You are a strict verification inspector comparing a BEFORE and AFTER portrait. Only the hairstyle may differ.', locale),
        prompt: `Image 1 is BEFORE, image 2 is AFTER. The AFTER should show the hairstyle "${args.styleName}" and nothing else changed. Judge identityPreserved (same face, skin, brows, expression) and styleMatches. Give ok, confidence 0-1 and a one-sentence reason.`,
        images: [baseInput, { data: await sharp(finalJpeg).resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), mime: 'image/jpeg' }],
        schema: HairVerdictAi, schemaName: 'hair_verdict', locale, samples: 1, temperature: 0, noCache: true,
      })).data).value;
    } catch (e) {
      if (e instanceof AiError && ['rate_limited', 'budget_exceeded', 'not_configured'].includes(e.code)) throw e;
      console.warn('[hair-preview] identity verdict unavailable:', e instanceof AiError ? `${e.code}: ${e.message}` : String(e));
    }
    const idOk = similarity.passed && (verdict?.identityPreserved.ok ?? false);
    const ok = idOk && (verdict?.styleMatches.ok ?? false);
    last = { status: ok ? 'verified' : idOk ? 'warning' : 'withheld', image: idOk ? finalJpeg : null, similarity, verdict, attempts: i, warning: ok ? null : idOk ? 'The result may not match the requested style exactly.' : 'Preview withheld: the face did not pass identity verification.' };
    if (ok) return last;
    hint = [...similarity.reasons, verdict && !verdict.identityPreserved.ok ? verdict.identityPreserved.reason : ''].filter(Boolean).join(' ');
  }
  return last!;
}
