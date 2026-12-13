import { useState } from 'react';
import { Link } from 'react-router';
import { FEATURE_KEYS, type FeatureKey, type StoredAnalysis, type StoredFeature } from '../../../shared/schemas-analysis';
import { get, post } from '../lib/api';
import { useApp } from '../lib/app';
import { useAsync, useJob } from '../lib/hooks';
import { useLocale, useT, type Key } from '../lib/i18n';
import type { PhotoView } from '../lib/types';
import { NeedConsent } from '../components/Consent';
import { PhotoCapture } from '../components/PhotoCapture';
import { cx, Empty, ErrorNote, Meter, Page, Photo, Progress, Section } from '../components/ui';

const fmt = (n: number | null | undefined) => (n == null ? '–' : n.toFixed(1));

function Overlay({ a, active }: { a: StoredAnalysis; active: FeatureKey | null }) {
  const anns = a.annotations.filter((x) => x.view === 'front');
  if (!anns.length) return null;
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 z-[4] h-full w-full" aria-hidden>
      {anns.map((an, i) => {
        const on = !active || an.feature === active;
        const stroke = on ? '#cdb48a' : '#ece8e0';
        const op = on ? (active ? 0.95 : 0.55) : 0.12;
        const pts = an.points.map((p) => `${p.x},${p.y}`).join(' ');
        return (
          <g key={i} opacity={op} vectorEffect="non-scaling-stroke">
            {an.kind === 'region' && <polygon points={pts} fill={on && active ? 'rgb(205 180 138 / .12)' : 'none'} stroke={stroke} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />}
            {an.kind === 'line' && <polyline points={pts} fill="none" stroke={stroke} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />}
            {an.points.map((p, k) => <ellipse key={k} cx={p.x} cy={p.y} rx="0.006" ry="0.0048" fill={stroke} />)}
          </g>
        );
      })}
    </svg>
  );
}

function FeatureRow({ f, open, onToggle, hidden }: { f: StoredFeature; open: boolean; onToggle: () => void; hidden: boolean }) {
  const t = useT();
  return (
    <li className="border-t hair" data-testid={`feature-${f.key}`}>
      <button className="grid w-full grid-cols-[1fr_auto] items-center gap-x-5 gap-y-2 py-4 text-left md:grid-cols-[11rem_1fr_9rem_auto]" onClick={onToggle} aria-expanded={open}>
        <span className="text-[16px]">{t(`feat.${f.key}` as Key)}</span>
        <span className="order-3 col-span-2 md:order-none md:col-span-1">
          {f.notAssessable ? <span className="text-[13px] text-mute">{t('face.notAssessable')}</span> : hidden ? <span className="text-[13px] text-mute">{t('face.hidden')}</span> : <Meter value={f.score} low={f.low} high={f.high} label={`${t(`feat.${f.key}` as Key)} ${fmt(f.score)}`} />}
        </span>
        <span className="tnum text-right text-[15px]">
          {f.notAssessable || hidden ? '' : <><span className="num text-[1.5rem]">{fmt(f.score)}</span><span className="ml-1 text-[12px] text-mute">± {fmt(f.uncertainty)}</span></>}
        </span>
        <span aria-hidden className={cx('text-mute transition-transform', open && 'rotate-90')}>›</span>
      </button>
      {open && (
        <div className="rise grid gap-6 pb-6 md:grid-cols-[1.4fr_1fr]">
          <div>
            <p className="mb-3 text-[15px] leading-relaxed text-bone">{f.summary}</p>
            {f.reason && <p className="mb-3 text-[13.5px] text-champagne">{f.reason}</p>}
            {f.evidence.length > 0 && (<><p className="micro mb-2">{t('face.evidence')}</p><ul className="mb-4 list-disc space-y-1 pl-5 text-[14px] text-silver">{f.evidence.map((e) => <li key={e}>{e}</li>)}</ul></>)}
            {f.geometryNote && <p className="mb-3 border-l border-champagne2 pl-3 text-[13.5px] text-silver"><span className="micro mr-2">{t('face.measured')}</span>{f.geometryNote}</p>}
          </div>
          <div className="text-[13.5px] text-silver">
            <div className="mb-3 flex flex-wrap gap-2">
              <span className="chip">{t('face.confidence', { level: t(`level.${f.confidence}` as Key) })}</span>
              <span className="chip">{t(`change.${f.changeability}` as Key)}</span>
              <span className="chip">{t(`evid.${f.evidenceLevel}` as Key)}</span>
            </div>
            {f.achievableChange && <p className="mb-3"><span className="micro mr-2">{t('face.achievable')}</span>{f.achievableChange}</p>}
            {f.recommendations.length > 0 && <ul className="list-disc space-y-1 pl-5">{f.recommendations.map((r) => <li key={r}>{r}</li>)}</ul>}
            {f.samples.length > 1 && !hidden && <p className="mt-3 text-[12.5px] text-mute">{t('face.samples', { n: f.samples.length, values: f.samples.map((s) => s.toFixed(1)).join(', ') })}</p>}
          </div>
        </div>
      )}
    </li>
  );
}

