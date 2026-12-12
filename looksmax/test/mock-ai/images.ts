import sharp from 'sharp';
import { BODY_LAYOUT } from '../support/synthetic.js';

export interface MockState {
  tryonDrift: 'none' | 'face' | 'body';
  /** number of edit calls that should still drift before behaving (for retry tests) */
  driftCalls: number;
  editCalls: number;
  chatCalls: number;
  failChatTimes: number;
  garbageNext: number;
}

export const state: MockState = { tryonDrift: 'none', driftCalls: 0, editCalls: 0, chatCalls: 0, failChatTimes: 0, garbageNext: 0 };

async function meanColor(buf: Buffer): Promise<{ r: number; g: number; b: number }> {
  const m = await sharp(buf).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  const region = { left: Math.floor(w * 0.36), top: Math.floor(h * 0.4), width: Math.max(1, Math.floor(w * 0.28)), height: Math.max(1, Math.floor(h * 0.28)) };
  const s = await sharp(buf).extract(region).stats();
  return { r: Math.round(s.channels[0]!.mean), g: Math.round(s.channels[1]!.mean), b: Math.round(s.channels[2]!.mean) };
}

const hex = (c: { r: number; g: number; b: number }) => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const px = (f: number, d: number) => Math.round(f * d);

export async function mockEdit(base: Buffer, refs: Buffer[], prompt: string): Promise<Buffer> {
  state.editCalls++;
  const meta = await sharp(base).metadata();
  const w = meta.width ?? 800, h = meta.height ?? 1200;
  const isHair = /\bhair ?style\b|\bhaircut\b/i.test(prompt) && refs.length === 0;
  const overlays: { input: Buffer; left: number; top: number }[] = [];
  const L = BODY_LAYOUT;
  if (isHair) {
    const col = /blond|light/i.test(prompt) ? '#7a6244' : '#1d1612';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.round(h * 0.34)}"><path d="M ${w * 0.2} ${h * 0.3} Q ${w * 0.18} ${h * 0.04} ${w * 0.5} ${h * 0.04} Q ${w * 0.82} ${h * 0.04} ${w * 0.8} ${h * 0.3} Q ${w * 0.7} ${h * 0.14} ${w * 0.5} ${h * 0.15} Q ${w * 0.3} ${h * 0.14} ${w * 0.2} ${h * 0.3} Z" fill="${col}"/></svg>`;
    overlays.push({ input: Buffer.from(svg), left: 0, top: Math.round(h * 0.02) });
  } else {
    const kinds = [...prompt.matchAll(/Garment \d+ \((\w+)\)/g)].map((m) => m[1]!);
    for (const [i, ref] of refs.entries()) {
      const kind = kinds[i] ?? 'tshirt';
      const c = hex(await meanColor(ref));
      const mk = (x: number, y: number, rw: number, rh: number, rx = 26) => ({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px(rw, w)}" height="${px(rh, h)}"><rect width="100%" height="100%" rx="${rx}" fill="${c}"/><path d="M ${px(rw, w) * 0.2} 0 L ${px(rw, w) * 0.16} ${px(rh, h)}" stroke="#00000030" stroke-width="5"/><path d="M ${px(rw, w) * 0.7} 0 L ${px(rw, w) * 0.76} ${px(rh, h)}" stroke="#ffffff22" stroke-width="5"/></svg>`), left: px(x, w), top: px(y, h) });
      if (kind === 'tshirt' || kind === 'shirt' || kind === 'jacket') {
        overlays.push(mk(L.torso.x - 0.01, L.torso.y, L.torso.w + 0.02, L.torso.h + (kind === 'jacket' ? 0.06 : 0)));
        overlays.push(mk(L.torso.x - 0.09, L.torso.y + 0.02, 0.09, kind === 'tshirt' ? 0.13 : 0.3, 30));
        overlays.push(mk(L.torso.x + L.torso.w, L.torso.y + 0.02, 0.09, kind === 'tshirt' ? 0.13 : 0.3, 30));
      } else if (kind === 'pants') overlays.push(mk(L.legs.x - 0.005, L.legs.y - 0.02, L.legs.w + 0.01, L.legs.h - 0.03, 20));
      else if (kind === 'shorts') overlays.push(mk(L.legs.x - 0.005, L.legs.y - 0.02, L.legs.w + 0.01, 0.17, 20));
      else if (kind === 'shoes') overlays.push(mk(L.legs.x - 0.02, 0.92, L.legs.w + 0.04, 0.045, 14));
      else overlays.push(mk(L.torso.x + 0.1, L.torso.y + 0.2, 0.2, 0.025, 8));
    }
  }
  let out = sharp(base).composite(overlays);
  let buf = await out.png().toBuffer();
  const active = state.driftCalls > 0 ? state.tryonDrift : 'none';
  if (state.driftCalls > 0) state.driftCalls--;
  if (active === 'face') {
    const head = { left: px(L.head.x - 0.02, w), top: px(L.head.y - 0.01, h), width: px(L.head.w + 0.04, w), height: px(L.head.h + 0.03, h) };
    const patch = await sharp(buf).extract(head).blur(5).modulate({ brightness: 1.25, hue: 25 }).toBuffer();
    buf = await sharp(buf).composite([{ input: patch, left: head.left, top: head.top }]).png().toBuffer();
  } else if (active === 'body') {
    const narrowed = await sharp(buf).resize({ width: Math.round(w * 0.9), height: h, fit: 'fill' }).toBuffer();
    buf = await sharp({ create: { width: w, height: h, channels: 3, background: '#1c1d20' } }).composite([{ input: narrowed, left: Math.round(w * 0.05), top: 0 }]).png().toBuffer();
  }
  return buf;
}

export async function mockGenerate(prompt: string): Promise<Buffer> {
  const safe = prompt.replace(/[<>&]/g, '').slice(0, 40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="768"><defs><radialGradient id="g"><stop offset="0" stop-color="#4a4d55"/><stop offset="1" stop-color="#15161a"/></radialGradient></defs><rect width="768" height="768" fill="url(#g)"/><text x="384" y="390" fill="#cfb68a" font-size="30" text-anchor="middle" font-family="sans-serif">MOCK IMAGE</text><text x="384" y="430" fill="#9a9da4" font-size="18" text-anchor="middle" font-family="sans-serif">${safe}</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Real pixel comparison of the head region between before and after, used by the mock verifier. */
export async function headDiff(before: Buffer, after: Buffer): Promise<number> {
  const L = BODY_LAYOUT.head;
  const crop = async (b: Buffer) => {
    const m = await sharp(b).metadata();
    const w = m.width ?? 1, h = m.height ?? 1;
    return sharp(b).extract({ left: Math.floor(L.x * w), top: Math.floor(L.y * h), width: Math.max(1, Math.floor(L.w * w)), height: Math.max(1, Math.floor(L.h * h)) }).resize(48, 48, { fit: 'fill' }).greyscale().raw().toBuffer();
  };
  const [a, b] = await Promise.all([crop(before), crop(after)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
  return d / a.length;
}

export async function silhouetteWidth(b: Buffer): Promise<number> {
  const m = await sharp(b).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  const { data } = await sharp(b).extract({ left: 0, top: Math.floor(h * 0.3), width: w, height: Math.floor(h * 0.1) }).resize(200, 8, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let min = 200, max = 0;
  for (let x = 0; x < 200; x++) {
    let col = 0;
    for (let y = 0; y < 8; y++) col += data[y * 200 + x]!;
    col /= 8;
    if (col > 70) { min = Math.min(min, x); max = Math.max(max, x); }
  }
  return max > min ? (max - min) / 200 : 0;
}
