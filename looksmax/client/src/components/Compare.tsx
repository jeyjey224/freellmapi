import { useState, type CSSProperties } from 'react';
import { useT } from '../lib/i18n';
import { Photo } from './ui';

/** Before/after reveal. The "after" layer is clipped by --pos; on first show it wipes in (CSS, disabled for reduced motion). */
export function Compare({ before, after, beforeLabel, afterLabel, ratio = '3/4', intro = true, top = false }: { before: string; after: string; beforeLabel?: string; afterLabel?: string; ratio?: string; intro?: boolean; top?: boolean }) {
  const t = useT();
  const [pos, setPos] = useState(50);
  return (
    <div className={`compare frame stage ${intro ? 'intro' : ''}`} style={{ aspectRatio: ratio, ['--pos' as string]: `${pos}%` } as CSSProperties} data-testid="compare">
      <Photo id={before} alt={beforeLabel ?? t('cmp.before')} className={`absolute inset-0 h-full w-full ${top ? 'object-top' : ''}`} />
      <div className="after"><Photo id={after} alt={afterLabel ?? t('cmp.after')} className={`absolute inset-0 h-full w-full ${top ? 'object-top' : ''}`} /></div>
      <span className="micro absolute left-3 top-3 z-[4] rounded-[2px] bg-ink/65 px-2 py-1 text-bone">{beforeLabel ?? t('cmp.before')}</span>
      <span className="micro absolute right-3 top-3 z-[4] rounded-[2px] bg-ink/65 px-2 py-1 text-bone">{afterLabel ?? t('cmp.after')}</span>
      <div className="handle" aria-hidden />
      <input type="range" min={0} max={100} step={0.5} value={pos} aria-label={t('cmp.slider')} onChange={(e) => setPos(Number(e.target.value))} />
    </div>
  );
}