function Results({ a }: { a: StoredAnalysis }) {
  const t = useT();
  const [open, setOpen] = useState<FeatureKey | null>(null);
  const hidden = a.scoresHidden;
  const order = FEATURE_KEYS.map((k) => a.features.find((f) => f.key === k)).filter((x): x is StoredFeature => Boolean(x));
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,420px)_1fr]" data-testid="analysis-results">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="frame stage" style={{ aspectRatio: '4/5' }}>
          <Photo id={a.photoIds.front} alt={t('face.frontAlt')} className="h-full w-full" />
          <Overlay a={a} active={open} />
        </div>
        <p className="micro mt-2">{t('face.plate', { v: a.version })} {open ? `· ${t(`feat.${open}` as Key)}` : ''}</p>
        {a.geometry && (
          <dl className="plate-flat mt-5 grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-[13px]" data-testid="geometry-panel">
            <dt className="micro col-span-2">{t('face.measuredInBrowser')}</dt>
            <dt className="text-mute">{t('geo.symmetry')}</dt><dd className="tnum text-right">{a.geometry.symmetryDeviationPct.toFixed(1)}%</dd>
            <dt className="text-mute">{t('geo.thirds')}</dt><dd className="tnum text-right">{(a.geometry.thirds.upper * 100).toFixed(0)} / {(a.geometry.thirds.middle * 100).toFixed(0)} / {(a.geometry.thirds.lower * 100).toFixed(0)}</dd>
            <dt className="text-mute">{t('geo.fwhr')}</dt><dd className="tnum text-right">{a.geometry.fwhr.toFixed(2)}</dd>
            <dt className="text-mute">{t('geo.canthal')}</dt><dd className="tnum text-right">{a.geometry.canthalTiltDegRight.toFixed(1)}° / {a.geometry.canthalTiltDegLeft.toFixed(1)}°</dd>
            <dt className="text-mute">{t('geo.tilt')}</dt><dd className="tnum text-right">{a.geometry.rollDeg.toFixed(1)}°</dd>
          </dl>
        )}
      </div>
      <div>
        <div className="mb-10">
          <h2 className="display mb-4 text-[2.1rem] leading-[1.08] md:text-[2.7rem]">{a.headline}</h2>
          <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
            {!hidden && a.overallScore != null && (
              <div><p className="micro mb-1">{t('face.overall')}</p><p className="num text-[3.6rem] leading-none" data-testid="overall-score">{fmt(a.overallScore)}<span className="ml-2 text-[1.1rem] text-mute">± {fmt(a.overallUncertainty)}</span></p></div>
            )}
            <p className="max-w-[34rem] flex-1 text-[15px] leading-relaxed text-silver">{a.overall}</p>
          </div>
          {!hidden && <p className="mt-4 text-[12.5px] text-mute">{t('face.calibration')}</p>}
        </div>
        {a.comparison && (
          <Section title={t('face.changes', { v: a.comparison.previousVersion })}>
            <p className="mb-4 text-[14px] text-silver">{a.comparison.summary}</p>
            {!a.comparison.comparable && <p className="mb-3 text-[13.5px] text-champagne">{t('face.notComparable')} {a.comparison.reasons.join(' ')}</p>}
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {a.comparison.deltas.filter((d) => d.verdict !== 'n/a').map((d) => (
                <li key={d.key} className={cx('chip', d.verdict === 'likely-change' && 'chip-on')}>{t(`feat.${d.key}` as Key)} {d.delta != null && d.verdict !== 'not-comparable' ? `${d.delta > 0 ? '+' : ''}${d.delta.toFixed(1)}` : ''} · {t(`delta.${d.verdict}` as Key)}</li>
              ))}
            </ul>
          </Section>
        )}
        <ul className="m-0 list-none border-b hair p-0" aria-label={t('face.features')}>
          {order.map((f) => <FeatureRow key={f.key} f={f} hidden={hidden} open={open === f.key} onToggle={() => setOpen(open === f.key ? null : f.key)} />)}
        </ul>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div className="plate-flat p-5"><p className="micro mb-3">{t('face.limits')}</p><ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-silver">{[...a.limitations, ...a.safetyNotes].map((l) => <li key={l}>{l}</li>)}</ul></div>
          <div className="plate-flat p-5"><p className="micro mb-3">{t('face.how')}</p><p className="text-[13.5px] text-silver">{t('face.howBody', { n: a.ensemble.samples, model: a.ensemble.model })}</p><p className="mt-3 text-[13px] text-mute">{t('common.notMedical')}</p></div>
        </div>
        <div className="mt-8 flex flex-wrap gap-3"><Link to="/roadmap" className="btn btn-primary">{t('face.toRoadmap')}</Link><Link to="/grooming" className="btn">{t('face.toGrooming')}</Link></div>
      </div>
    </div>
  );
}

