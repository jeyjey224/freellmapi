import type { ReactNode } from 'react';
import { HAIR_ARCHETYPES, FACIAL_HAIR_STYLES } from '../../../shared/schemas-style';

type Hair = (typeof HAIR_ARCHETYPES)[number];
type Beard = (typeof FACIAL_HAIR_STYLES)[number];

const HEAD = 'M30 50C30 31 38 24 50 24s20 7 20 26c0 18-8 38-20 40-12-2-20-22-20-40z';
const hairFill = { fill: 'rgb(236 232 224 / .16)', stroke: '#ece8e0', strokeWidth: 1.1, strokeLinejoin: 'round' } as const;
const fine = { fill: 'none', stroke: '#ece8e0', strokeWidth: 0.7, strokeOpacity: 0.5, strokeLinecap: 'round' } as const;

const HAIR: Record<Hair, ReactNode> = {
  'crew-cut': <><path d="M29 47C28 28 38 21 50 21s22 7 21 26c-2-9-8-14-14-15-5 2-9 2-14 0-6 1-12 6-14 15z" {...hairFill} /><path d="M33 33l2 3M40 28l1 3M48 26v3M56 27l-1 3M63 31l-2 3" {...fine} /></>,
  'textured-crop': <><path d="M28 49C26 28 37 19 50 19s24 9 22 30c-1-7-5-12-9-14l-6 3-6-5-7 5-6-2c-4 3-8 8-10 13z" {...hairFill} /><path d="M36 28l3 5M44 24l2 7M54 24l-2 7M62 28l-3 6" {...fine} /></>,
  'taper-fade': <><path d="M30 46C28 26 38 17 51 17s22 8 19 29c-2-8-6-12-11-14-7 2-14 2-21 0-4 2-7 7-8 14z" {...hairFill} /><path d="M30 46c0 6 1 10 3 14M70 46c0 6-1 10-3 14" {...fine} strokeDasharray="1 2" /></>,
  'side-part': <><path d="M28 49C26 28 36 19 49 19c14 0 24 9 23 30-2-8-6-13-12-15-9 3-18 2-24-1-4 3-6 9-8 16z" {...hairFill} /><path d="M38 21c3 6 3 10 1 13" {...fine} /><path d="M42 24c7 3 14 3 22 0" {...fine} /></>,
  quiff: <><path d="M27 50C24 28 33 11 52 11c15 0 24 12 21 39-2-9-6-15-12-18-4-2-9-3-14-2-8 1-14 8-20 20z" {...hairFill} /><path d="M38 20c4-3 9-5 14-5M34 28c6-5 14-8 24-6" {...fine} /></>,
  'slick-back': <><path d="M29 49C28 29 38 21 50 21s22 8 21 28c-2-9-8-16-21-17-13 1-19 8-21 17z" {...hairFill} /><path d="M33 31c8-4 22-4 34 0M31 38c10-4 28-4 38 0" {...fine} /></>,
  buzz: <><path d="M29 47C28 29 38 22 50 22s22 7 21 25c-2-8-8-13-21-13s-19 5-21 13z" fill="rgb(236 232 224 / .08)" stroke="#ece8e0" strokeOpacity=".6" strokeWidth=".9" /><path d="M34 31l1 1M39 28l1 1M46 27l1 1M54 27l1 1M61 29l1 1M66 33l1 1M36 36l1 1M63 36l1 1" {...fine} strokeWidth="1.2" /></>,
  'long-layers': <><path d="M27 50C24 27 35 17 50 17s26 10 23 33c1 14 4 28 6 42-5-4-8-10-9-20-2-12-3-20-5-24-6 4-13 5-21 5s-13-1-18-5c-2 5-3 12-4 24-1 10-3 16-8 20 2-14 5-28 7-42z" {...hairFill} /><path d="M30 60c-1 10-2 20-5 28M70 60c1 10 2 20 5 28" {...fine} /></>,
  'curly-top': <><path d="M28 48c-4-6-1-12 4-12-3-6 2-13 9-11 2-6 12-7 15-1 7-3 14 2 12 9 6 0 9 7 4 12-1 6-3 9-4 10-2-9-6-14-11-16-4 2-10 2-14 0-6 2-11 7-15 9z" {...hairFill} /><path d="M38 28a4 4 0 0 1 6 0M48 24a4 4 0 0 1 6 0M58 28a4 4 0 0 1 6 0" {...fine} /></>,
  undercut: <><path d="M31 44C29 24 40 12 53 13c13 1 20 13 16 31-2-8-6-13-11-15-8 2-16 1-22-1-3 3-4 8-5 16z" {...hairFill} /><path d="M30 44c0 8 1 13 3 18M70 44c0 8-1 13-3 18" {...fine} strokeDasharray="1 2" /></>,
  'french-crop': <><path d="M28 49C27 29 37 20 50 20s23 9 22 29c-1-6-3-10-6-12-10 3-22 3-32 0-3 2-5 6-6 12z" {...hairFill} /><path d="M33 37h34" {...fine} /></>,
  'ivy-league': <><path d="M29 49C28 29 38 20 50 20s22 9 21 29c-2-8-6-13-12-15-8 2-16 1-23-1-4 3-6 9-7 16z" {...hairFill} /><path d="M40 22c2 5 2 8 0 11" {...fine} /></>,
};

