import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { RoadmapItemView, StoredAnalysis } from '../../../shared/schemas-analysis';
import { get, patch, post } from '../lib/api';
import { useApp } from '../lib/app';
import { useAsync, useJob } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import { NeedConsent } from '../components/Consent';
import { cx, Empty, ErrorNote, Meter, Notice, Page, Progress, Section, useToast } from '../components/ui';

interface RoadmapRes { items: RoadmapItemView[]; summary: string | null; generation: number | null; progress: { done: number; total: number }; hardmaxxHidden: boolean }
const HORIZONS = ['immediate', 'short', 'long'] as const;
const STATUSES = ['todo', 'doing', 'done'] as const;

function Item({ it, onStatus, supportive }: { it: RoadmapItemView; onStatus: (s: RoadmapItemView['status']) => void; supportive: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <li className={cx('border-t hair', it.status === 'done' && 'opacity-60')} data-testid="roadmap-item">
      <div className="grid grid-cols-[1fr_auto] items-start gap-4 py-4 md:grid-cols-[1fr_auto_auto]">
        <button className="text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[16.5px]">{it.title}</span>
            {it.hardmaxx && <span className="chip chip-on" data-testid="hardmaxx-chip">{t('road.specialist')}</span>}
          </span>
          <span className="mt-1 block text-[13.5px] text-silver">{it.what}</span>
          <span className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-mute">
            <span>{t(`cat.${it.category}` as Key)}</span>
            {it.unrated ? (
              <span data-testid="unrated">{t('road.unrated')}</span>
            ) : (
              <>
                <span>{it.costMax === 0 ? t('road.free') : it.costMin === it.costMax ? `${it.costMax} ${it.currency}` : t('road.cost', { min: it.costMin, max: it.costMax, cur: it.currency })}</span>
                <span>{t('road.effort', { n: it.difficulty })}</span>
                <span>{it.timeToEffect}</span>
              </>
            )}
            <span>{t(`evid.${it.evidenceLevel}` as Key)}</span>
          </span>
        </button>
        {!supportive && !it.unrated && (
          <div className="hidden w-36 md:block" title={t('road.impactHint')}>
            <p className="mb-1.5 flex items-baseline justify-end gap-2 whitespace-nowrap"><span className="micro">{t('road.impact')}</span><span className="num text-[1.35rem] leading-none text-bone">{it.impact.score.toFixed(0)}</span><span className="tnum text-[11.5px] text-mute">{it.impact.low.toFixed(0)}–{it.impact.high.toFixed(0)}</span></p>
            <Meter value={it.impact.score} low={it.impact.low} high={it.impact.high} label={t('road.impact')} />
          </div>
        )}
        <div role="group" aria-label={t('road.status')} className="flex overflow-hidden rounded-[3px] border border-line2 text-[12px]">
          {STATUSES.map((s) => (
            <button key={s} aria-pressed={it.status === s} onClick={() => onStatus(s)} className={cx('px-2.5 py-1.5 transition-colors', it.status === s ? 'bg-bone text-ink' : 'text-silver hover:bg-white/5')}>{t(`road.s.${s}` as Key)}</button>
          ))}
        </div>
      </div>
      {open && (
        <div className="rise grid gap-6 pb-6 md:grid-cols-2">
          <div><p className="micro mb-2">{t('road.why')}</p><p className="mb-4 text-[14.5px] text-silver">{it.why}</p>
            {it.linkedFeature && <p className="text-[13px] text-mute">{t('road.linked')} <Link to="/face" className="text-champagne underline underline-offset-4">{t(`feat.${it.linkedFeature}` as Key)}</Link></p>}</div>
          <div><p className="micro mb-2">{t('road.how')}</p><ol className="mb-4 list-decimal space-y-1.5 pl-5 text-[14px] text-silver">{it.how.map((h) => <li key={h}>{h}</li>)}</ol>
            {it.safety.length > 0 && (<><p className="micro mb-2 text-champagne">{t('road.safety')}</p><ul className="list-disc space-y-1 pl-5 text-[13.5px] text-bone">{it.safety.map((s) => <li key={s}>{s}</li>)}</ul></>)}</div>
        </div>
      )}
    </li>
  );
}

