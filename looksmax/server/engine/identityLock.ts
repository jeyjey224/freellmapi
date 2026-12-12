import sharp from 'sharp';
import type { NormBox } from '../../shared/common.js';
import { hamming, histDistance, phash, ssim, toGray, type Box } from './similarity.js';

/**
 * Identity lock (spec 3.7): the deterministic half. Given the original photo, an AI-edited result and the regions
 * that must not change, it (1) restores those regions pixel-for-pixel with a feathered mask, and
 * (2) measures how much the protected regions drifted (SSIM, histogram distance, perceptual hash).
 */
export interface ProtectSpec {
  /** Region that must stay identical (face and hair for try-on; the face for hairstyle previews). */
  head: NormBox;
  /** Whole-person box; everything outside (plus margin) is background and is restored too. */
  person?: NormBox | null;
  /** Boxes the model may change (used for the OpenAI-style edit mask). */
  editable?: NormBox[];
  /** Feather in pixels (relative to the longest edge). */
  featherPct?: number;
}

export interface SimilarityReport {
  headSsim: number;
  headHistDistance: number;
  headPhashDistance: number;
  backgroundSsim: number | null;
  /** Same metrics on the raw model output before restoration, to show how much the model drifted. */
  rawHeadSsim: number;
  passed: boolean;
  reasons: string[];
}

export const THRESHOLDS = { headSsim: 0.93, headHist: 0.12, headPhash: 10, backgroundSsim: 0.7, rawHeadSsimWarn: 0.8 };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const grow = (b: NormBox, mx: number, my: number): NormBox => {
  const x = clamp01(b.x - mx), y = clamp01(b.y - my);
  return { x, y, w: Math.min(1 - x, b.w + 2 * mx), h: Math.min(1 - y, b.h + 2 * my) };
};
const px = (b: NormBox, W: number, H: number) => {
  const left = Math.max(0, Math.min(W - 1, Math.round(b.x * W)));
  const top = Math.max(0, Math.min(H - 1, Math.round(b.y * H)));
  return { left, top, width: Math.max(2, Math.min(W - left, Math.round(b.w * W))), height: Math.max(2, Math.min(H - top, Math.round(b.h * H))) };
};

/** Resizes the edited image to the original's canvas so regions line up. */
export async function conform(original: Buffer, edited: Buffer): Promise<{ original: Buffer; edited: Buffer; w: number; h: number }> {
  const m = await sharp(original).rotate().metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  const o = await sharp(original).rotate().png().toBuffer();
  const e = await sharp(edited).rotate().resize(w, h, { fit: 'fill' }).png().toBuffer();
  return { original: o, edited: e, w, h };
}

async function featherMask(w: number, h: number, ellipse: boolean, feather: number): Promise<Buffer> {
  const inset = Math.round(feather * 1.2);
  const shape = ellipse ? `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.max(1, w / 2 - inset)}" ry="${Math.max(1, h / 2 - inset)}" fill="#fff"/>` : `<rect x="${inset}" y="${inset}" width="${Math.max(1, w - 2 * inset)}" height="${Math.max(1, h - 2 * inset)}" fill="#fff"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#000"/>${shape}</svg>`;
  return sharp(Buffer.from(svg)).blur(Math.max(0.5, feather / 2)).greyscale().png().toBuffer();
}

async function pasteRegion(base: Buffer, source: Buffer, box: NormBox, ellipse: boolean, feather: number, W: number, H: number): Promise<Buffer> {
  const r = px(box, W, H);
  const mask = await featherMask(r.width, r.height, ellipse, feather);
  const patch = await sharp(source).extract(r).ensureAlpha().joinChannel(mask).png().toBuffer();
  return sharp(base).composite([{ input: patch, left: r.left, top: r.top }]).png().toBuffer();
}