const BEARD: Record<Beard, ReactNode> = {
  'clean-shaven': null,
  stubble: <g fill="#ece8e0" fillOpacity=".5">{Array.from({ length: 34 }, (_, i) => { const a = (i / 33) * Math.PI; return <circle key={i} cx={50 + Math.cos(a) * 17 * (0.9 + (i % 3) * 0.06)} cy={66 + Math.sin(a) * 21 * (0.92 + (i % 4) * 0.04)} r="0.55" />; })}<circle cx="46" cy="70" r=".5" /><circle cx="54" cy="70" r=".5" /></g>,
  'short-boxed': <><path d="M31 56c1 18 8 32 19 33 11-1 18-15 19-33-2 8-6 11-10 12-3-3-6-4-9-4s-6 1-9 4c-4-1-8-4-10-12z" {...hairFill} fillOpacity=".7" /><path d="M42 69c4-3 12-3 16 0" {...fine} /></>,
  'full-beard': <><path d="M30 52c0 24 9 44 20 46 11-2 20-22 20-46-2 8-5 12-9 14-3-3-7-4-11-4s-8 1-11 4c-4-2-7-6-9-14z" {...hairFill} fillOpacity=".8" /><path d="M42 70c5-3 11-3 16 0" {...fine} /><path d="M36 76c3 8 8 14 14 16M64 76c-3 8-8 14-14 16" {...fine} /></>,
  goatee: <><path d="M43 79c1 7 3 11 7 12 4-1 6-5 7-12-2 2-5 3-7 3s-5-1-7-3z" {...hairFill} fillOpacity=".8" /><path d="M41 70c5-3 13-3 18 0-2 3-5 4-9 4s-7-1-9-4z" {...hairFill} fillOpacity=".7" /></>,
  moustache: <path d="M40 70c3-4 7-4 10-2 3-2 7-2 10 2-3 3-7 3-10 1-3 2-7 2-10-1z" {...hairFill} fillOpacity=".8" />,
};

function Head({ children, hairBehind, size }: { children?: ReactNode; hairBehind?: ReactNode; size: number }) {
  return (
    <svg viewBox="0 0 100 112" width={size} height={size * 1.12} role="img" aria-hidden className="block">
      {hairBehind}
      <path d="M40 84v14c-14 3-24 8-28 14h76c-4-6-14-11-28-14V84" fill="rgb(236 232 224 / .05)" stroke="#ece8e0" strokeOpacity=".4" strokeWidth=".9" />
      <path d={HEAD} fill="rgb(236 232 224 / .06)" stroke="#ece8e0" strokeOpacity=".8" strokeWidth="1.1" />
      <path d="M29 52c-3 0-4 4-3 7s3 4 4 3M71 52c3 0 4 4 3 7s-3 4-4 3" fill="none" stroke="#ece8e0" strokeOpacity=".5" strokeWidth=".9" />
      <path d="M38 50q4-2 8 0M54 50q4-2 8 0" {...fine} strokeOpacity=".7" /><path d="M50 52v13l-3 2h6" {...fine} /><path d="M44 76q6 3 12 0" {...fine} strokeOpacity=".6" />
      {children}
    </svg>
  );
}

export function HairArt({ style, size = 120 }: { style: Hair; size?: number }) {
  return <Head size={size} hairBehind={style === 'long-layers' ? null : null}>{HAIR[style]}</Head>;
}
export function BeardArt({ style, size = 100 }: { style: Beard; size?: number }) {
  return <Head size={size}>{BEARD[style]}</Head>;
}
