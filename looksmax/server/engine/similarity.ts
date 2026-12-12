import sharp from 'sharp';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GrayImage {
  data: Float32Array;
  w: number;
  h: number;
}

/** Decodes to grayscale float [0..255] at a fixed size (optionally cropping a normalised box first). */
export async function toGray(buf: Buffer, size: { w: number; h: number }, crop?: Box): Promise<GrayImage> {
  let p = sharp(buf).rotate();
  if (crop) {
    const m = await p.metadata();
    const W = m.width ?? 1;
    const H = m.height ?? 1;
    const left = Math.max(0, Math.min(W - 1, Math.round(crop.x * W)));
    const top = Math.max(0, Math.min(H - 1, Math.round(crop.y * H)));
    const width = Math.max(1, Math.min(W - left, Math.round(crop.w * W)));
    const height = Math.max(1, Math.min(H - top, Math.round(crop.h * H)));
    p = sharp(await p.toBuffer()).extract({ left, top, width, height });
  }
  const { data } = await p.resize(size.w, size.h, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const f = new Float32Array(size.w * size.h);
  for (let i = 0; i < f.length; i++) f[i] = data[i] ?? 0;
  return { data: f, w: size.w, h: size.h };
}

/** Block-wise SSIM (8x8 non-overlapping windows). 1 = identical. Optional per-pixel weight mask (0..1). */
export function ssim(a: GrayImage, b: GrayImage, mask?: Float32Array): number {
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const B = 8;
  let total = 0;
  let weight = 0;
  for (let by = 0; by + B <= a.h; by += B) {
    for (let bx = 0; bx + B <= a.w; bx += B) {
      let ma = 0, mb = 0, mw = 0;
      for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
        const i = (by + y) * a.w + bx + x;
        ma += a.data[i] ?? 0; mb += b.data[i] ?? 0; mw += mask ? (mask[i] ?? 0) : 1;
      }
      const w = mw / (B * B);
      if (w <= 0.01) continue;
      ma /= B * B; mb /= B * B;
      let va = 0, vb = 0, cov = 0;
      for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
        const i = (by + y) * a.w + bx + x;
        const da = (a.data[i] ?? 0) - ma, db = (b.data[i] ?? 0) - mb;
        va += da * da; vb += db * db; cov += da * db;
      }
      va /= B * B - 1; vb /= B * B - 1; cov /= B * B - 1;
      const s = ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      total += s * w;
      weight += w;
    }
  }
  return weight === 0 ? 1 : Math.max(-1, Math.min(1, total / weight));
}

/** Bhattacharyya distance between 32-bin luminance histograms. 0 = identical, 1 = disjoint. */
export function histDistance(a: GrayImage, b: GrayImage): number {
  const bins = 32;
  const ha = new Float64Array(bins), hb = new Float64Array(bins);
  for (const v of a.data) ha[Math.min(bins - 1, Math.floor(v / 8))]! += 1;
  for (const v of b.data) hb[Math.min(bins - 1, Math.floor(v / 8))]! += 1;
  const sa = a.data.length || 1, sb = b.data.length || 1;
  let bc = 0;
  for (let i = 0; i < bins; i++) bc += Math.sqrt((ha[i]! / sa) * (hb[i]! / sb));
  return Math.sqrt(Math.max(0, 1 - bc));
}

/** 64-bit perceptual hash (DCT of 32x32) returned as 16 hex chars. */
export async function phash(buf: Buffer, crop?: Box): Promise<string> {
  const g = await toGray(buf, { w: 32, h: 32 }, crop);
  return phashFromGray(g);
}

export function phashFromGray(g: GrayImage): string {
  const N = 32;
  const cosT: number[][] = Array.from({ length: 8 }, (_, u) => Array.from({ length: N }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N))));
  const coef: number[] = [];
  for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
    let s = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) s += (g.data[y * N + x] ?? 0) * cosT[u]![y]! * cosT[v]![x]!;
    coef.push(s);
  }
  const med = [...coef.slice(1)].sort((p, q) => p - q)[31] ?? 0;
  let bits = '';
  for (const c of coef) bits += c > med ? '1' : '0';
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}