/** Restores protected regions from the original over the edited image. */
export async function restoreProtected(originalBuf: Buffer, editedBuf: Buffer, spec: ProtectSpec): Promise<{ image: Buffer; w: number; h: number }> {
  const { original, edited, w, h } = await conform(originalBuf, editedBuf);
  const feather = Math.max(3, Math.round(Math.max(w, h) * (spec.featherPct ?? 0.012)));
  let out = edited;
  if (spec.person) {
    // background = everything outside the (enlarged) person box: restore as four strips
    const p = grow(spec.person, 0.06, 0.03);
    const strips: NormBox[] = [{ x: 0, y: 0, w: p.x, h: 1 }, { x: p.x + p.w, y: 0, w: 1 - p.x - p.w, h: 1 }, { x: p.x, y: 0, w: p.w, h: p.y }, { x: p.x, y: p.y + p.h, w: p.w, h: 1 - p.y - p.h }];
    for (const s of strips) if (s.w * w > 3 && s.h * h > 3) out = await pasteRegion(out, original, s, false, 0, w, h);
  }
  out = await pasteRegion(out, original, grow(spec.head, spec.head.w * 0.12, spec.head.h * 0.08), true, feather, w, h);
  return { image: out, w, h };
}

const asBox = (b: NormBox): Box => ({ x: b.x, y: b.y, w: b.w, h: b.h });

/** Measures protected-region drift between original and a result. */
export async function measureSimilarity(originalBuf: Buffer, resultBuf: Buffer, spec: ProtectSpec, rawBuf?: Buffer): Promise<SimilarityReport> {
  const { original, edited: result } = await conform(originalBuf, resultBuf);
  const head = grow(spec.head, spec.head.w * 0.1, spec.head.h * 0.06);
  const S = { w: 128, h: 128 };
  const [a, b] = await Promise.all([toGray(original, S, asBox(head)), toGray(result, S, asBox(head))]);
  const headSsim = ssim(a, b);
  const headHist = histDistance(a, b);
  const [pa, pb] = await Promise.all([phash(original, asBox(head)), phash(result, asBox(head))]);
  const headPhash = hamming(pa, pb);
  let backgroundSsim: number | null = null;
  if (spec.person) {
    const [ga, gb] = await Promise.all([toGray(original, { w: 192, h: 192 }), toGray(result, { w: 192, h: 192 })]);
    const p = grow(spec.person, 0.06, 0.03);
    const mask = new Float32Array(192 * 192);
    for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
      const nx = x / 192, ny = y / 192;
      mask[y * 192 + x] = nx < p.x || nx > p.x + p.w || ny < p.y || ny > p.y + p.h ? 1 : 0;
    }
    backgroundSsim = ssim(ga, gb, mask);
  }
  let rawHeadSsim = headSsim;
  if (rawBuf) {
    const { edited: raw } = await conform(originalBuf, rawBuf);
    rawHeadSsim = ssim(a, await toGray(raw, S, asBox(head)));
  }
  const reasons: string[] = [];
  if (headSsim < THRESHOLDS.headSsim) reasons.push(`Face/hair region structural similarity ${headSsim.toFixed(2)} is below ${THRESHOLDS.headSsim}.`);
  if (headHist > THRESHOLDS.headHist) reasons.push(`Face/hair tone distribution shifted (distance ${headHist.toFixed(2)}).`);
  if (headPhash > THRESHOLDS.headPhash) reasons.push(`Face/hair perceptual hash differs by ${headPhash} bits.`);
  if (backgroundSsim != null && backgroundSsim < THRESHOLDS.backgroundSsim) reasons.push(`Background similarity ${backgroundSsim.toFixed(2)} is below ${THRESHOLDS.backgroundSsim}.`);
  return { headSsim: round(headSsim), headHistDistance: round(headHist), headPhashDistance: headPhash, backgroundSsim: backgroundSsim == null ? null : round(backgroundSsim), rawHeadSsim: round(rawHeadSsim), passed: reasons.length === 0, reasons };
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** OpenAI-style edit mask: transparent where the model may edit, opaque elsewhere. */
export async function editMask(w: number, h: number, editable: NormBox[]): Promise<Buffer> {
  const holes = editable.map((b) => { const r = px(b, w, h); return `<rect x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" fill="#000"/>`; }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><mask id="m"><rect width="100%" height="100%" fill="#fff"/>${holes}</mask></defs><rect width="100%" height="100%" fill="#000" mask="url(#m)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function normalizeResult(edited: Buffer, w: number, h: number): Promise<Buffer> {
  return sharp(edited).rotate().resize(w, h, { fit: 'fill' }).jpeg({ quality: 92 }).toBuffer();
}
