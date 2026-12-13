import { useMemo, useState } from 'react';
import { del, get, post } from '../lib/api';
import { useApp } from '../lib/app';
import { useAsync } from '../lib/hooks';
import { useLocale, useT, type Key } from '../lib/i18n';
import type { ProgressEntry } from '../lib/types';
import { Compare } from '../components/Compare';
import { NeedConsent } from '../components/Consent';
import { PhotoCapture } from '../components/PhotoCapture';
import { cx, Empty, ErrorNote, Meter, Notice, Page, Photo, Section, Spinner, useToast } from '../components/ui';
import { CrisisResources } from './Settings';

interface Overview {
  entries: ProgressEntry[]; series: Record<string, { at: string; value: number }[]>;
  analyses: { id: string; version: number; at: string; overall: number | null }[];
  streak: { current: number; longest: number; weeks: number }; adherence: { done: number; total: number }; supportive: boolean;
}
interface Cmp { a: ProgressEntry; b: ProgressEntry; pair: { comparable: boolean; score: number; reasons: string[] }; days: number; note: string }

/** Tiny dependency-free line chart. The text alternative carries the same information as the picture. */
export function Spark({ points, label, unit }: { points: { at: string; value: number }[]; label: string; unit?: string }) {
  const t = useT();
  const w = 220, h = 56, pad = 6;
  const vs = points.map((p) => p.value);
  const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (i: number) => pad + (points.length === 1 ? (w - 2 * pad) / 2 : (i * (w - 2 * pad)) / (points.length - 1));
  const y = (v: number) => h - pad - ((v - lo) / span) * (h - 2 * pad);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const last = points[points.length - 1]!, first = points[0]!;
  return (
    <figure className="plate-flat m-0 p-4">
      <figcaption className="mb-2 flex items-baseline justify-between gap-3"><span className="text-[13.5px] text-silver">{label}</span><span className="num text-[1.35rem]">{last.value}{unit && <span className="ml-0.5 text-[0.8rem] text-mute">{unit}</span>}</span></figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} className="block h-14 w-full" role="img" aria-label={`${label}: ${first.value} to ${last.value}${unit ?? ''} over ${points.length} entries`}>
        <line x1={pad} x2={w - pad} y1={h - pad} y2={h - pad} stroke="rgb(236 232 224 / .10)" />
        {points.length > 1 && <path d={d} fill="none" stroke="#a9acb3" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />}
        {points.map((p, i) => <circle key={`${p.at}${i}`} cx={x(i)} cy={y(p.value)} r={i === points.length - 1 ? 3.4 : 2} fill={i === points.length - 1 ? '#cdb48a' : '#a9acb3'} />)}
      </svg>
      {points.length < 2 && <p className="mt-1 text-[12px] text-mute">{t('prog.oneEntry')}</p>}
    </figure>
  );
}

const SCALE = [1, 2, 3, 4, 5] as const;
const KNOWN = new Set(['sleepHours', 'workouts', 'skincareDays', 'weightKg', 'mood', 'energy', 'analysis_overall', 'lifestyle_rses', 'lifestyle_pss4', 'lifestyle_minispin', 'lifestyle_who5', 'lifestyle_ipaq', 'lifestyle_sleep', 'lifestyle_drive', 'lifestyle_appearance']);
const ORDER = (k: string) => (k.startsWith('analysis_') ? 0 : k.startsWith('checkin_') ? 1 : 2);
const UNIT = (k: string) => (k.startsWith('analysis_') ? '/10' : k.startsWith('lifestyle_') ? '%' : undefined);

