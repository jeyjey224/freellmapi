import { useState } from 'react';
import { AESTHETICS } from '../../../../shared/common';
import { get } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { useT, type Key } from '../../lib/i18n';
import { ErrorNote, Notice, Spinner } from '../../components/ui';

interface Gap { slot: string; category: string; colour: { hex: string; name: string }; formality: number; unlocks: number; reason: string }
interface GapRes { gaps: Gap[]; baselineOutfits: number; coverage: { have: number; of: number }; climate: string; aesthetic: string | null; narrative: { summary: string; items: { slot: string; rationale: string; fabricSuggestion: string; priceTier: string }[] } | null; aiNote: string | null; wardrobeSize: number }

export function Gaps() {
  const t = useT();
  const [climate, setClimate] = useState('');
  const [aes, setAes] = useState('');
  const [narr, setNarr] = useState(false);
  const r = useAsync(() => get<GapRes>(`/api/style/gaps?${new URLSearchParams({ ...(climate ? { climate } : {}), ...(aes ? { aesthetic: aes } : {}), narrative: narr ? '1' : '0' })}`), [climate, aes, narr]);
  const d = r.data;
  const pct = d ? d.coverage.have / d.coverage.of : 0;
  return (
    <div>
      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <select aria-label={t('gap.climate')} className="field" value={climate} onChange={(e) => setClimate(e.target.value)}><option value="">{t('gap.myClimate')}</option>{(['cold', 'temperate', 'warm'] as const).map((c) => <option key={c} value={c}>{t(`clim.${c}` as Key)}</option>)}</select>
        <select aria-label={t('out.aesthetic')} className="field" value={aes} onChange={(e) => setAes(e.target.value)}><option value="">{t('out.myStyle')}</option>{AESTHETICS.map((s) => <option key={s} value={s}>{t(`aes.${s}` as Key)}</option>)}</select>
        <button className="btn" onClick={() => setNarr(true)} disabled={narr || r.loading}>{t('gap.write')}</button>
      </div>
      <ErrorNote error={r.error} onRetry={() => void r.reload()} />
      {r.loading && !d && <Spinner />}
      {d && (
        <div className="grid gap-10 lg:grid-cols-[260px_1fr]">
          <div className="plate p-6 text-center">
            <svg viewBox="0 0 120 120" width="150" height="150" className="mx-auto" role="img" aria-label={t('gap.coverage', { have: d.coverage.have, of: d.coverage.of })}>
              <circle cx="60" cy="60" r="50" fill="none" stroke="rgb(236 232 224 / .1)" strokeWidth="3" />
              <circle cx="60" cy="60" r="50" fill="none" stroke="#cdb48a" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${pct * 314} 314`} transform="rotate(-90 60 60)" />
              <text x="60" y="66" textAnchor="middle" className="num" fontSize="30" fill="#ece8e0">{d.coverage.have}/{d.coverage.of}</text>
            </svg>
            <p className="micro mt-3">{t('gap.capsule')}</p>
            <p className="mt-3 text-[13.5px] text-silver">{t('gap.baseline', { n: d.baselineOutfits })}</p>
          </div>
          <div>
            {d.aiNote && <Notice>{d.aiNote}</Notice>}
            {d.narrative && <p className="display mb-6 text-[1.4rem] text-bone">{d.narrative.summary}</p>}
            {d.gaps.length === 0 ? <p className="text-silver">{t('gap.none')}</p> : (
              <ul className="stagger m-0 list-none border-b hair p-0" data-testid="gaps">
                {d.gaps.map((g) => {
                  const n = d.narrative?.items.find((x) => x.slot.toLowerCase() === g.slot.toLowerCase());
                  return (
                    <li key={g.slot} className="grid grid-cols-[auto_1fr_auto] items-center gap-5 border-t hair py-4">
                      <i className="h-10 w-10 rounded-full border border-white/20" style={{ background: g.colour.hex }} aria-hidden />
                      <div><p className="text-[16px]">{g.slot}</p><p className="text-[13px] text-mute">{t(`garm.${g.category}` as Key)} · {g.colour.name} · {t('gap.formality', { n: g.formality })}</p>{n && <p className="mt-1 text-[13.5px] text-silver">{n.rationale} <span className="text-mute">({n.fabricSuggestion}, {n.priceTier})</span></p>}</div>
                      <p className="text-right"><span className="num text-[2rem] leading-none text-champagne">+{g.unlocks}</span><span className="block text-[11.5px] text-mute">{t('gap.unlocks')}</span></p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
