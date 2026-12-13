import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AESTHETICS } from '../../../shared/common';
import type { StyleProfileAi, StyleQuiz } from '../../../shared/schemas-style';
import { get, put } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import { NeedConsent } from '../components/Consent';
import { cx, ErrorNote, Meter, Notice, Page, Section, Spinner, useToast } from '../components/ui';

/** English colour names are what the outfit engine understands; the swatch hex only previews them. */
const PRESET: [string, string][] = [['black', '#111111'], ['charcoal', '#36393e'], ['grey', '#808285'], ['white', '#f5f5f2'], ['cream', '#efe6d2'], ['beige', '#d6c6a8'], ['camel', '#b58a54'], ['brown', '#5e4330'], ['burgundy', '#5a1f2b'], ['rust', '#a14a2a'], ['mustard', '#c99a2e'], ['olive', '#6b6b3a'], ['forest', '#254a33'], ['teal', '#1f6f73'], ['navy', '#1c2a47'], ['denim', '#43607f'], ['blue', '#2e5fa8'], ['lavender', '#a79bc9'], ['pink', '#d98ba3'], ['taupe', '#8b7e74']];
const OCC = ['work', 'dates', 'social', 'casual', 'formal', 'sport', 'travel'] as const;
const EMPTY: StyleQuiz = { liked: [], colours: [], dislikedColours: [], occasions: [], climate: 'temperate', lifestyle: 'office', budget: 'mid', undertone: 'unsure', contrast: 'unsure' };

function Multi<T extends string>({ legend, options, value, onChange, label, max }: { legend: string; options: readonly T[]; value: T[]; onChange: (v: T[]) => void; label: (o: T) => string; max?: number }) {
  return (
    <fieldset className="mb-7 border-0 p-0"><legend className="mb-2.5 text-[14px] text-bone">{legend}</legend>
      <div className="flex flex-wrap gap-2">{options.map((o) => { const on = value.includes(o); return <button key={o} type="button" aria-pressed={on} className={cx('chip chip-btn', on && 'chip-on')} onClick={() => onChange(on ? value.filter((x) => x !== o) : max && value.length >= max ? value : [...value, o])}>{label(o)}</button>; })}</div>
    </fieldset>
  );
}
function One<T extends string>({ legend, options, value, onChange, label }: { legend: string; options: readonly T[]; value: T; onChange: (v: T) => void; label: (o: T) => string }) {
  return (
    <fieldset className="mb-7 border-0 p-0"><legend className="mb-2.5 text-[14px] text-bone">{legend}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={legend}>{options.map((o) => <button key={o} type="button" role="radio" aria-checked={value === o} className={cx('chip chip-btn', value === o && 'chip-on')} onClick={() => onChange(o)}>{label(o)}</button>)}</div>
    </fieldset>
  );
}

