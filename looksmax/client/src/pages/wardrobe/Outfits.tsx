import { useEffect, useMemo, useState } from 'react';
import { AESTHETICS } from '../../../../shared/common';
import type { WardrobeItemView } from '../../../../shared/schemas-style';
import { post } from '../../lib/api';
import { useDebounced } from '../../lib/hooks';
import { useT, type Key } from '../../lib/i18n';
import type { OutfitScoreView } from '../../lib/types';
import { SLOT_OF, SLOTS, type Slot } from '../../lib/wardrobe';
import { cx, Empty, ErrorNote, Meter, Notice, Photo, Spinner, useToast } from '../../components/ui';

const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
const OCCASIONS = ['work', 'dates', 'social', 'casual', 'formal', 'sport', 'travel'] as const;
const COMPONENTS = ['colour', 'contrast', 'formality', 'season', 'pattern', 'silhouette', 'style', 'preference'] as const;

/** Flat-lay composition: pieces keep realistic relative heights so proportion problems are visible before they are read. */
export function FlatLay({ items, ids, compact }: { items: WardrobeItemView[]; ids: (string | null)[]; compact?: boolean }) {
  const by = (slot: Slot) => items.find((i) => ids.includes(i.id) && SLOT_OF[i.category] === slot) ?? null;
  const cell = (it: WardrobeItemView | null, cls: string) => (it ? <div className={cx('relative', cls)}><Photo id={it.cutoutPhotoId ?? it.photoId} variant="thumb" alt={it.name} contain className="absolute inset-0 h-full w-full" /></div> : <div className={cls} />);
  return (
    <div className={cx('frame stage grid gap-1 p-3', compact ? 'aspect-[3/4]' : 'aspect-[4/5]')} style={{ gridTemplateColumns: '0.7fr 1.5fr 0.6fr', gridTemplateRows: '1.2fr 1.5fr 0.55fr' }}>
      {cell(by('outer'), 'row-span-2 self-start h-[85%]')}
      {cell(by('top'), '')}
      {cell(by('accessory'), 'self-center h-1/2')}
      {cell(null, 'hidden')}
      {cell(by('bottom'), '')}
      {cell(null, '')}
      {cell(null, '')}
      {cell(by('shoes'), '')}
      {cell(null, '')}
    </div>
  );
}

export function ScorePanel({ s, busy }: { s: OutfitScoreView | null; busy?: boolean }) {
  const t = useT();
  if (!s) return <p className="text-[14px] text-mute">{t('out.pick')}</p>;
  return (
    <div data-testid="outfit-score" aria-busy={busy}>
      <div className="mb-5 flex items-end justify-between"><p className="num text-[3.4rem] leading-none">{s.score}<span className="ml-1 text-[1.1rem] text-mute">/ 100</span></p>{busy && <Spinner />}</div>
      <ul className="m-0 mb-5 list-none space-y-2.5 p-0">
        {COMPONENTS.filter((c) => s.components[c] != null).map((c) => (
          <li key={c} className="grid grid-cols-[6.5rem_1fr_2.2rem] items-center gap-3 text-[12.5px]"><span className="text-silver">{t(`comp.${c}` as Key)}</span><Meter value={(s.components[c] ?? 0) * 100} max={100} label={t(`comp.${c}` as Key)} /><span className="tnum text-right text-mute">{Math.round((s.components[c] ?? 0) * 100)}</span></li>
        ))}
      </ul>
      {s.flags.length > 0 && <ul className="mb-4 list-none space-y-1.5 p-0 text-[13.5px] text-champagne">{s.flags.map((f) => <li key={f}>{f}</li>)}</ul>}
      {s.notes.length > 0 && <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-silver">{s.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {s.critique && <div className="mt-5 border-t hair pt-4"><p className="micro mb-2">{t('out.stylist')}</p><p className="mb-2 text-[14.5px]">{s.critique.verdict}</p><p className="text-[13.5px] text-silver">{s.critique.why}</p>{s.critique.proportionTips.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-silver">{s.critique.proportionTips.map((x) => <li key={x}>{x}</li>)}</ul>}</div>}
    </div>
  );
}