export default function Roadmap() {
  const t = useT();
  const { user } = useApp();
  const toast = useToast();
  const r = useAsync(() => get<RoadmapRes>('/api/roadmap'));
  const analysis = useAsync(() => get<{ analysis: StoredAnalysis | null }>('/api/analysis/latest'));
  const job = useJob();
  const [cat, setCat] = useState<string | null>(null);
  const [onlyEvidence, setOnlyEvidence] = useState(false);
  const items = r.data?.items ?? [];
  const cats = useMemo(() => [...new Set(items.map((i) => i.category))], [items]);
  const shown = items.filter((i) => (!cat || i.category === cat) && (!onlyEvidence || i.evidenceLevel !== 'aesthetic-opinion'));
  const pct = r.data && r.data.progress.total ? r.data.progress.done / r.data.progress.total : 0;

  const generate = async () => { const d = await job.run(() => post<{ jobId: string }>('/api/roadmap/generate')); if (d) { await r.reload(); toast(t('road.ready')); } };
  const setStatus = async (id: string, status: RoadmapItemView['status']) => {
    r.set(r.data ? { ...r.data, items: r.data.items.map((i) => (i.id === id ? { ...i, status } : i)) } : null);
    try { await patch(`/api/roadmap/items/${id}`, { status }); await r.reload(); } catch { await r.reload(); }
  };

  return (
    <Page title={<>{t('road.title1')} <em className="not-italic text-champagne">{t('road.title2')}</em></>} lead={t('road.lead')}
      actions={<>{items.length > 0 && <a className="btn" href="/api/roadmap/export.html" target="_blank" rel="noreferrer">{t('common.print')}</a>}<button className="btn btn-primary" onClick={() => void generate()} disabled={job.running || !analysis.data?.analysis} data-testid="generate-roadmap">{items.length ? t('road.regenerate') : t('road.generate')}</button></>}>
      <ErrorNote error={r.error} onRetry={() => void r.reload()} />
      <ErrorNote error={job.error} />
      {job.running && <Progress value={job.progress} stage={job.stage ?? t('road.planning')} />}
      <NeedConsent scopes={['ai_transfer']}>
        {!analysis.loading && !analysis.data?.analysis && <Notice kind="warn" action={<Link to="/face" className="btn btn-sm">{t('nav.face')}</Link>}>{t('road.needAnalysis')}</Notice>}
        {r.data?.hardmaxxHidden && <Notice>{t('road.hardmaxxHidden')}</Notice>}
        {!r.loading && items.length === 0 && !job.running && <Empty title={t('road.empty')} body={t('road.emptyBody')} />}
        {items.length > 0 && (
          <>
            <div className="mb-10 grid gap-8 md:grid-cols-[1.6fr_1fr]">
              {r.data?.summary && <p className="display text-[1.55rem] leading-snug text-bone md:text-[1.9rem]">{r.data.summary}</p>}
              <div className="plate-flat self-start p-5"><p className="micro mb-2">{t('road.progress')}</p><p className="num text-[2.4rem] leading-none">{r.data!.progress.done}<span className="text-mute"> / {r.data!.progress.total}</span></p><div className="meter mt-3"><i style={{ width: `${pct * 100}%` }} /></div></div>
            </div>
            <div className="mb-8 flex flex-wrap items-center gap-2" role="group" aria-label={t('road.filter')}>
              <button className={cx('chip chip-btn', !cat && 'chip-on')} onClick={() => setCat(null)}>{t('road.all')}</button>
              {cats.map((c) => <button key={c} className={cx('chip chip-btn', cat === c && 'chip-on')} onClick={() => setCat(cat === c ? null : c)}>{t(`cat.${c}` as Key)}</button>)}
              <label className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-silver"><input type="checkbox" className="accent-[#cdb48a]" checked={onlyEvidence} onChange={(e) => setOnlyEvidence(e.target.checked)} />{t('road.onlyEvidence')}</label>
            </div>
            {HORIZONS.map((h) => {
              const list = shown.filter((i) => i.horizon === h).sort((a, b) => b.priority - a.priority);
              if (!list.length) return null;
              return (
                <Section key={h} title={t(`road.h.${h}` as Key)} aside={t(`road.h.${h}.when` as Key)}>
                  <ul className="m-0 list-none border-b hair p-0">{list.map((it) => <Item key={it.id} it={it} supportive={Boolean(user?.supportive)} onStatus={(s) => void setStatus(it.id, s)} />)}</ul>
                </Section>
              );
            })}
            <p className="mt-6 text-[12.5px] text-mute">{t('common.notMedical')}</p>
          </>
        )}
      </NeedConsent>
    </Page>
  );
}