function CheckInForm({ supportive, onSaved }: { supportive: boolean; onSaved: () => void }) {
  const t = useT();
  const toast = useToast();
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [v, setV] = useState<{ sleepHours: string; workouts: string; skincareDays: string; weightKg: string; mood: number | null; energy: number | null; note: string }>({ sleepHours: '', workouts: '', skincareDays: '', weightKg: '', mood: null, energy: null, note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const [crisis, setCrisis] = useState(false);
  const { refresh } = useApp();
  const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
  const checkin = Object.fromEntries(Object.entries({ sleepHours: num(v.sleepHours), workouts: num(v.workouts), skincareDays: num(v.skincareDays), weightKg: supportive ? undefined : num(v.weightKg), mood: v.mood ?? undefined, energy: v.energy ?? undefined }).filter(([, x]) => x !== undefined && !Number.isNaN(x)));
  const empty = !photoId && Object.keys(checkin).length === 0 && !v.note.trim();
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await post<{ distress?: boolean }>('/api/progress/entries', { photoId: photoId ?? undefined, checkin: Object.keys(checkin).length ? checkin : undefined, note: v.note.trim() || undefined });
      // A note that shows distress switches the account to supportive mode on the server; mirror it here and show where to get help.
      if (r.distress) { setCrisis(true); await refresh(); }
      setPhotoId(null); setV({ sleepHours: '', workouts: '', skincareDays: '', weightKg: '', mood: null, energy: null, note: '' });
      toast(t('prog.saved')); onSaved();
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  const input = (k: 'sleepHours' | 'workouts' | 'skincareDays' | 'weightKg', max: number, step = 1) => (
    <label className="block"><span className="mb-1 block text-[13px] text-silver">{t(`prog.f.${k}` as Key)}</span><input className="field tnum" type="number" inputMode="decimal" min={0} max={max} step={step} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  const scale = (k: 'mood' | 'energy') => (
    <div role="radiogroup" aria-label={t(`prog.f.${k}` as Key)}><span className="mb-1 block text-[13px] text-silver">{t(`prog.f.${k}` as Key)}</span><div className="flex gap-2">{SCALE.map((n) => <button key={n} type="button" role="radio" aria-checked={v[k] === n} className={cx('chip chip-btn min-w-[2.6rem] justify-center', v[k] === n && 'chip-on')} onClick={() => setV({ ...v, [k]: v[k] === n ? null : n })}>{n}</button>)}</div></div>
  );
  return (
    <div className="grid gap-8 md:grid-cols-[260px_1fr]">
      <NeedConsent scopes={['biometric', 'progress_retention']}>
        <PhotoCapture kind="progress" guide="front" label={t('prog.photo')} hint={t('prog.photoHint')} current={photoId} onAccepted={(p) => setPhotoId(p.id)} />
      </NeedConsent>
      <div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{input('sleepHours', 14, 0.5)}{input('workouts', 14)}{input('skincareDays', 7)}{!supportive && input('weightKg', 250, 0.1)}</div>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">{scale('mood')}{scale('energy')}</div>
        {supportive && <p className="mt-4 text-[13px] text-mute">{t('prog.noWeight')}</p>}
        <label className="mt-5 block"><span className="mb-1 block text-[13px] text-silver">{t('prog.f.note')}</span><textarea className="field min-h-[4.5rem]" maxLength={500} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></label>
        {crisis && <div className="mt-5" data-testid="crisis-notice"><Notice kind="warn">{t('life.supportiveNote')}</Notice><CrisisResources /></div>}
        <ErrorNote error={err} />
        <button className="btn btn-primary mt-5" disabled={busy || empty} onClick={() => void save()} data-testid="save-checkin">{busy ? <Spinner /> : t('prog.save')}</button>
      </div>
    </div>
  );
}

export default function Progress() {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const { user } = useApp();
  const ov = useAsync(() => get<Overview>('/api/progress'));
  const [sel, setSel] = useState<string[]>([]);
  const cmp = useAsync(async () => (sel.length === 2 ? get<Cmp>(`/api/progress/compare?a=${sel[0]}&b=${sel[1]}`) : null), [sel.join(',')]);
  const d = ov.data;
  const entries = useMemo(() => (d?.entries ?? []).slice().reverse(), [d]);
  const fmt = (s: string) => new Date(s).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const toggle = (e: ProgressEntry) => {
    if (!e.photoId) return;
    setSel((s) => (s.includes(e.id) ? s.filter((x) => x !== e.id) : s.length >= 2 ? [s[1]!, e.id] : [...s, e.id]));
  };
  const remove = async (id: string) => { await del(`/api/progress/entries/${id}`); setSel((s) => s.filter((x) => x !== id)); await ov.reload(); toast(t('prog.removed')); };
  const photoOf = (e: ProgressEntry) => e.alignedPhotoId ?? e.photoId;
  const c = cmp.data;
  const series = Object.entries(d?.series ?? {}).filter(([, pts]) => pts.length > 0).sort(([a], [b]) => ORDER(a) - ORDER(b));
  const label = (k: string) => { const base = k.replace('checkin_', ''); return KNOWN.has(base) ? t(`prog.s.${base}` as Key) : base.replace(/_/g, ' '); };
  const supportive = Boolean(d?.supportive ?? user?.supportive);

  return (
    <Page wide title={<>{t('prog.title1')} <em className="not-italic text-champagne">{t('prog.title2')}</em></>} lead={t('prog.lead')}>
      <ErrorNote error={ov.error} onRetry={() => void ov.reload()} />
      {supportive && <Notice>{t('prog.supportive')}</Notice>}
      {d && (
        <div className="mb-12 grid gap-4 sm:grid-cols-3" data-testid="streak">
          <div className="plate-flat p-5"><p className="micro mb-2">{t('prog.streak')}</p><p className="num text-[2.6rem] leading-none">{d.streak.current}<span className="ml-2 text-[1rem] text-mute">{t('prog.weeks')}</span></p><p className="mt-2 text-[13px] text-mute">{t('prog.longest', { n: d.streak.longest })}</p></div>
          <div className="plate-flat p-5"><p className="micro mb-2">{t('prog.checkins')}</p><p className="num text-[2.6rem] leading-none">{d.entries.length}</p><p className="mt-2 text-[13px] text-mute">{t('prog.weeksLogged', { n: d.streak.weeks })}</p></div>
          <div className="plate-flat p-5"><p className="micro mb-2">{t('prog.adherence')}</p>{d.adherence.total > 0 ? <><p className="num mb-3 text-[2.6rem] leading-none">{d.adherence.done}<span className="text-[1rem] text-mute"> / {d.adherence.total}</span></p><Meter value={d.adherence.done} max={d.adherence.total} label={t('prog.adherence')} /></> : <p className="mt-2 text-[13.5px] text-mute">{t('prog.noRoadmap')}</p>}</div>
        </div>
      )}
      <Section title={t('prog.new')} aside={t('prog.newAside')}><CheckInForm supportive={supportive} onSaved={() => void ov.reload()} /></Section>

      {c && (
        <Section title={t('prog.compare')} aside={t('prog.days', { n: c.days })}>
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,460px)_1fr]" data-testid="progress-compare">
            <Compare before={photoOf(c.a)!} after={photoOf(c.b)!} beforeLabel={fmt(c.a.date)} afterLabel={fmt(c.b.date)} ratio="4/5" />
            <div>
              <span className={cx('chip', c.pair.comparable && 'chip-on')} data-testid="pair-verdict">{c.pair.comparable ? t('prog.comparable', { n: c.pair.score }) : t('prog.notComparable', { n: c.pair.score })}</span>
              <p className="mt-4 max-w-[34rem] text-[14.5px] text-silver">{c.pair.comparable ? t('prog.cmpOk') : t('prog.cmpCaution')}</p>
              {c.pair.reasons.length > 0 && <ul className="mt-4 list-disc space-y-1.5 pl-5 text-[13.5px] text-silver">{c.pair.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
              <p className="mt-5 text-[12.5px] text-mute">{t('prog.noise')}</p>
            </div>
          </div>
        </Section>
      )}
      {sel.length === 2 && cmp.loading && <p className="mb-8 text-mute"><Spinner /></p>}
      <ErrorNote error={cmp.error} />

      <Section title={t('prog.timeline')} aside={sel.length === 1 ? t('prog.pickSecond') : t('prog.pickTwo')}>
        {entries.length === 0 && !ov.loading && <Empty title={t('prog.empty')} body={t('prog.emptyBody')} />}
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4" data-testid="timeline">
          {entries.map((e) => (
            <li key={e.id} className={cx('plate-flat flex flex-col overflow-hidden', sel.includes(e.id) && 'ring-1 ring-champagne')}>
              {photoOf(e) ? (
                <button type="button" className="relative block aspect-[4/5] w-full" onClick={() => toggle(e)} aria-pressed={sel.includes(e.id)} aria-label={t('prog.select', { d: fmt(e.date) })} data-testid="timeline-photo">
                  <Photo id={photoOf(e)} variant="thumb" alt={fmt(e.date)} className="absolute inset-0 h-full w-full" />
                  {sel.includes(e.id) && <span className="micro absolute left-2 top-2 rounded-[2px] bg-champagne px-2 py-1 text-ink">{sel.indexOf(e.id) === 0 ? t('cmp.before') : t('cmp.after')}</span>}
                </button>
              ) : <div className="grid aspect-[4/5] place-items-center px-4 text-center text-[13px] text-mute">{t('prog.noPhoto')}</div>}
              <div className="p-3.5">
                <p className="text-[14px]">{fmt(e.date)}</p>
                {e.checkin && <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px]">{Object.entries(e.checkin).filter(([k]) => !(supportive && k === 'weightKg')).map(([k, x]) => <span key={k}><span className="text-mute">{label(k)}</span> <span className="tnum text-silver">{x}</span></span>)}</p>}
                {e.note && <p className="mt-2 text-[13px] text-silver">{e.note}</p>}
                {e.photoId && e.comparability && (e.comparability.filterSuspected || Math.abs(e.comparability.yaw ?? 0) > 15) && <p className="mt-2 text-[12px] text-champagne">{t('prog.lowComparability')}</p>}
                <button className="btn btn-quiet btn-sm mt-3" onClick={() => void remove(e.id)}>{t('common.delete')}</button>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      {series.length > 0 && (
        <Section title={t('prog.trends')} aside={t('prog.trendsAside')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="series">
            {series.map(([k, pts]) => <Spark key={k} label={label(k)} points={pts} unit={UNIT(k)} />)}
          </div>
        </Section>
      )}
    </Page>
  );
}
