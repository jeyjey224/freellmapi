import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { THRESHOLDS } from '../../../shared/lock';
import { del, get, patch, post } from '../lib/api';
import { useAsync, useJob } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import type { PhotoView, TryOnView } from '../lib/types';
import { SLOT_OF, useItems } from '../lib/wardrobe';
import { Compare } from '../components/Compare';
import { NeedConsent } from '../components/Consent';
import { Icon } from '../components/icons';
import { PhotoCapture } from '../components/PhotoCapture';
import { cx, Empty, ErrorNote, Frame, Notice, Page, Photo, Progress, Seal, Section, useToast } from '../components/ui';
import { Cutout } from './wardrobe/Closet';

function Gauge({ label, value, limit, better, fmt = (n: number) => n.toFixed(2) }: { label: string; value: number | null; limit: number; better: 'higher' | 'lower'; fmt?: (n: number) => string }) {
  if (value == null) return null;
  const ok = better === 'higher' ? value >= limit : value <= limit;
  const max = better === 'higher' ? 1 : limit * 2;
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <li className="grid grid-cols-[8.5rem_1fr_3rem] items-center gap-3 text-[12.5px]">
      <span className="text-silver">{label}</span>
      <span className="relative block h-[3px] rounded-sm bg-white/10"><i className={cx('absolute inset-y-0 left-0 rounded-sm', ok ? 'bg-bone' : 'bg-alert')} style={{ width: pct(value) }} /><b className="absolute -top-1 h-[11px] w-px bg-champagne" style={{ left: pct(limit) }} title={fmt(limit)} /></span>
      <span className={cx('tnum text-right', ok ? 'text-bone' : 'text-alert')}>{fmt(value)}</span>
    </li>
  );
}

function Verdict({ v }: { v: TryOnView }) {
  const t = useT();
  const ok = v.status === 'verified';
  const checks = v.verdict ? ([['identityPreserved', 'lock.identity'], ['bodyUnaltered', 'lock.body'], ['garmentFidelity', 'lock.garment'], ['backgroundPreserved', 'lock.background']] as const) : [];
  return (
    <div className="plate p-6" data-testid="identity-verdict" data-status={v.status}>
      <div className="mb-5 flex items-center gap-4">
        <Seal ok={v.status !== 'withheld'} />
        <div>
          <p className="micro">{t('lock.title')}</p>
          <p className={cx('display text-[1.9rem] leading-none', ok ? 'text-champagne' : v.status === 'warning' ? 'text-bone' : 'text-alert')}>{t(`lock.${v.status}` as Key)}</p>
        </div>
      </div>
      <p className="mb-5 text-[14px] text-silver">{v.status === 'verified' ? (v.attempts <= 1 ? t('lock.verifiedFirst') : t('lock.verifiedBody', { n: v.attempts })) : v.warning}</p>
      {v.verdict && (
        <ul className="m-0 mb-5 list-none space-y-2.5 p-0">
          {checks.map(([k, label]) => { const c = v.verdict![k]; return (
            <li key={k} className="grid grid-cols-[1.2rem_1fr] gap-x-3 text-[13.5px]"><span className={c.ok ? 'text-champagne' : 'text-alert'}><Icon name={c.ok ? 'check' : 'trash'} size={15} /></span><span><span className="text-bone">{t(label as Key)}</span> <span className="text-mute">{Math.round(c.confidence * 100)}%</span><br /><span className="text-silver">{c.reason}</span></span></li>
          ); })}
        </ul>
      )}
      {v.similarity && (
        <ul className="m-0 mb-4 list-none space-y-2.5 border-t hair p-0 pt-4" aria-label={t('lock.metrics')}>
          <Gauge label={t('lock.headSsim')} value={v.similarity.headSsim} limit={THRESHOLDS.headSsim} better="higher" />
          <Gauge label={t('lock.headHist')} value={v.similarity.headHistDistance} limit={THRESHOLDS.headHist} better="lower" />
          <Gauge label={t('lock.headPhash')} value={v.similarity.headPhashDistance} limit={THRESHOLDS.headPhash} better="lower" fmt={(n) => String(Math.round(n))} />
          <Gauge label={t('lock.bgSsim')} value={v.similarity.backgroundSsim} limit={THRESHOLDS.backgroundSsim} better="higher" />
          <li className="text-[12px] text-mute">{t('lock.rawDrift', { v: v.similarity.rawHeadSsim.toFixed(2) })}</li>
        </ul>
      )}
      {v.attemptLog.length > 1 && (
        <details className="text-[13px] text-silver"><summary className="cursor-pointer text-mute">{t('lock.attempts', { n: v.attemptLog.length })}</summary>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">{v.attemptLog.map((a) => <li key={a.attempt}>{a.passed ? t('lock.attemptPassed') : a.reasons.slice(0, 2).join(' ') || t('lock.attemptFailed')}</li>)}</ol>
        </details>
      )}
      <p className="mt-4 text-[12px] text-mute">{t('lock.how')}</p>
    </div>
  );
}