export function Outfits({ items }: { items: WardrobeItemView[] }) {
  const t = useT();
  const toast = useToast();
  const [season, setSeason] = useState<(typeof SEASONS)[number] | ''>('');
  const [occasion, setOccasion] = useState<(typeof OCCASIONS)[number] | ''>('');
  const [aesthetic, setAesthetic] = useState<string>('');
  const [picked, setPicked] = useState<Record<Slot, string | null>>({ top: null, bottom: null, outer: null, shoes: null, accessory: null });
  const [sugg, setSugg] = useState<OutfitScoreView[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [score, setScore] = useState<OutfitScoreView | null>(null);
  const [scoring, setScoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const [name, setName] = useState('');

  const ids = SLOTS.map((s) => picked[s]).filter((x): x is string => Boolean(x));
  const key = useDebounced(ids.join(','), 250);
  const ctxBody = useMemo(() => ({ season: season || null, occasion: occasion || null, ...(aesthetic ? { aesthetic } : {}) }), [season, occasion, aesthetic]);

  useEffect(() => {
    const list = key ? key.split(',') : [];
    if (list.length < 2) { setScore(null); return; }
    let live = true;
    setScoring(true);
    post<{ outfit: OutfitScoreView }>('/api/style/outfits/score', { itemIds: list, ...ctxBody }).then((r) => { if (live) setScore(r.outfit); }).catch(() => undefined).finally(() => { if (live) setScoring(false); });
    return () => { live = false; };
  }, [key, ctxBody]);

  const generate = async (critique: boolean) => {
    setBusy(true); setErr(null);
    try {
      const r = await post<{ outfits: OutfitScoreView[]; summary: string | null; aiNote: string | null }>('/api/style/outfits/generate', { ...ctxBody, critique, limit: 8 });
      setSugg(r.outfits); setSummary(r.summary); setAiNote(r.aiNote);
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  const load = (o: OutfitScoreView) => {
    const next: Record<Slot, string | null> = { top: null, bottom: null, outer: null, shoes: null, accessory: null };
    for (const id of o.itemIds) { const it = items.find((i) => i.id === id); if (it) next[SLOT_OF[it.category]!] = id; }
    setPicked(next); setScore(o);
  };
  const save = async () => {
    try { await post('/api/style/outfits', { itemIds: ids, name: name.trim() || undefined, ...(aesthetic ? { aesthetic } : {}), season: season || null, occasion: occasion || null }); toast(t('out.saved')); setName(''); } catch (e) { setErr(e as Error); }
  };

  const tops = items.filter((i) => SLOT_OF[i.category] === 'top'), bottoms = items.filter((i) => SLOT_OF[i.category] === 'bottom');
  if (!tops.length || !bottoms.length) return <Empty title={t('out.needMore')} body={t('out.needMoreBody')} />;

  return (
    <div>
      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <select aria-label={t('out.season')} className="field" value={season} onChange={(e) => setSeason(e.target.value as typeof season)}><option value="">{t('out.anySeason')}</option>{SEASONS.map((s) => <option key={s} value={s}>{t(`season.${s}` as Key)}</option>)}</select>
        <select aria-label={t('out.occasion')} className="field" value={occasion} onChange={(e) => setOccasion(e.target.value as typeof occasion)}><option value="">{t('out.anyOccasion')}</option>{OCCASIONS.map((s) => <option key={s} value={s}>{t(`occ.${s}` as Key)}</option>)}</select>
        <select aria-label={t('out.aesthetic')} className="field" value={aesthetic} onChange={(e) => setAesthetic(e.target.value)}><option value="">{t('out.myStyle')}</option>{AESTHETICS.map((s) => <option key={s} value={s}>{t(`aes.${s}` as Key)}</option>)}</select>
        <button className="btn btn-primary" onClick={() => void generate(true)} disabled={busy} data-testid="suggest-outfits">{busy ? <Spinner /> : t('out.suggest')}</button>
      </div>
      <ErrorNote error={err} />
      {aiNote && <Notice>{aiNote}</Notice>}
      {summary && <p className="display mb-6 max-w-[48rem] text-[1.4rem] text-bone">{summary}</p>}
      {sugg.length > 0 && (
        <div className="mb-10">
          <p className="micro mb-3">{t('out.suggestions')}</p>
          <ul className="m-0 flex list-none gap-4 overflow-x-auto pb-3 p-0" data-testid="suggestions">
            {sugg.map((o, i) => (
              <li key={o.itemIds.join()} className="w-[150px] shrink-0">
                <button className="block w-full text-left" onClick={() => load(o)} aria-label={t('out.load', { n: i + 1 })}>
                  <FlatLay items={items} ids={o.itemIds} compact />
                  <p className="mt-2 flex items-center justify-between text-[13px]"><span className="num text-[1.4rem]">{o.score}</span><span className="text-mute">#{i + 1}</span></p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-10 lg:grid-cols-[1fr_1fr_1.1fr]">
        <div><FlatLay items={items} ids={ids} /></div>
        <div>
          {SLOTS.map((s) => {
            const options = items.filter((i) => SLOT_OF[i.category] === s);
            return (
              <div key={s} className="mb-4">
                <label htmlFor={`slot-${s}`} className="mb-1.5 block text-[13px] text-silver">{t(`slot.${s}` as Key)}</label>
                <select id={`slot-${s}`} className="field" value={picked[s] ?? ''} onChange={(e) => setPicked({ ...picked, [s]: e.target.value || null })} disabled={!options.length}>
                  <option value="">{options.length ? t('out.none') : t('out.noneOwned')}</option>
                  {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            );
          })}
          <div className="mt-6 flex gap-3"><input className="field" placeholder={t('out.namePlaceholder')} aria-label={t('out.namePlaceholder')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={ids.length < 2} onClick={() => void save()} data-testid="save-outfit">{t('out.save')}</button></div>
        </div>
        <div className="plate p-6"><p className="micro mb-4">{t('out.guidance')}</p><ScorePanel s={score} busy={scoring} /></div>
      </div>
    </div>
  );
}