interface HistoryRow { id: string; version: number; createdAt: string; headline: string; overallScore: number | null; overallUncertainty: number | null; scoresHidden: boolean }

/** Every earlier run stays reachable: the list comes from GET /api/analysis, one entry opens through GET /api/analysis/:id. */
function History({ rows, shownId, latestId, onPick }: { rows: HistoryRow[]; shownId: string; latestId: string; onPick: (id: string | null) => void }) {
  const t = useT();
  const locale = useLocale();
  return (
    <Section title={t('face.history')} aside={t('face.history.aside')}>
      <ul className="m-0 list-none p-0" data-testid="analysis-history">
        {rows.map((h) => {
          const current = h.id === shownId;
          return (
            <li key={h.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-t hair py-3 text-[14px] md:grid-cols-[9rem_8rem_1fr_9rem_auto]" data-testid="history-item" aria-current={current ? 'true' : undefined}>
              <span className="micro">{t('face.plate', { v: h.version })}</span>
              <span className="text-mute">{new Date(h.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span className="order-3 col-span-2 min-w-0 truncate text-silver md:order-none md:col-span-1">{h.headline}</span>
              <span className="tnum text-mute md:text-right">{h.scoresHidden ? t('face.history.hidden') : `${fmt(h.overallScore)} ± ${fmt(h.overallUncertainty)}`}</span>
              <button className="btn btn-quiet btn-sm" disabled={current} onClick={() => onPick(h.id === latestId ? null : h.id)} data-testid="history-view">{current ? t('face.history.viewing') : t('face.history.view')}</button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export default function Face() {
  const t = useT();
  const { user } = useApp();
  const latest = useAsync(() => get<{ analysis: StoredAnalysis | null }>('/api/analysis/latest'));
  const photos = useAsync(() => get<{ photos: PhotoView[] }>('/api/photos?kind=face'));
  const history = useAsync(() => get<{ analyses: HistoryRow[] }>('/api/analysis'));
  const [pick, setPick] = useState<string | null>(null);
  const picked = useAsync(async () => (pick ? (await get<{ analysis: StoredAnalysis }>(`/api/analysis/${pick}`)).analysis : null), [pick]);
  const [ids, setIds] = useState<{ front?: string; side?: string; quarter?: string }>({});
  const job = useJob();
  const a = latest.data?.analysis ?? null;
  const viewed = pick && picked.data && picked.data.id === pick ? picked.data : a;
  const [capture, setCapture] = useState(false);
  const showCapture = capture || (!latest.loading && !a);
  const lastFront = photos.data?.photos.filter((p) => p.pose === 'front').at(0)?.id;

  const analyse = async () => {
    const front = ids.front ?? lastFront;
    if (!front) return;
    const done = await job.run(() => post<{ jobId: string }>('/api/analysis', { frontPhotoId: front, ...(ids.side ? { sidePhotoId: ids.side } : {}), ...(ids.quarter ? { quarterPhotoId: ids.quarter } : {}) }));
    if (done) { setCapture(false); setIds({}); setPick(null); await Promise.all([latest.reload(), history.reload(), photos.reload()]); }
  };

  return (
    <Page title={<>{t('face.title1')} <em className="not-italic text-champagne">{t('face.title2')}</em></>} lead={t('face.lead')} actions={a && !showCapture ? <button className="btn" onClick={() => setCapture(true)}>{t('face.newAnalysis')}</button> : undefined}>
      <ErrorNote error={latest.error} onRetry={() => void latest.reload()} />
      <NeedConsent scopes={['biometric', 'ai_transfer']}>
        {showCapture && (
          <Section title={t('face.capture')} aside={t('face.captureAside')}>
            <div className="grid gap-6 md:grid-cols-3">
              <PhotoCapture kind="face" guide="front" label={t('face.slot.front')} hint={t('face.slot.frontHint')} onAccepted={(p) => setIds((s) => ({ ...s, front: p.id }))} />
              <PhotoCapture kind="face" guide="left" label={t('face.slot.side')} hint={t('face.slot.sideHint')} onAccepted={(p) => setIds((s) => ({ ...s, side: p.id }))} />
              <PhotoCapture kind="face" guide="quarter" label={t('face.slot.quarter')} hint={t('face.slot.quarterHint')} onAccepted={(p) => setIds((s) => ({ ...s, quarter: p.id }))} />
            </div>
            <ul className="mt-6 grid list-none gap-1.5 p-0 text-[13.5px] text-silver md:grid-cols-2">{(['face.tip1', 'face.tip2', 'face.tip3', 'face.tip4'] as const).map((k) => <li key={k} className="flex gap-3"><span className="mt-[10px] h-px w-3 shrink-0 bg-champagne" />{t(k)}</li>)}</ul>
            <div className="mt-8">
              {job.running && <Progress value={job.progress} stage={job.stage ?? t('face.analysing')} />}
              <ErrorNote error={job.error} />
              {!job.running && (
                <div className="flex flex-wrap items-center gap-3">
                  <button className="btn btn-primary" onClick={() => void analyse()} disabled={!ids.front && !lastFront} data-testid="run-analysis">{t('face.run')}</button>
                  {!ids.front && lastFront && <span className="text-[13px] text-mute">{t('face.reuse')}</span>}
                  {a && <button className="btn btn-quiet" onClick={() => setCapture(false)}>{t('common.cancel')}</button>}
                </div>
              )}
            </div>
          </Section>
        )}
        {a && viewed && !showCapture && (
          <>
            {viewed.id !== a.id && (
              <div className="mb-8 flex flex-wrap items-center gap-4" data-testid="viewing-older">
                <span className="chip chip-on">{t('face.plate', { v: viewed.version })}</span>
                <button className="btn btn-sm" onClick={() => setPick(null)}>{t('face.history.latest')}</button>
              </div>
            )}
            <Results key={viewed.id} a={viewed} />
            {(history.data?.analyses.length ?? 0) > 1 && <div className="mt-14"><History rows={history.data!.analyses} shownId={viewed.id} latestId={a.id} onPick={setPick} /></div>}
          </>
        )}
        {!a && !showCapture && !latest.loading && <Empty title={t('face.empty')} />}
      </NeedConsent>
      {user?.supportive && <p className="mt-6 text-[13px] text-mute">{t('face.supportiveNote')}</p>}
    </Page>
  );
}
