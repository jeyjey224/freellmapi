export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0x808080;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export const rgbToHex = ({ r, g, b }: Rgb): string => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? ((G - B) / d + (G < B ? 6 : 0)) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: h * 60, s, l };
}
export const hexToHsl = (hex: string): Hsl => rgbToHsl(hexToRgb(hex));

export const hueDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Neutral anchors: blacks, whites, greys, navy-ish darks and low-saturation earth tones. */
export function isNeutral(c: Hsl): boolean {
  return c.s < 0.14 || c.l < 0.1 || c.l > 0.92 || (c.s < 0.28 && (c.l < 0.2 || c.l > 0.82)) || (c.h >= 20 && c.h <= 50 && c.s < 0.32);
}

const NAMES: [string, string][] = [
  ['black', '#111111'], ['charcoal', '#36393e'], ['grey', '#808285'], ['silver', '#b8bbc0'], ['white', '#f5f5f2'], ['cream', '#efe6d2'], ['beige', '#d6c6a8'], ['sand', '#c8b48a'], ['camel', '#b58a54'], ['tan', '#a47e56'],
  ['brown', '#5e4330'], ['chocolate', '#3b2a20'], ['burgundy', '#5a1f2b'], ['maroon', '#7a2230'], ['red', '#b32b2b'], ['rust', '#a14a2a'], ['orange', '#d9752b'], ['mustard', '#c99a2e'], ['yellow', '#e3c842'], ['olive', '#6b6b3a'],
  ['khaki', '#9a9068'], ['green', '#3f8a4a'], ['forest', '#254a33'], ['teal', '#1f6f73'], ['navy', '#1c2a47'], ['blue', '#2e5fa8'], ['sky blue', '#8db6dd'], ['denim', '#43607f'], ['indigo', '#2f2f6b'], ['purple', '#5d3a7a'],
  ['lavender', '#a79bc9'], ['pink', '#d98ba3'], ['blush', '#e6bfb5'], ['taupe', '#8b7e74'], ['stone', '#b9b2a4'],
];
const NAMED = NAMES.map(([n, h]) => ({ n, rgb: hexToRgb(h) }));

export function nearestColorName(hex: string): string {
  const c = hexToRgb(hex);
  let best = NAMED[0]!, bd = Infinity;
  for (const n of NAMED) {
    // weighted RGB distance (redmean) approximates perceptual difference well enough for naming
    const rm = (c.r + n.rgb.r) / 2;
    const d = (2 + rm / 256) * (c.r - n.rgb.r) ** 2 + 4 * (c.g - n.rgb.g) ** 2 + (2 + (255 - rm) / 256) * (c.b - n.rgb.b) ** 2;
    if (d < bd) { bd = d; best = n; }
  }
  return best.n;
}

export interface Swatch { hex: string; name: string; share: number }

/** Dominant colours from RGBA pixels (alpha < 128 ignored): 4-bit quantisation, greedy merge, top 3 above 8%. */
export function dominantColors(rgba: Uint8Array | Buffer, count = 3): Swatch[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    bins.set(k, e);
    total++;
  }
  if (!total) return [{ hex: '#808080', name: 'grey', share: 1 }];
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  const clusters: { n: number; r: number; g: number; b: number }[] = [];
  for (const e of sorted) {
    const mean = { r: e.r / e.n, g: e.g / e.n, b: e.b / e.n };
    const hit = clusters.find((c) => Math.hypot(c.r / c.n - mean.r, c.g / c.n - mean.g, c.b / c.n - mean.b) < 52);
    if (hit) { hit.n += e.n; hit.r += e.r; hit.g += e.g; hit.b += e.b; }
    else clusters.push({ ...e });
  }
  return clusters
    .sort((a, b) => b.n - a.n)
    .filter((c, i) => i === 0 || c.n / total >= 0.08)
    .slice(0, count)
    .map((c) => {
      const hex = rgbToHex({ r: c.r / c.n, g: c.g / c.n, b: c.b / c.n });
      return { hex, name: nearestColorName(hex), share: Math.round((c.n / total) * 100) / 100 };
    });
}