export default function Tryon() {
  const t = useT();
  const toast = useToast();
  const items = useItems();
  const bodies = useAsync(() => get<{ photos: PhotoView[] }>('/api/photos?kind=body'));
  const gallery = useAsync(() => get<{ tryons: TryOnView[] }>('/api/tryon'));
  const [person, setPerson] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<string, string>>({});
  const [active, setActive] = useState<string | null>(null);
  const job = useJob<{ tryonId: string; status: string }>();
  const photos = bodies.data?.photos ?? [];
  const personId = person ?? photos[0]?.id ?? null;
  // Full-body photos are tall: follow the photo's own proportions (within reason) and keep the head in frame.
  const pp = photos.find((p) => p.id === personId);
  const stageRatio = Math.min(0.8, Math.max(0.5, pp ? pp.width / pp.height : 0.75));
  const tryons = gallery.data?.tryons ?? [];
  const current = tryons.find((x) => x.id === active) ?? null;
  const chosen = Object.values(sel);

  useEffect(() => { if (!active && tryons[0]) setActive(tryons[0].id); }, [tryons, active]);
  const byId = useMemo(() => new Map(items.items.map((i) => [i.id, i])), [items.items]);

  const toggle = (id: string, cat: string) => {
    const slot = SLOT_OF[cat]!;
    setSel((s) => { const n = { ...s }; if (n[slot] === id) delete n[slot]; else n[slot] = id; return n; });
  };
  const run = async () => {
    if (!personId || !chosen.length) return;
    const done = await job.run(() => post<{ jobId: string }>('/api/tryon', { personPhotoId: personId, itemIds: chosen }));
    if (done) { await gallery.reload(); setActive(done.result.tryonId); toast(t(`lock.toast.${done.result.status}` as Key)); }
  };
  const fav = async (x: TryOnView) => { await patch(`/api/tryon/${x.id}`, { favourite: !x.favourite }); await gallery.reload(); };
  const remove = async (x: TryOnView) => { if (!confirm(t('common.confirmDelete'))) return; await del(`/api/tryon/${x.id}`); if (active === x.id) setActive(null); await gallery.reload(); };

  return (
    <Page wide title={<>{t('try.title1')} <em className="not-italic text-champagne">{t('try.title2')}</em></>} lead={t('try.lead')}>
      <NeedConsent scopes={['biometric', 'ai_transfer']}>
        <ErrorNote error={job.error} />
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div>
            <div data-testid="stage" className="mx-auto" style={{ maxWidth: `calc(82vh * ${stageRatio})` }}>
              {current && current.resultPhotoId && current.status !== 'withheld' ? (
                <Compare before={current.personPhotoId} after={current.resultPhotoId} beforeLabel={t('cmp.before')} afterLabel={t('cmp.after')} ratio={String(stageRatio)} top />
              ) : current && current.status === 'withheld' ? (
                <div className="frame stage grid place-items-center px-8 text-center" style={{ aspectRatio: String(stageRatio) }}>
                  <div><Seal ok={false} size={72} /><p className="display mt-5 text-[2rem]">{t('lock.withheld')}</p><p className="mx-auto mt-3 max-w-[26rem] text-[14px] text-silver">{current.warning}</p></div>
                </div>
              ) : personId ? (
                <Frame id={personId} alt={t('try.yourPhoto')} ratio={String(stageRatio)} stage top caption={t('try.yourPhoto')} />
              ) : (
                <Empty title={t('try.needPhoto')} body={t('try.needPhotoBody')} />
              )}
            </div>
            {job.running && <div className="mt-4"><Progress value={job.progress} stage={job.stage ?? t('try.working')} /></div>}
          </div>
          <div>
            {current && <div className="mb-8"><Verdict v={current} /></div>}
            <Section title={t('try.step1')} className="mb-8">
              <ul className="m-0 flex list-none gap-3 overflow-x-auto p-0 pb-2">
                {photos.map((p) => <li key={p.id} className="w-[88px] shrink-0"><button aria-pressed={personId === p.id} onClick={() => { setPerson(p.id); setActive(null); }} className={cx('block w-full overflow-hidden rounded-[2px] border', personId === p.id ? 'border-champagne' : 'border-line')} aria-label={t('try.usePhoto')}><div className="frame" style={{ aspectRatio: String(stageRatio) }}><Photo id={p.id} variant="thumb" alt={t('try.usePhoto')} className="h-full w-full" top /></div></button></li>)}
              </ul>
              <details className="mt-3" open={photos.length === 0}><summary className="cursor-pointer text-[13.5px] text-silver">{t('try.newPhoto')}</summary><div className="mt-4 max-w-[260px]"><PhotoCapture kind="body" guide="body" label={t('body.photo')} hint={t('body.photoHint')} onAccepted={(p) => { setPerson(p.id); void bodies.reload(); }} /></div></details>
            </Section>
            <Section title={t('try.step2')} aside={t('try.oneSlot')} className="mb-8">
              {items.items.length === 0 ? <Empty title={t('ward.empty')} action={<Link to="/wardrobe" className="btn btn-primary">{t('ward.add')}</Link>} /> : (
                <ul className="m-0 grid list-none grid-cols-3 gap-3 p-0 sm:grid-cols-4" data-testid="garment-picker">
                  {items.items.map((i) => { const on = sel[SLOT_OF[i.category]!] === i.id; return (
                    <li key={i.id}><button className="block w-full text-left" onClick={() => toggle(i.id, i.category)} aria-pressed={on} aria-label={i.name}><div className={cx('rounded-[2px] ring-1 transition-shadow', on ? 'ring-champagne' : 'ring-transparent')}><Cutout item={i} /></div><p className={cx('mt-1.5 truncate text-[12px]', on ? 'text-champagne' : 'text-mute')}>{i.name}</p></button></li>
                  ); })}
                </ul>
              )}
            </Section>
            <button className="btn btn-primary w-full" disabled={!personId || !chosen.length || job.running} onClick={() => void run()} data-testid="run-tryon">{job.running ? t('try.working') : t('try.run', { n: chosen.length })}</button>
            <p className="mt-3 text-[12.5px] text-mute">{t('try.disclaimer')}</p>
          </div>
        </div>
        {tryons.length > 0 && (
          <Section title={t('try.gallery')} className="mt-14">
            <ul className="stagger m-0 grid list-none grid-cols-2 gap-5 p-0 sm:grid-cols-4 lg:grid-cols-6" data-testid="tryon-gallery">
              {tryons.map((x) => (
                <li key={x.id}>
                  <button className={cx('block w-full text-left', active === x.id && 'ring-1 ring-champagne')} onClick={() => setActive(x.id)} aria-label={t('try.open')}>
                    <div className="frame stage" style={{ aspectRatio: String(stageRatio) }}>{x.resultPhotoId ? <Photo id={x.resultPhotoId} variant="thumb" alt={t('try.open')} className="h-full w-full" top /> : <div className="grid h-full place-items-center px-2 text-center text-[12px] text-alert">{t('lock.withheld')}</div>}</div>
                  </button>
                  <div className="mt-2 flex items-center justify-between text-[12px] text-mute"><span className={cx('chip', x.status === 'verified' && 'chip-on')}>{t(`lock.${x.status}` as Key)}</span>
                    <span className="flex gap-1"><button aria-pressed={x.favourite} aria-label={t('try.favourite')} className={cx('p-1', x.favourite && 'text-champagne')} onClick={() => void fav(x)}><Icon name="heart" size={16} /></button><button aria-label={t('common.delete')} className="p-1" onClick={() => void remove(x)}><Icon name="trash" size={16} /></button></span></div>
                  <p className="mt-1 truncate text-[11.5px] text-mute">{x.itemIds.map((id) => byId.get(id)?.name).filter(Boolean).join(' + ')}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {gallery.loading ? null : tryons.length === 0 && !current && <Notice>{t('try.firstTime')}</Notice>}
      </NeedConsent>
    </Page>
  );
}
