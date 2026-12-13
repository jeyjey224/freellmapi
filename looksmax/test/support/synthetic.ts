/**
 * Synthetic placeholder images (no real faces) for tests, seed:demo and the mock AI.
 * Everything is drawn from SVG primitives and grain so photos pass the sharpness gate.
 */
import sharp from 'sharp';

export type PortraitPose = 'front' | 'left-profile' | 'right-profile' | 'three-quarter-left' | 'three-quarter-right';

const SKIN = ['#e0b896', '#c99874', '#a8744f', '#8a5a3a', '#efcfb1', '#b88660'];
const HAIR = ['#1b1512', '#3a2a1e', '#5a4130', '#16161a', '#6b5a48', '#2a1d15'];

function prng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function grain(png: Buffer, w: number, h: number, sigma = 46): Promise<Buffer> {
  const noise = await sharp({ create: { width: w, height: h, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma } } }).png().toBuffer();
  return sharp(png).composite([{ input: noise, blend: 'soft-light' }]).jpeg({ quality: 92 }).toBuffer();
}

export async function portrait(seed = 1, pose: PortraitPose = 'front', size = { w: 960, h: 1200 }): Promise<Buffer> {
  const r = prng(seed * 7919);
  const skin = SKIN[seed % SKIN.length]!;
  const hair = HAIR[(seed >> 1) % HAIR.length]!;
  const { w, h } = size;
  const cx = w / 2 + (pose === 'three-quarter-left' ? -26 : pose === 'three-quarter-right' ? 26 : 0);
  const profile = pose.includes('profile');
  const dir = pose === 'left-profile' || pose === 'three-quarter-left' ? -1 : 1;
  const faceRx = profile ? 150 : 190;
  const bg1 = `hsl(${210 + Math.floor(r() * 30)},8%,${24 + Math.floor(r() * 6)}%)`;
  const eyeY = h * 0.4;
  const feat = profile
    ? `<path d="M ${cx + dir * 150} ${eyeY + 20} q ${dir * 40} 40 ${dir * 6} 78 q ${-dir * 20} 8 ${-dir * 34} 4" fill="${skin}" stroke="#00000033" stroke-width="3"/>
       <ellipse cx="${cx + dir * 70}" cy="${eyeY}" rx="22" ry="12" fill="#f4efe8"/><circle cx="${cx + dir * 78}" cy="${eyeY}" r="9" fill="#2b1d14"/>
       <path d="M ${cx + dir * 40} ${eyeY - 34} q ${dir * 40} -14 ${dir * 80} 0" stroke="${hair}" stroke-width="9" fill="none" stroke-linecap="round"/>
       <path d="M ${cx + dir * 100} ${eyeY + 128} q ${dir * 28} 10 ${dir * 6} 24" stroke="#7a3f3a" stroke-width="8" fill="none" stroke-linecap="round"/>`
    : `<ellipse cx="${cx - 74}" cy="${eyeY}" rx="30" ry="15" fill="#f4efe8"/><circle cx="${cx - 74}" cy="${eyeY}" r="11" fill="#2b1d14"/>
       <ellipse cx="${cx + 74}" cy="${eyeY}" rx="30" ry="15" fill="#f4efe8"/><circle cx="${cx + 74}" cy="${eyeY}" r="11" fill="#2b1d14"/>
       <path d="M ${cx - 112} ${eyeY - 40} q 38 -18 76 -2" stroke="${hair}" stroke-width="10" fill="none" stroke-linecap="round"/>
       <path d="M ${cx + 36} ${eyeY - 42} q 38 -16 76 2" stroke="${hair}" stroke-width="10" fill="none" stroke-linecap="round"/>
       <path d="M ${cx} ${eyeY + 6} q -16 58 6 78 q 14 6 28 -4" stroke="#00000040" stroke-width="5" fill="none"/>
       <path d="M ${cx - 52} ${eyeY + 150} q 52 28 104 0" stroke="#7a3f3a" stroke-width="9" fill="none" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><radialGradient id="g" cx="40%" cy="30%" r="90%"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="#101113"/></radialGradient>
    <radialGradient id="s" cx="38%" cy="32%" r="80%"><stop offset="0" stop-color="${skin}"/><stop offset="1" stop-color="${skin}" stop-opacity=".78"/></radialGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <path d="M ${cx - 330} ${h} q 20 -300 330 -300 q 310 0 330 300 z" fill="#2c3036"/>
    <rect x="${cx - 62}" y="${h * 0.58}" width="124" height="${h * 0.18}" rx="40" fill="${skin}"/>
    <ellipse cx="${cx}" cy="${h * 0.42}" rx="${faceRx}" ry="${h * 0.235}" fill="url(#s)"/>
    <path d="M ${cx - faceRx - 6} ${h * 0.36} q 0 -${h * 0.26} ${faceRx + 6} -${h * 0.26} q ${faceRx + 6} 0 ${faceRx + 6} ${h * 0.26} q -30 -${h * 0.1} -${faceRx + 6} -${h * 0.12} q -${faceRx - 20} 0 -${faceRx + 6} ${h * 0.12} z" fill="${hair}"/>
    ${feat}
  </svg>`;
  const base = await sharp(Buffer.from(svg)).png().toBuffer();
  return grain(base, w, h);
}

