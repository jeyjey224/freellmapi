import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  studio: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" /></>,
  face: <><ellipse cx="12" cy="12" rx="6" ry="8" /><path d="M9.2 10.6h.01M14.8 10.6h.01M9.5 15.2c1.4 1 3.6 1 5 0" /></>,
  roadmap: <><path d="M5 19V5M5 6h10l-2 3 2 3H5" /></>,
  grooming: <><path d="M7 4l10 16M17 4L7 20" /><circle cx="7" cy="4" r="0.6" /></>,
  wardrobe: <><path d="M12 6.5a1.7 1.7 0 1 0-1.7-1.7M12 6.5v1.2L3.5 13a1 1 0 0 0 .6 1.8h15.8a1 1 0 0 0 .6-1.8L12 7.7" /><path d="M5 14.8V19h14v-4.2" /></>,
  tryon: <><rect x="4.5" y="3.5" width="15" height="17" rx="1" /><path d="M12 3.5v17" strokeDasharray="1.5 2.5" /><path d="M8 9.5h.01M16 9.5h.01" /></>,
  lookbook: <><path d="M5 4.5h9.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h9.5" /></>,
  progress: <><path d="M4 18l5-5 3 3 7-8" /><path d="M15 8h4v4" /></>,
  lifestyle: <><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></>,
  style: <><circle cx="8" cy="8" r="3.5" /><circle cx="16" cy="9" r="3.5" /><circle cx="12" cy="15.5" r="3.5" /></>,
  status: <><path d="M4 14h3l2-6 3 10 2.5-7 1.5 3H20" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" /></>,
  more: <><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.6" strokeLinecap="round" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  camera: <><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" /><rect x="13" y="4" width="7" height="7" /><rect x="4" y="13" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /></>,
  rail: <><path d="M3 6h18" /><path d="M7 6v3.5l-2.5 5h5L7 9.5M17 6v3.5l-2.5 5h5L17 9.5" /></>,
  heart: <path d="M12 19s-6.5-4-6.5-9A3.7 3.7 0 0 1 12 8a3.7 3.7 0 0 1 6.5 2c0 5-6.5 9-6.5 9z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7" />,
};

export function Icon({ name, size = 20 }: { name: keyof typeof P; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name]}
    </svg>
  );
}

export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <circle cx="16" cy="16" r="12.5" stroke="#ece8e0" strokeWidth="1.3" />
      <path d="M16 3.5a12.5 12.5 0 0 1 0 25z" fill="#ece8e0" />
    </svg>
  );
}