export default function StyleProfile() {
  const t = useT();
  const toast = useToast();
  const r = useAsync(() => get<{ quiz: StyleQuiz | null; profile: StyleProfileAi | null }>('/api/style/profile'));
  const [quiz, setQuiz] = useState<StyleQuiz>(EMPTY);
  const [profile, setProfile] = useState<StyleProfileAi | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (r.data) { if (r.data.quiz) setQuiz(r.data.quiz); setProfile(r.data.profile); } }, [r.data]);

  const submit = async () => {
    setBusy(true); setErr(null); setNote(null);
    try {
      const out = await put<{ quiz: StyleQuiz; profile: StyleProfileAi | null; aiNote: string | null }>('/api/style/profile', { ...quiz, notes: quiz.notes?.trim() || undefined });
      setProfile(out.profile); setNote(out.aiNote); toast(t('sty.saved'));
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  const isOpen = (key: string, i: number) => (open === null ? i === 0 : open === key);
  const ranked = (profile?.aesthetics ?? []).slice().sort((a, b) => b.fit - a.fit);
  const set = <K extends keyof StyleQuiz>(k: K, v: StyleQuiz[K]) => setQuiz((q) => ({ ...q, [k]: v }));

  return (
    <Page title={<>{t('sty.title1')} <em className="not-italic text-champagne">{t('sty.title2')}</em></>} lead={t('sty.lead')}>
      <ErrorNote error={r.error} onRetry={() => void r.reload()} />
      {ranked.length > 0 && profile && (
        <Section title={t('sty.summary')} aside={<Link to="/wardrobe" className="underline decoration-champagne2 underline-offset-4">{t('sty.useIt')}</Link>}>
          <p className="display max-w-[52rem] text-[1.7rem] leading-snug md:text-[2.1rem]">{profile.summary}</p>
          <p className="mt-5 max-w-[44rem] text-[14.5px] text-silver">{profile.colourNote}</p>
          <ul className="m-0 mt-10 grid list-none gap-5 p-0" data-testid="aesthetics">
            {ranked.map((a, i) => (
              <li key={a.key} className="plate p-6">
                <button type="button" className="flex w-full flex-wrap items-center justify-between gap-4 text-left" aria-expanded={isOpen(a.key, i)} onClick={() => setOpen(isOpen(a.key, i) ? '' : a.key)}>
                  <span><span className="display text-[1.8rem] leading-none">{t(`aes.${a.key}` as Key)}</span>{i === 0 && <span className="chip chip-on ml-3">{t('sty.top')}</span>}</span>
                  <span className="flex items-center gap-4"><span className="flex">{a.palette.map((h, k) => <i key={h + k} className="-ml-1.5 block h-6 w-6 rounded-full border border-ink first:ml-0" style={{ background: h }} title={a.paletteNames[k]} />)}</span><span className="num w-24 text-right text-[1.2rem]">{t('sty.fit', { n: a.fit })}</span></span>
                </button>
                {isOpen(a.key, i) && (
                  <div className="mt-6 grid gap-8 border-t hair pt-6 md:grid-cols-2">
                    <div><p className="mb-4 text-[14.5px] text-silver">{a.why}</p><Meter value={a.fit} max={100} label={t(`aes.${a.key}` as Key)} />
                      <p className="micro mb-2 mt-6">{t('sty.palette')}</p><ul className="m-0 flex list-none flex-wrap gap-3 p-0">{a.palette.map((h, k) => <li key={h + k} className="flex items-center gap-2 text-[13px] text-silver"><i className="block h-5 w-5 rounded-full border border-white/20" style={{ background: h }} />{a.paletteNames[k]}</li>)}</ul>
                      <p className="micro mb-2 mt-6">{t('sty.rules')}</p><ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-silver">{a.silhouetteRules.map((x) => <li key={x}>{x}</li>)}</ul></div>
                    <div><p className="micro mb-2">{t('sty.formulas')}</p><ul className="m-0 list-none space-y-2 p-0 text-[14px]">{a.formulas.map((x) => <li key={x} className="border-l border-champagne2 pl-3">{x}</li>)}</ul>
                      {a.wear.length > 0 && <><p className="micro mb-2 mt-6">{t('sty.wear')}</p><ul className="list-disc space-y-1 pl-5 text-[13.5px] text-silver">{a.wear.map((x) => <li key={x}>{x}</li>)}</ul></>}
                      {a.avoid.length > 0 && <><p className="micro mb-2 mt-6">{t('sty.avoid')}</p><ul className="list-disc space-y-1 pl-5 text-[13.5px] text-silver">{a.avoid.map((x) => <li key={x}>{x}</li>)}</ul></>}</div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!profile && r.data?.quiz && !note && <Notice title={t('sty.noProfile')}>{t('sty.noProfileBody')}</Notice>}
      {note && <Notice kind="warn">{note}</Notice>}
      <Section title={ranked.length ? t('sty.rebuild') : t('sty.build')}>
        <NeedConsent scopes={['ai_transfer']}>
          <div className="max-w-[56rem]">
            <Multi legend={t('sty.liked')} options={AESTHETICS} value={quiz.liked} onChange={(v) => set('liked', v)} label={(o) => t(`aes.${o}` as Key)} />
            <fieldset className="mb-7 border-0 p-0"><legend className="mb-2.5 text-[14px] text-bone">{t('sty.colours')}</legend>
              <div className="flex flex-wrap gap-2">{PRESET.map(([n, h]) => { const on = quiz.colours.includes(n); return <button key={n} type="button" aria-pressed={on} className={cx('chip chip-btn', on && 'chip-on')} onClick={() => setQuiz((q) => ({ ...q, colours: on ? q.colours.filter((x) => x !== n) : [...q.colours, n].slice(0, 8), dislikedColours: q.dislikedColours.filter((x) => x !== n) }))}><i className="mr-1.5 inline-block h-3 w-3 rounded-full border border-white/25" style={{ background: h }} />{t(`qcol.${n}` as Key)}</button>; })}</div></fieldset>
            <fieldset className="mb-7 border-0 p-0"><legend className="mb-2.5 text-[14px] text-bone">{t('sty.disliked')}</legend>
              <div className="flex flex-wrap gap-2">{PRESET.map(([n, h]) => { const on = quiz.dislikedColours.includes(n); return <button key={n} type="button" aria-pressed={on} className={cx('chip chip-btn', on && 'chip-on')} onClick={() => setQuiz((q) => ({ ...q, dislikedColours: on ? q.dislikedColours.filter((x) => x !== n) : [...q.dislikedColours, n].slice(0, 8), colours: q.colours.filter((x) => x !== n) }))}><i className="mr-1.5 inline-block h-3 w-3 rounded-full border border-white/25" style={{ background: h }} />{t(`qcol.${n}` as Key)}</button>; })}</div></fieldset>
            <Multi legend={t('sty.occasions')} options={OCC} value={quiz.occasions} onChange={(v) => set('occasions', v)} label={(o) => t(`opt.${o}` as Key)} />
            <div className="grid gap-x-10 md:grid-cols-2">
              <One legend={t('sty.climate')} options={['cold', 'temperate', 'warm'] as const} value={quiz.climate} onChange={(v) => set('climate', v)} label={(o) => t(`opt.${o}` as Key)} />
              <One legend={t('sty.lifestyle')} options={['office', 'student', 'active', 'creative', 'remote'] as const} value={quiz.lifestyle} onChange={(v) => set('lifestyle', v)} label={(o) => t(`opt.${o}` as Key)} />
              <One legend={t('sty.budget')} options={['budget', 'mid', 'premium'] as const} value={quiz.budget} onChange={(v) => set('budget', v)} label={(o) => t(`opt.${o}` as Key)} />
              <One legend={t('sty.undertone')} options={['warm', 'cool', 'neutral', 'unsure'] as const} value={quiz.undertone} onChange={(v) => set('undertone', v)} label={(o) => t(`opt.${o}` as Key)} />
              <One legend={t('sty.contrast')} options={['low', 'medium', 'high', 'unsure'] as const} value={quiz.contrast} onChange={(v) => set('contrast', v)} label={(o) => t(`opt.${o}` as Key)} />
            </div>
            <label className="mb-7 block"><span className="mb-1 block text-[14px] text-bone">{t('sty.notes')}</span><textarea className="field min-h-[4.5rem]" maxLength={300} value={quiz.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /><span className="mt-1 block text-[12.5px] text-mute">{t('sty.notesHint')}</span></label>
            <ErrorNote error={err} />
            {busy && <p className="mb-4 flex items-center gap-2 text-[13.5px] text-silver" role="status"><Spinner />{t('sty.working')}</p>}
            <button className="btn btn-primary" disabled={busy} onClick={() => void submit()} data-testid="build-style">{busy ? <Spinner /> : ranked.length ? t('sty.rebuild') : t('sty.build')}</button>
          </div>
        </NeedConsent>
      </Section>
    </Page>
  );
}