/**
 * Full-body figure. Layout constants are shared with the mock editor: torso y 0.23-0.55, legs 0.55-0.93.
 * `sigma` is the film grain. It must stay high enough for the blur gate (Laplacian variance >= 45; 24 gives about 150)
 * and low enough that the identity lock's head SSIM on the no-drift mock keeps a clear margin over its 0.93 threshold
 * (grain 40 measured 0.931-0.934, i.e. a coin flip around the threshold; 24 measures about 0.95).
 */
export const BODY_LAYOUT = { head: { x: 0.4, y: 0.04, w: 0.2, h: 0.14 }, torso: { x: 0.3, y: 0.2, w: 0.4, h: 0.35 }, legs: { x: 0.34, y: 0.55, w: 0.32, h: 0.38 }, person: { x: 0.28, y: 0.03, w: 0.44, h: 0.92 } };

export async function bodyPhoto(seed = 1, shirt = '#5b6b7a', pants = '#2c2f3a', size = { w: 800, h: 1400 }, sigma = 24): Promise<Buffer> {
  const { w, h } = size;
  const skin = SKIN[seed % SKIN.length]!;
  const hair = HAIR[(seed >> 1) % HAIR.length]!;
  const L = BODY_LAYOUT;
  const px = (v: number, d: number) => v * d;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3d44"/><stop offset="1" stop-color="#17181b"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#bg)"/><rect y="${h * 0.93}" width="${w}" height="${h * 0.07}" fill="#222428"/>
    <ellipse cx="${w / 2}" cy="${px(L.head.y + L.head.h / 2, h)}" rx="${px(L.head.w / 2, w) * 0.9}" ry="${px(L.head.h / 2, h)}" fill="${skin}"/>
    <path d="M ${w / 2 - px(L.head.w / 2, w) * 0.95} ${px(0.075, h)} q 0 -${h * 0.05} ${px(L.head.w / 2, w) * 0.95} -${h * 0.045} q ${px(L.head.w / 2, w) * 0.95} 0 ${px(L.head.w / 2, w) * 0.95} ${h * 0.05} q -${px(L.head.w / 2, w) * 0.9} -${h * 0.025} -${px(L.head.w, w) * 0.95} 0 z" fill="${hair}"/>
    <circle cx="${w / 2 - 22}" cy="${px(0.105, h)}" r="5" fill="#2b1d14"/><circle cx="${w / 2 + 22}" cy="${px(0.105, h)}" r="5" fill="#2b1d14"/>
    <path d="M ${w / 2 - 20} ${px(0.135, h)} q 20 10 40 0" stroke="#7a3f3a" stroke-width="4" fill="none"/>
    <rect x="${w / 2 - 28}" y="${px(0.17, h)}" width="56" height="${px(0.04, h)}" fill="${skin}"/>
    <rect x="${px(L.torso.x, w)}" y="${px(L.torso.y, h)}" width="${px(L.torso.w, w)}" height="${px(L.torso.h, h)}" rx="38" fill="${shirt}"/>
    <rect x="${px(L.torso.x - 0.09, w)}" y="${px(L.torso.y + 0.02, h)}" width="${px(0.09, w)}" height="${px(0.3, h)}" rx="30" fill="${shirt}"/>
    <rect x="${px(L.torso.x + L.torso.w, w)}" y="${px(L.torso.y + 0.02, h)}" width="${px(0.09, w)}" height="${px(0.3, h)}" rx="30" fill="${shirt}"/>
    <rect x="${px(L.legs.x, w)}" y="${px(L.legs.y, h)}" width="${px(L.legs.w / 2 - 0.01, w)}" height="${px(L.legs.h, h)}" rx="22" fill="${pants}"/>
    <rect x="${px(L.legs.x + L.legs.w / 2 + 0.01, w)}" y="${px(L.legs.y, h)}" width="${px(L.legs.w / 2 - 0.01, w)}" height="${px(L.legs.h, h)}" rx="22" fill="${pants}"/>
    <rect x="${px(L.legs.x - 0.01, w)}" y="${px(0.925, h)}" width="${px(0.15, w)}" height="${px(0.03, h)}" rx="12" fill="#e9e6e0"/><rect x="${px(L.legs.x + 0.18, w)}" y="${px(0.925, h)}" width="${px(0.15, w)}" height="${px(0.03, h)}" rx="12" fill="#e9e6e0"/>
  </svg>`;
  return grain(await sharp(Buffer.from(svg)).png().toBuffer(), w, h, sigma);
}

export type GarmentKind = 'tshirt' | 'shirt' | 'pants' | 'shorts' | 'jacket' | 'shoes' | 'accessory';

/** Flat-lay garment on a plain light surface (so the cut-out step has something to remove). */
export async function garmentPhoto(kind: GarmentKind, color = '#2f4a6b', size = 900): Promise<Buffer> {
  const s = size;
  const fill = color;
  const shapes: Record<GarmentKind, string> = {
    tshirt: `<path d="M ${s * 0.3} ${s * 0.18} L ${s * 0.12} ${s * 0.32} L ${s * 0.22} ${s * 0.46} L ${s * 0.3} ${s * 0.4} L ${s * 0.3} ${s * 0.84} L ${s * 0.7} ${s * 0.84} L ${s * 0.7} ${s * 0.4} L ${s * 0.78} ${s * 0.46} L ${s * 0.88} ${s * 0.32} L ${s * 0.7} ${s * 0.18} Q ${s * 0.5} ${s * 0.3} ${s * 0.3} ${s * 0.18} Z" fill="${fill}"/>`,
    shirt: `<path d="M ${s * 0.3} ${s * 0.14} L ${s * 0.1} ${s * 0.3} L ${s * 0.12} ${s * 0.68} L ${s * 0.22} ${s * 0.68} L ${s * 0.26} ${s * 0.42} L ${s * 0.28} ${s * 0.88} L ${s * 0.72} ${s * 0.88} L ${s * 0.74} ${s * 0.42} L ${s * 0.78} ${s * 0.68} L ${s * 0.88} ${s * 0.68} L ${s * 0.9} ${s * 0.3} L ${s * 0.7} ${s * 0.14} L ${s * 0.5} ${s * 0.26} Z" fill="${fill}"/><path d="M ${s * 0.5} ${s * 0.26} L ${s * 0.5} ${s * 0.88}" stroke="#ffffff55" stroke-width="3"/>`,
    pants: `<path d="M ${s * 0.3} ${s * 0.1} L ${s * 0.7} ${s * 0.1} L ${s * 0.76} ${s * 0.92} L ${s * 0.55} ${s * 0.92} L ${s * 0.5} ${s * 0.4} L ${s * 0.45} ${s * 0.92} L ${s * 0.24} ${s * 0.92} Z" fill="${fill}"/>`,
    shorts: `<path d="M ${s * 0.28} ${s * 0.2} L ${s * 0.72} ${s * 0.2} L ${s * 0.78} ${s * 0.66} L ${s * 0.55} ${s * 0.66} L ${s * 0.5} ${s * 0.4} L ${s * 0.45} ${s * 0.66} L ${s * 0.22} ${s * 0.66} Z" fill="${fill}"/>`,
    jacket: `<path d="M ${s * 0.32} ${s * 0.1} L ${s * 0.08} ${s * 0.3} L ${s * 0.1} ${s * 0.78} L ${s * 0.22} ${s * 0.78} L ${s * 0.26} ${s * 0.4} L ${s * 0.27} ${s * 0.9} L ${s * 0.73} ${s * 0.9} L ${s * 0.74} ${s * 0.4} L ${s * 0.78} ${s * 0.78} L ${s * 0.9} ${s * 0.78} L ${s * 0.92} ${s * 0.3} L ${s * 0.68} ${s * 0.1} L ${s * 0.5} ${s * 0.3} Z" fill="${fill}"/><path d="M ${s * 0.5} ${s * 0.3} L ${s * 0.5} ${s * 0.9}" stroke="#00000066" stroke-width="5"/>`,
    shoes: `<path d="M ${s * 0.12} ${s * 0.62} L ${s * 0.12} ${s * 0.48} Q ${s * 0.3} ${s * 0.5} ${s * 0.44} ${s * 0.38} L ${s * 0.52} ${s * 0.44} Q ${s * 0.7} ${s * 0.5} ${s * 0.88} ${s * 0.62} L ${s * 0.88} ${s * 0.7} L ${s * 0.12} ${s * 0.7} Z" fill="${fill}"/><rect x="${s * 0.1}" y="${s * 0.68}" width="${s * 0.8}" height="${s * 0.05}" rx="10" fill="#f1efe9"/>`,
    accessory: `<rect x="${s * 0.12}" y="${s * 0.46}" width="${s * 0.76}" height="${s * 0.1}" rx="20" fill="${fill}"/><rect x="${s * 0.46}" y="${s * 0.44}" width="${s * 0.1}" height="${s * 0.14}" rx="8" fill="#c8b48a"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><rect width="${s}" height="${s}" fill="#ebe7df"/>${shapes[kind]}</svg>`;
  return grain(await sharp(Buffer.from(svg)).png().toBuffer(), s, s, 36);
}
