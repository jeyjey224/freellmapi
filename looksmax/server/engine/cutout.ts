import sharp from 'sharp';
import { dominantColors, type Swatch } from './color.js';

export interface CutoutResult {
  image: Buffer; // webp (alpha) or jpeg (crop-only)
  hasAlpha: boolean;
  mode: 'alpha' | 'crop-only';
  colors: Swatch[];
  foregroundFraction: number;
}

/**
 * Deterministic garment isolation (no AI): estimate the backdrop colour from the image border, flood-fill it away
 * from the edges, smooth the alpha, crop to the garment and measure dominant colours on garment pixels only.
 * Falls back to a plain crop when there is no clear backdrop.
 */
export async function makeCutout(input: Buffer): Promise<CutoutResult> {
  const { data, info } = await sharp(input).rotate().resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const at = (x: number, y: number) => (y * w + x) * 3;
  // border statistics
  const border: number[][] = [];
  for (let x = 0; x < w; x += 2) for (const y of [0, 1, 2, h - 1, h - 2, h - 3]) border.push([data[at(x, y)]!, data[at(x, y) + 1]!, data[at(x, y) + 2]!]);
  for (let y = 0; y < h; y += 2) for (const x of [0, 1, 2, w - 1, w - 2, w - 3]) border.push([data[at(x, y)]!, data[at(x, y) + 1]!, data[at(x, y) + 2]!]);
  const med = (i: number) => { const s = border.map((p) => p[i]!).sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
  const bg = [med(0), med(1), med(2)];
  const std = Math.sqrt(border.reduce((s, p) => s + ((p[0]! - bg[0]!) ** 2 + (p[1]! - bg[1]!) ** 2 + (p[2]! - bg[2]!) ** 2) / 3, 0) / border.length);
  const T = Math.min(78, Math.max(36, 30 + std * 2.6));
  const isBg = (i: number) => Math.hypot(data[i]! - bg[0]!, data[i + 1]! - bg[1]!, data[i + 2]! - bg[2]!) < T;
  const mask = new Uint8Array(w * h); // 1 = background
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const p = y * w + x;
    if (!mask[p] && isBg(p * 3)) { mask[p] = 1; stack.push(p); }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  let fg = 0, minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!mask[y * w + x]) { fg++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const frac = fg / (w * h);
  if (frac < 0.03 || frac > 0.88 || maxX <= minX || maxY <= minY) {
    const jpg = await sharp(input).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const { data: px } = await sharp(jpg).resize(160, 160, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { image: jpg, hasAlpha: false, mode: 'crop-only', colors: dominantColors(px), foregroundFraction: Math.round(frac * 100) / 100 };
  }
  const alpha = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = mask[i] ? 0 : 255;
  // toColourspace('b-w') matters: without it sharp widens the mask to three identical channels and joinChannel then reads garbage as alpha.
  const soft = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).blur(1.1).linear(1.6, -90).toColourspace('b-w').raw().toBuffer();
  const rgba = await sharp(data, { raw: { width: w, height: h, channels: 3 } }).joinChannel(soft, { raw: { width: w, height: h, channels: 1 } }).raw().toBuffer();
  const padX = Math.round((maxX - minX) * 0.05) + 4, padY = Math.round((maxY - minY) * 0.05) + 4;
  const left = Math.max(0, minX - padX), top = Math.max(0, minY - padY);
  const width = Math.min(w - left, maxX - minX + 1 + 2 * padX), height = Math.min(h - top, maxY - minY + 1 + 2 * padY);
  // colours from garment pixels only (erode a little to avoid edge fringe)
  const colors = dominantColors(rgba);
  const image = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).extract({ left, top, width, height }).webp({ quality: 90, alphaQuality: 95 }).toBuffer();
  return { image, hasAlpha: true, mode: 'alpha', colors, foregroundFraction: Math.round(frac * 100) / 100 };
}
