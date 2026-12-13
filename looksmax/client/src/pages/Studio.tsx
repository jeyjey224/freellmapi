import { Link } from 'react-router';
import { get } from '../lib/api';
import { useApp } from '../lib/app';
import { useAsync } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import type { PhotoView, TryOnView } from '../lib/types';
import { Compare } from '../components/Compare';
import { MeasurePlate } from '../components/Hero';
import { Icon } from '../components/icons';
import { cx, Notice, Section } from '../components/ui';

interface Snap {
  photos: PhotoView[] | null; analysis: boolean | null; roadmap: { total: number; done: number } | null; items: number | null; tryons: TryOnView[] | null; entries: number | null; streak: number | null;
}
const safe = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

const ROOMS = [
  ['face', '/face', 'face'], ['roadmap', '/roadmap', 'roadmap'], ['grooming', '/grooming', 'grooming'], ['wardrobe', '/wardrobe', 'wardrobe'], ['tryon', '/tryon', 'tryon'], ['lookbook', '/lookbook', 'lookbook'], ['progress', '/progress', 'progress'], ['lifestyle', '/lifestyle', 'lifestyle'], ['style', '/style', 'style'],
] as const;

export default function Studio() {
  const t = useT();
  const { user, consent, mock, signedIn } = useApp();
  const snap = useAsync<Snap>(async () => {
    const [ph, an, rm, wi, to, pr] = await Promise.all([
      safe(get<{ photos: PhotoView[] }>('/api/photos?kind=face')), safe(get<{ analysis: unknown | null }>('/api/analysis/latest')), safe(get<{ items: unknown[]; progress: { done: number; total: number } }>('/api/roadmap')),
      safe(get<{ items: unknown[] }>('/api/wardrobe/items')), safe(get<{ tryons: TryOnView[] }>('/api/tryon')), safe(get<{ entries: unknown[]; streak: { current: number } }>('/api/progress')),
    ]);
    return { photos: ph?.photos ?? null, analysis: an ? an.analysis != null : null, roadmap: rm ? rm.progress : null, items: wi?.items.length ?? null, tryons: to?.tryons ?? null, entries: pr?.entries.length ?? null, streak: pr?.streak.current ?? null };
  }, [signedIn]);
  const s = snap.data;
  const latest = s?.tryons?.find((x) => x.resultPhotoId && (x.status === 'verified' || x.status === 'warning')) ?? null;
  const granted = Boolean(consent?.scopes.biometric.granted && consent?.scopes.ai_transfer.granted);
  const steps = [
    { id: 'consent', done: granted, to: '/settings' },
    { id: 'photo', done: (s?.photos?.length ?? 0) > 0, to: '/face' },
    { id: 'analysis', done: Boolean(s?.analysis), to: '/face' },
    { id: 'roadmap', done: (s?.roadmap?.total ?? 0) > 0, to: '/roadmap' },
    { id: 'wardrobe', done: (s?.items ?? 0) >= 3, to: '/wardrobe' },
    { id: 'tryon', done: Boolean(latest), to: '/tryon' },
    { id: 'progress', done: (s?.entries ?? 0) > 0, to: '/progress' },
  ] as const;
  const next = steps.find((x) => !x.done) ?? null;
  const doneN = steps.filter((x) => x.done).length;
  const name = user?.displayName?.trim() || null;

  return (
    <div>
      <section className="relative isolate overflow-hidden border-b hair">
        <div className="mx-auto grid max-w-[1320px] items-center gap-10 px-5 pb-14 pt-10 md:grid-cols-[1.05fr_1fr] md:px-10 md:pb-20 md:pt-16">
          <div className="rise">
            <p className="micro mb-5">{name ? t('studio.hello', { name }) : t('studio.helloAnon')}</p>
            <h1 className="display m-0 text-[2.9rem] leading-[1.02] md:text-[4.6rem]">{t('app.tagline')}</h1>
            <p className="mt-6 max-w-[34rem] text-[16px] text-silver">{t('studio.lead')}</p>
            {user?.supportive && <div className="mt-6 max-w-[34rem]"><Notice>{t('studio.supportiveOn')}</Notice></div>}
            <div className="mt-9 flex flex-wrap items-center gap-4">
              {next ? <Link to={next.to} className="btn btn-primary btn-lg" data-testid="next-action">{t(`studio.step.${next.id}` as Key)}</Link> : <p className="text-[14.5px] text-silver">{t('studio.allDone')}</p>}
              <Link to="/status" className="text-[13.5px] text-mute underline decoration-white/20 underline-offset-4 hover:text-bone" data-testid="ai-chip"><span className={cx('mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle', mock ? 'bg-champagne' : 'bg-silver')} />{t('studio.ai')}: {mock ? t('studio.aiMock') : t('studio.aiOn')}</Link>
            </div>
          </div>
          <div className="fade mx-auto w-full max-w-[460px]" data-testid="hero-visual">
            {latest?.resultPhotoId ? (
              <figure className="m-0"><Compare before={latest.personPhotoId} after={latest.resultPhotoId} ratio="3/4" top /><figcaption className="mt-3 text-[13px] text-mute">{t('studio.heroCaption')}</figcaption></figure>
            ) : (
              <figure className="m-0"><div className="frame stage aspect-[4/5]"><MeasurePlate className="h-full w-full" /></div><figcaption className="mt-3 text-[13px] text-mute">{t('studio.heroDemo')}</figcaption></figure>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1320px] px-5 py-14 md:px-10">
        <Section title={t('studio.checklist')} aside={t('studio.stepsDone', { n: doneN, m: steps.length })}>
          <ol className="stagger m-0 grid list-none gap-3 p-0 md:grid-cols-2" data-testid="checklist">
            {steps.map((st, i) => (
              <li key={st.id}>
                <Link to={st.to} className={cx('plate-flat grid h-full grid-cols-[2.2rem_1fr_auto] items-start gap-4 p-5 transition-colors hover:border-white/25', next?.id === st.id && 'border-champagne2')} data-done={st.done}>
                  <span className={cx('num grid h-8 w-8 place-items-center rounded-full border text-[13px]', st.done ? 'border-champagne bg-champagne text-ink' : 'border-white/20 text-mute')} aria-hidden>{st.done ? <Icon name="check" size={16} /> : i + 1}</span>
                  <span><span className="block text-[15.5px]">{t(`studio.step.${st.id}` as Key)}</span><span className="mt-1 block text-[13px] text-mute">{t(`studio.step.${st.id}.body` as Key)}</span></span>
                  <span className="micro self-center">{st.done ? '' : t('studio.go')}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Section>

        {(s?.roadmap?.total ?? 0) > 0 && (
          <Section title={t('studio.roadmap')} aside={<Link className="underline decoration-champagne2 underline-offset-4" to="/roadmap">{t('studio.go')}</Link>}>
            <p className="num text-[2rem]">{t('studio.roadmapDone', { d: s!.roadmap!.done, t: s!.roadmap!.total })}</p>
            {(s?.streak ?? 0) > 0 && <p className="mt-2 text-[13.5px] text-mute">{t('studio.streak', { n: s!.streak! })}</p>}
          </Section>
        )}

        <Section title={t('studio.rooms')}>
          <ul className="m-0 grid list-none gap-px overflow-hidden rounded-[3px] border hair bg-white/[.07] p-0 sm:grid-cols-2 lg:grid-cols-3" data-testid="rooms">
            {ROOMS.map(([k, to, icon]) => (
              <li key={k} className="bg-graphite"><Link to={to} className="group flex h-full items-start gap-4 p-6 transition-colors hover:bg-plate"><span className="mt-0.5 text-silver group-hover:text-champagne"><Icon name={icon} size={22} /></span><span><span className="display block text-[1.5rem] leading-none">{t(`nav.${k}` as Key)}</span><span className="mt-2 block text-[13.5px] text-mute">{t(`room.${k}` as Key)}</span></span></Link></li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
