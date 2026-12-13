import { useState } from 'react';
import { FACIAL_HAIR_STYLES, type GroomingAi } from '../../../shared/schemas-style';
import { del, get, post } from '../lib/api';
import { useAsync, useJob } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import type { PhotoView } from '../lib/types';
import { Compare } from '../components/Compare';
import { NeedConsent } from '../components/Consent';
import { BeardArt, HairArt } from '../components/HairArt';
import { PhotoCapture } from '../components/PhotoCapture';
import { cx, Dialog, Empty, ErrorNote, Page, Photo, Progress, Section, Seal, Spinner, useToast } from '../components/ui';

interface Latest { grooming: { id: string; plan: GroomingAi | null; createdAt: string } | null; previews: { id: string; styleKey: string; basePhotoId: string; resultPhotoId: string | null; status: 'verified' | 'warning' | 'withheld'; detail: { warning: string | null } | null; createdAt: string }[] }

export default function Grooming() {
  const t = useT();
  const toast = useToast();
  const latest = useAsync(() => get<Latest>('/api/grooming/latest'));
  const faces = useAsync(() => get<{ photos: PhotoView[] }>('/api/photos?kind=face'));
  const plan = useJob();
  const prev = useJob();
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const g = latest.data?.grooming?.plan ?? null;
  const front = photoId ?? faces.data?.photos.find((p) => p.pose === 'front')?.id ?? faces.data?.photos[0]?.id ?? null;
  const pv = latest.data?.previews ?? [];
  const shown = pv.find((p) => p.id === view) ?? null;

  const [delErr, setDelErr] = useState<Error | null>(null);
  const removePreview = async (id: string) => {
    if (!confirm(t('common.confirmDelete'))) return;
    setDelErr(null);
    try { await del(`/api/grooming/previews/${id}`); setView(null); await latest.reload(); toast(t('groom.previewDeleted')); } catch (e) { setDelErr(e as Error); }
  };

  const make = async () => { if (!front) return; const d = await plan.run(() => post<{ jobId: string }>('/api/grooming', { photoId: front })); if (d) { await latest.reload(); toast(t('groom.ready')); } };
  const preview = async (key: string) => {
    if (!front) return;
    const d = await prev.run(() => post<{ jobId: string }>('/api/grooming/previews', { photoId: front, styleKey: key }));
    if (d) { await latest.reload(); setView((d.result as { previewId: string }).previewId); }
  };

  return (
    <Page wide title={<>{t('groom.title1')} <em className="not-italic text-champagne">{t('groom.title2')}</em></>} lead={t('groom.lead')}>
      <ErrorNote error={latest.error} onRetry={() => void latest.reload()} />
      <NeedConsent scopes={['biometric', 'ai_transfer']}>
        {!g && (
          <Section title={t('groom.start')}>
            <div className="grid gap-8 md:grid-cols-[260px_1fr]">
              <PhotoCapture kind="face" guide="front" label={t('face.slot.front')} hint={t('face.slot.frontHint')} current={front} onAccepted={(p) => { setPhotoId(p.id); void faces.reload(); }} />
              <div>
                <p className="mb-6 max-w-[34rem] text-[15px] text-silver">{t('groom.startBody')}</p>
                {plan.running && <Progress value={plan.progress} stage={plan.stage ?? t('groom.working')} />}
                <ErrorNote error={plan.error} />
                {!plan.running && <button className="btn btn-primary" disabled={!front} onClick={() => void make()} data-testid="make-plan">{t('groom.make')}</button>}
              </div>
            </div>
          </Section>
        )}
        {g && (
          <>
            <div className="mb-12 grid gap-8 md:grid-cols-[1.5fr_1fr]">
              <p className="display text-[1.7rem] leading-snug md:text-[2.1rem]">{g.summary}</p>
              <div className="plate-flat self-start p-5 text-[14px]">
                <p className="micro mb-3">{t('groom.read')}</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2"><dt className="text-mute">{t('groom.faceShape')}</dt><dd>{t(`shape.${g.faceShape}` as Key)}</dd><dt className="text-mute">{t('groom.hair')}</dt><dd>{g.hair.type}, {g.hair.texture}, {g.hair.density}</dd><dt className="text-mute">{t('groom.hairline')}</dt><dd>{g.hair.hairline}</dd></dl>
                <p className="mt-3 text-[13px] text-silver">{g.faceShapeNotes} {g.hair.notes}</p>
                <button className="btn btn-quiet btn-sm mt-3" onClick={() => void make()} disabled={plan.running}>{plan.running ? <Spinner /> : t('groom.refresh')}</button>
              </div>
            </div>
            {prev.running && <div className="mb-6"><Progress value={prev.progress} stage={prev.stage ?? t('groom.previewing')} /></div>}
            <ErrorNote error={prev.error} />
            <Section title={t('groom.hairstyles')} aside={t('groom.hairAside')}>
              <ul className="stagger m-0 grid list-none gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3" data-testid="hairstyles">
                {g.hairstyles.map((h) => (
                  <li key={h.key} className="plate flex flex-col p-5">
                    <div className="mb-4 flex items-start justify-between gap-4"><div><p className="display text-[1.6rem] leading-none">{t(`hair.${h.key}` as Key)}</p><span className={cx('chip mt-2', h.fit === 'strong' && 'chip-on')}>{t(`fit2.${h.fit}` as Key)}</span></div><HairArt style={h.key} size={92} /></div>
                    <p className="mb-3 text-[14px] text-silver">{h.why}</p>
                    <p className="mb-4 border-l border-champagne2 pl-3 text-[13.5px] text-bone"><span className="micro mr-2">{t('groom.askBarber')}</span>{h.askBarber}</p>
                    <div className="mt-auto flex items-center justify-between"><span className="text-[12.5px] text-mute">{t('groom.maint', { m: t(`maint.${h.maintenance}` as Key) })}</span><button className="btn btn-sm" disabled={prev.running} onClick={() => void preview(h.key)} data-testid={`preview-${h.key}`}>{t('groom.tryOn')}</button></div>
                  </li>
                ))}
              </ul>
              {g.avoidStyles.length > 0 && <div className="mt-8"><p className="micro mb-3">{t('groom.avoid')}</p><ul className="m-0 flex list-none flex-wrap gap-4 p-0">{g.avoidStyles.map((a) => <li key={a.key} className="plate-flat flex items-center gap-3 p-3"><HairArt style={a.key} size={48} /><span className="max-w-[16rem] text-[13px] text-silver"><strong className="font-medium text-bone">{t(`hair.${a.key}` as Key)}</strong> {a.reason}</span></li>)}</ul></div>}
            </Section>
            {pv.length > 0 && (
              <Section title={t('groom.previews')}>
                <ul className="m-0 flex list-none gap-4 overflow-x-auto p-0 pb-2" data-testid="hair-previews">
                  {pv.map((p) => <li key={p.id} className="w-[150px] shrink-0"><button className="block w-full text-left" onClick={() => setView(p.id)}><div className="plate-flat relative aspect-[4/5] overflow-hidden">{p.resultPhotoId ? <Photo id={p.resultPhotoId} variant="thumb" alt={t(`hair.${p.styleKey}` as Key)} className="absolute inset-0 h-full w-full" /> : <span className="absolute inset-0 grid place-items-center px-2 text-center text-[12.5px] text-alert">{t('lock.withheld')}</span>}</div><p className="mt-2 text-[13px]">{t(`hair.${p.styleKey}` as Key)}</p><span className={cx('chip mt-1', p.status === 'verified' && 'chip-on')}>{t(`lock.${p.status}` as Key)}</span></button></li>)}
                </ul>
              </Section>
            )}
            <Section title={t('groom.facialHair')}>
              <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-5">
                {FACIAL_HAIR_STYLES.map((k) => { const f = g.facialHair.find((x) => x.key === k); return (
                  <li key={k} className={cx('plate-flat p-4 text-center', !f && 'opacity-40')}><div className="mx-auto w-fit"><BeardArt style={k} size={86} /></div><p className="mt-2 text-[14px]">{t(`beard.${k}` as Key)}</p>{f && <><span className={cx('chip mt-1', f.fit === 'strong' && 'chip-on')}>{t(`fit2.${f.fit}` as Key)}</span><p className="mt-2 text-left text-[12.5px] text-silver">{f.why}</p></>}</li>
                ); })}
              </ul>
            </Section>
            <div className="grid gap-8 md:grid-cols-2">
              <Section title={t('groom.brows')}><p className="text-[14.5px] text-silver">{g.eyebrows.advice}</p><p className="mt-2 text-[13.5px] text-mute">{g.eyebrows.shape}</p>{g.eyebrows.avoid.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-[13.5px] text-silver">{g.eyebrows.avoid.map((x) => <li key={x}>{x}</li>)}</ul>}</Section>
              <Section title={t('groom.skincare')}><p className="mb-4 text-[14.5px] text-silver">{g.skincare.goal}</p>
                {(['am', 'pm', 'weekly'] as const).map((k) => g.skincare[k].length > 0 && <div key={k} className="mb-4"><p className="micro mb-2">{t(`groom.${k}` as Key)}</p><ol className="list-decimal space-y-1.5 pl-5 text-[14px]">{g.skincare[k].map((s) => <li key={s.step}><span className="text-bone">{s.step}</span> <span className="text-mute">· {s.productType}{s.keyIngredients.length ? ` · ${s.keyIngredients.join(', ')}` : ''}</span><br /><span className="text-[13px] text-silver">{s.why}</span></li>)}</ol></div>)}
                <p className="micro mb-2">{t('groom.budget')}</p><ul className="space-y-1 text-[13px] text-silver"><li>{g.skincare.budget.lean}</li><li>{g.skincare.budget.standard}</li><li>{g.skincare.budget.premium}</li></ul>
              </Section>
            </div>
            {g.cautions.length > 0 && <Section title={t('groom.cautions')}><ul className="list-disc space-y-1.5 pl-5 text-[14px] text-silver">{g.cautions.map((c) => <li key={c}>{c}</li>)}</ul><p className="mt-4 text-[12.5px] text-mute">{t('common.notMedical')}</p></Section>}
          </>
        )}
        {!g && !latest.loading && !plan.running && <Empty title={t('groom.empty')} />}
      </NeedConsent>
      <Dialog open={Boolean(shown)} onClose={() => setView(null)} title={shown ? t(`hair.${shown.styleKey}` as Key) : ''} wide>
        {shown && (
          <>
            {shown.resultPhotoId && shown.status !== 'withheld'
              ? <div className="mx-auto max-w-[460px]"><Compare before={shown.basePhotoId} after={shown.resultPhotoId} ratio="4/5" /><p className="mt-4 text-[13px] text-silver">{shown.status === 'verified' ? t('groom.verified') : shown.detail?.warning}</p></div>
              : <div className="grid place-items-center py-10 text-center"><Seal ok={false} size={72} /><p className="display mt-4 text-[1.8rem]">{t('lock.withheld')}</p><p className="mt-2 max-w-[26rem] text-silver">{shown.detail?.warning}</p></div>}
            <ErrorNote error={delErr} />
            <div className="mt-6 flex justify-end"><button className="btn btn-quiet btn-sm" onClick={() => void removePreview(shown.id)} data-testid="delete-preview">{t('groom.deletePreview')}</button></div>
          </>
        )}
      </Dialog>
    </Page>
  );
}
