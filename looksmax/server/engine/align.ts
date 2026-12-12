import sharp from 'sharp';
import type { NormBox } from '../../shared/common.js';
import type { GeometryMetrics } from '../../shared/schemas-photo.js';

/** Canonical canvas for aligned progress crops: eyes level, fixed inter-eye distance, fixed eye position. */
export const ALIGN = { width: 800, height: 1000, eyeY: 400, ipd: 250, bg: { r: 18, g: 19, b: 22 } } as const;

export interface AlignResult {
  image: Buffer;
  mode: 'landmarks' | 'box';
  /** Where the outer eye corners ended up on the canvas (landmarks mode), for verification. */
  eyes: { right: { x: number; y: number }; left: { x: number; y: number } } | null;
  rotationDeg: number;
  scale: number;
}

/** Aligns a face photo using eye landmarks (preferred) or the face box. Returns null when neither is available. */
export async function alignFace(buf: Buffer, geo: GeometryMetrics | null, faceBox: NormBox | null): Promise<AlignResult | null> {
  const meta = await sharp(buf).metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  if (!W || !H) return null;
  const eR = geo?.keyPoints.eyeOuterR, eL = geo?.keyPoints.eyeOuterL;
  if (eR && eL && Math.hypot((eL.x - eR.x) * W, (eL.y - eR.y) * H) > 20) {
    const ax = eR.x * W, ay = eR.y * H, bx = eL.x * W, by = eL.y * H;
    const theta = Math.atan2(by - ay, bx - ax); // screen-clockwise positive
    const ipd = Math.hypot(bx - ax, by - ay);
    const s = ALIGN.ipd / ipd;
    const Ws = Math.max(1, Math.round(W * s)), Hs = Math.max(1, Math.round(H * s));
    const rotDeg = (-(theta * 180) / Math.PI + 360) % 360;
    const scaled = await sharp(buf).resize(Ws, Hs, { fit: 'fill' }).rotate(rotDeg, { background: ALIGN.bg }).toBuffer({ resolveWithObject: true });
    const Wr = scaled.info.width, Hr = scaled.info.height;
    // rotate about image centre by -theta: p' = C' + R(-theta) (p - C)
    const cos = Math.cos(-theta), sin = Math.sin(-theta);
    const place = (px: number, py: number) => {
      const dx = px * s - Ws / 2, dy = py * s - Hs / 2;
      return { x: Wr / 2 + dx * cos - dy * sin, y: Hr / 2 + dx * sin + dy * cos };
    };
    const pa = place(ax, ay), pb = place(bx, by);
    const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
    const left = Math.round(mx - ALIGN.width / 2), top = Math.round(my - ALIGN.eyeY);
    const image = await cropWithPad(scaled.data, Wr, Hr, left, top);
    return { image, mode: 'landmarks', eyes: { right: { x: pa.x - left, y: pa.y - top }, left: { x: pb.x - left, y: pb.y - top } }, rotationDeg: (-(theta * 180)) / Math.PI, scale: s };
  }
  if (faceBox && faceBox.w > 0.05) {
    const s = (ALIGN.ipd * 2.4) / (faceBox.w * W);
    const Ws = Math.max(1, Math.round(W * s)), Hs = Math.max(1, Math.round(H * s));
    const resized = await sharp(buf).resize(Ws, Hs, { fit: 'fill' }).toBuffer();
    const cx = (faceBox.x + faceBox.w / 2) * Ws, cy = (faceBox.y + faceBox.h * 0.38) * Hs;
    const image = await cropWithPad(resized, Ws, Hs, Math.round(cx - ALIGN.width / 2), Math.round(cy - ALIGN.eyeY));
    return { image, mode: 'box', eyes: null, rotationDeg: 0, scale: s };
  }
  return null;
}

async function cropWithPad(img: Buffer, w: number, h: number, left: number, top: number): Promise<Buffer> {
  const padL = Math.max(0, -left), padT = Math.max(0, -top);
  const padR = Math.max(0, left + ALIGN.width - w), padB = Math.max(0, top + ALIGN.height - h);
  let p = sharp(img);
  if (padL || padT || padR || padB) p = sharp(await p.extend({ left: padL, top: padT, right: padR, bottom: padB, background: ALIGN.bg }).toBuffer());
  return p.extract({ left: left + padL, top: top + padT, width: ALIGN.width, height: ALIGN.height }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}

/** ISO week key such as 2026-W50 for a YYYY-MM-DD date (UTC). */
export function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday of this week
  const y = d.getUTCFullYear();
  const first = new Date(Date.UTC(y, 0, 4));
  const wk = 1 + Math.round(((d.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}

/** Weekly check-in streaks. A streak survives until the end of the following week, so checking in late on Monday is not punished. */
export function weeklyStreak(dates: string[], today: string): { current: number; longest: number; weeks: number } {
  const wk = new Set(dates.map(isoWeek));
  const sorted = [...wk].sort();
  const toIdx = (k: string) => { const [y, w] = k.split('-W') as [string, string]; return Number(y) * 53 + Number(w); };
  // consecutive-week runs (year boundary approximated with 52/53 week years via real Monday arithmetic)
  const monday = (k: string) => { const [y, w] = k.split('-W') as [string, string]; const jan4 = new Date(Date.UTC(Number(y), 0, 4)); const m = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000 + (Number(w) - 1) * 7 * 86400000); return Math.round(m.getTime() / (7 * 86400000)); };
  void toIdx;
  let longest = 0, run = 0, prev: number | null = null;
  const runEndAt = new Map<number, number>();
  for (const k of sorted) {
    const m = monday(k);
    run = prev != null && m === prev + 1 ? run + 1 : 1;
    prev = m; longest = Math.max(longest, run); runEndAt.set(m, run);
  }
  const nowW = monday(isoWeek(today));
  const current = runEndAt.get(nowW) ?? runEndAt.get(nowW - 1) ?? 0;
  return { current, longest, weeks: wk.size };
}
