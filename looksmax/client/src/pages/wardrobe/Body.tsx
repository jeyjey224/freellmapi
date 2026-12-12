import { useState } from 'react';
import type { BodyAi } from '../../../../shared/schemas-style';
import { get, put } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { useT, type Key } from '../../lib/i18n';
import type { PhotoView } from '../../lib/types';
import { NeedConsent } from '../../components/Consent';
import { PhotoCapture } from '../../components/PhotoCapture';
import { ErrorNote, Field, Notice, useToast } from '../../components/ui';

interface BodyRes { body: { photoId: string | null; heightCm: number | null; measurements: Record<string, number | null>; proportions: { ratios: Record<string, number | string>; ai: BodyAi | null; aiNote: string | null } | null } | null }

export function Body() {
  const t = useT();
  const toast = useToast();
  const r = useAsync(() => get<BodyRes>('/api/wardrobe/body'));
  const [f, setF] = useState<Record<string, string>>({});
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const b = r.data?.body;
  const val = (k: string, fallback: number | null | undefined) => f[k] ?? (fallback != null ? String(fallback) : '');
  const num = (k: string, fb: number | null | undefined) => { const v = val(k, fb); return v === '' ? null : Number(v); };
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await put('/api/wardrobe/body', { heightCm: num('height', b?.heightCm), shoulderCm: num('shoulder', b?.measurements.shoulderCm), waistCm: num('waist', b?.measurements.waistCm), hipCm: num('hip', b?.measurements.hipCm), inseamCm: num('inseam', b?.measurements.inseamCm), photoId: photoId ?? b?.photoId ?? null });
      toast(t('settings.saved')); await r.reload();
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  const p = b?.proportions;
  return (
    <div className="grid gap-10 lg:grid-cols-[320px_1fr]">
      <NeedConsent scopes={['biometric', 'ai_transfer']}>
        <PhotoCapture kind="body" guide="body" label={t('body.photo')} hint={t('body.photoHint')} current={b?.photoId} onAccepted={(ph: PhotoView) => setPhotoId(ph.id)} />
      </NeedConsent>
      <div>
        <p className="mb-6 max-w-[38rem] text-[14.5px] text-silver">{t('body.lead')}</p>
        <ErrorNote error={err} />
        <div className="grid gap-x-5 md:grid-cols-3">
          {([['height', 'body.height', b?.heightCm], ['shoulder', 'body.shoulder', b?.measurements.shoulderCm], ['waist', 'body.waist', b?.measurements.waistCm], ['hip', 'body.hip', b?.measurements.hipCm], ['inseam', 'body.inseam', b?.measurements.inseamCm]] as const).map(([k, label, fb]) => (
            <Field key={k} label={t(label as Key)}>{(id) => <input id={id} className="field tnum" inputMode="decimal" type="number" min={20} max={230} value={val(k, fb)} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Field>
          ))}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{t('common.save')}</button>
        {p && (
          <div className="mt-10 grid gap-6 md:grid-cols-2" data-testid="body-profile">
            <div className="plate-flat p-5">
              <p className="micro mb-3">{t('body.ratios')}</p>
              <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-[14px]">{Object.entries(p.ratios).map(([k, v]) => (<><dt key={`${k}-k`} className="text-silver">{t(`ratio.${k}` as Key)}</dt><dd key={`${k}-v`} className="tnum text-right">{String(v)}</dd></>))}</dl>
              {Object.keys(p.ratios).length === 0 && <p className="text-[13.5px] text-mute">{t('body.ratiosNone')}</p>}
            </div>
            {p.ai ? (
              <div className="plate-flat p-5">
                <p className="micro mb-3">{t('body.stylist')}</p>
                <p className="mb-3 text-[14px]">{t(`frame.${p.ai.frameSize}` as Key)} · {t(`swh.${p.ai.shoulderWaistHip}` as Key)} · {t(`t2l.${p.ai.torsoToLeg}` as Key)}</p>
                <ul className="mb-3 list-disc space-y-1 pl-5 text-[13.5px] text-silver">{[...p.ai.fitConsiderations, ...p.ai.dressingNotes].map((x) => <li key={x}>{x}</li>)}</ul>
                <p className="text-[12.5px] text-mute">{p.ai.uncertaintyNote}</p>
              </div>
            ) : p.aiNote ? <Notice>{p.aiNote}</Notice> : null}
          </div>
        )}
      </div>
    </div>
  );
}
