import { useState } from 'react';
import { INSTRUMENTS, scoreInstrument, type Instrument, type ScoreResult } from '../../../shared/instruments';
import type { LifestyleRecsAi } from '../../../shared/schemas-style';
import { get, post } from '../lib/api';
import { useApp } from '../lib/app';
import { useAsync } from '../lib/hooks';
import { pick, useLocale, useT, type Key } from '../lib/i18n';
import { NeedConsent } from '../components/Consent';
import { cx, Empty, ErrorNote, Meter, Notice, Page, Section, Spinner, useToast } from '../components/ui';
import { CrisisResources } from './Settings';

interface Latest { assessment: { id: string; scores: ScoreResult[]; recommendations: LifestyleRecsAi | null; elevated: boolean; createdAt: string } | null; supportive: boolean }
type Answers = Record<string, Record<string, number>>;

function InstrumentForm({ inst, a, onChange }: { inst: Instrument; a: Record<string, number>; onChange: (k: string, v: number) => void }) {
  const locale = useLocale();
  const t = useT();
  const answered = inst.items.filter((i) => a[i.id] !== undefined).length;
  return (
    <details className="plate-flat group" data-testid={`inst-${inst.id}`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4">
        <span><span className="block text-[15.5px]">{pick(inst.name, locale)}</span><span className="text-[12.5px] text-mute">{pick(inst.citation, locale)}</span></span>
        <span className="flex shrink-0 items-center gap-2">
          {!inst.validated && <span className="chip" title={t('life.ownCheck')}>{t('life.ownCheckShort')}</span>}
          <span className={cx('chip', answered === inst.items.length && 'chip-on')}>{answered}/{inst.items.length}</span>
        </span>
      </summary>
      <div className="border-t hair px-5 py-4">
        {inst.items.map((it) => (
          <fieldset key={it.id} className="mb-5 border-0 p-0">
            <legend className="mb-2 text-[14px] text-bone">{pick(it.text, locale)}</legend>
            {inst.kind === 'ipaq' ? (
              <input type="number" inputMode="numeric" min={0} max={it.id.endsWith('days') ? 7 : it.id === 'sit_h' ? 24 : 600} aria-label={pick(it.text, locale)} className="field max-w-[8rem] tnum" value={a[it.id] ?? ''} onChange={(e) => e.target.value !== '' && onChange(it.id, Number(e.target.value))} />
            ) : (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={pick(it.text, locale)}>
                {inst.options.map((o, v) => <button key={v} type="button" role="radio" aria-checked={a[it.id] === v} className={cx('chip chip-btn', a[it.id] === v && 'chip-on')} onClick={() => onChange(it.id, v)}>{pick(o, locale)}</button>)}
              </div>
            )}
          </fieldset>
        ))}
      </div>
    </details>
  );
}

export default function Lifestyle() {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const { refresh } = useApp();
  const r = useAsync(() => get<Latest>('/api/lifestyle/latest'));
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const done = INSTRUMENTS.filter((i) => answers[i.id] && scoreInstrument(i, answers[i.id]!) !== null);
  const a = r.data?.assessment;

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const payload: Answers = Object.fromEntries(done.map((i) => [i.id, answers[i.id]!]));
      const res = await post<{ aiNote: string | null; supportive: boolean }>('/api/lifestyle', { answers: payload, ...(notes.trim() ? { notes: notes.trim() } : {}) });
      setAiNote(res.aiNote); setNotes(''); await r.reload(); await refresh();
      toast(t('life.done'));
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  const toRoadmap = async (index: number) => { if (!a) return; await post('/api/roadmap/from-lifestyle', { assessmentId: a.id, index }); toast(t('life.added')); };

  return (
    <Page title={<>{t('life.title1')} <em className="not-italic text-champagne">{t('life.title2')}</em></>} lead={t('life.lead')}>
      <ErrorNote error={r.error} onRetry={() => void r.reload()} />
      {(a?.elevated || r.data?.supportive) && <div className="mb-8"><Notice kind="warn">{t('life.supportiveNote')}</Notice><CrisisResources /></div>}
      {a && (
        <Section title={t('life.results')} aside={new Date(a.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}>
          <ul className="stagger m-0 grid list-none gap-4 p-0 md:grid-cols-2" data-testid="life-scores">
            {a.scores.map((s) => (
              <li key={s.id} className="plate-flat p-5"><div className="mb-3 flex items-baseline justify-between gap-3"><span className="text-[15px]">{pick(INSTRUMENTS.find((i) => i.id === s.id)!.name, locale)}</span><span className="num text-[1.7rem]">{s.percent}<span className="text-[0.9rem] text-mute">%</span></span></div><Meter value={s.percent} max={100} label={s.id} /><p className={cx('mt-3 text-[13.5px]', s.flag ? 'text-champagne' : 'text-silver')}>{pick(s.label, locale)}</p></li>
            ))}
          </ul>
          {a.recommendations && (
            <div className="mt-10">
              <p className="display mb-5 max-w-[46rem] text-[1.5rem]">{a.recommendations.summary}</p>
              {a.recommendations.supportNote && <Notice>{a.recommendations.supportNote}</Notice>}
              <ul className="m-0 list-none border-b hair p-0">{a.recommendations.recommendations.map((rec, i) => (
                <li key={rec.title} className="grid gap-4 border-t hair py-5 md:grid-cols-[1fr_auto]"><div><p className="text-[16px]">{rec.title} <span className="chip ml-2">{rec.dimension}</span></p><p className="mt-1 text-[14px] text-silver">{rec.why}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] text-silver">{rec.how.map((h) => <li key={h}>{h}</li>)}</ul></div><button className="btn btn-sm self-start" onClick={() => void toRoadmap(i)}>{t('life.toRoadmap')}</button></li>
              ))}</ul>
            </div>
          )}
          {aiNote && <Notice>{aiNote}</Notice>}
        </Section>
      )}
      <Section title={a ? t('life.again') : t('life.start')} aside={t('life.disclaimer')}>
        <NeedConsent scopes={['ai_transfer']}>
          <div className="grid gap-3">
            {INSTRUMENTS.map((inst) => <InstrumentForm key={inst.id} inst={inst} a={answers[inst.id] ?? {}} onChange={(k, v) => setAnswers((s) => ({ ...s, [inst.id]: { ...(s[inst.id] ?? {}), [k]: v } }))} />)}
          </div>
          <label className="mt-6 block max-w-[40rem]">
            <span className="mb-1 block text-[13.5px] text-silver">{t('life.notes')}</span>
            <textarea className="field min-h-[5rem]" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="life-notes" />
            <span className="mt-1 block text-[12.5px] text-mute">{t('life.notesHint')}</span>
          </label>
          <ErrorNote error={err} />
          <div className="mt-6 flex items-center gap-4"><button className="btn btn-primary" disabled={busy || done.length === 0} onClick={() => void submit()} data-testid="score-lifestyle">{busy ? <Spinner /> : t('life.score', { n: done.length })}</button><span className="text-[13px] text-mute">{t('life.partial')}</span></div>
        </NeedConsent>
      </Section>
      {!a && !r.loading && <Empty title={t('life.empty')} />}
    </Page>
  );
}
