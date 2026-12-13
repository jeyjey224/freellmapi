import { useEffect, useRef, useState } from 'react';
import type { Pose } from '../../../shared/common';
import { ApiError, upload } from '../lib/api';
import { loadImage, measureFace } from '../lib/face';
import { useObjectUrl } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import type { PhotoView } from '../lib/types';
import { cx, Photo, Spinner } from './ui';
import { Icon } from './icons';

export type Guide = 'front' | 'left' | 'quarter' | 'body';

/** Silhouette overlay that tells the user where to put their head or body. */
export function GuideOverlay({ guide }: { guide: Guide }) {
  const common = { fill: 'none', stroke: '#cdb48a', strokeOpacity: 0.7, strokeWidth: 1.2, strokeDasharray: '5 6' } as const;
  return (
    <svg viewBox="0 0 100 125" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 z-[4] h-full w-full" aria-hidden>
      {guide === 'front' && (<><ellipse cx="50" cy="55" rx="27" ry="37" {...common} /><path d="M12 125c4-24 20-31 38-31s34 7 38 31" {...common} /><path d="M28 48h44" {...common} strokeOpacity={0.4} /></>)}
      {guide === 'quarter' && (<><ellipse cx="52" cy="55" rx="25" ry="37" transform="rotate(-8 52 55)" {...common} /><path d="M14 125c4-24 20-31 38-31s34 7 38 31" {...common} /></>)}
      {guide === 'left' && (<><path d="M62 20c-22-4-38 12-38 34 0 8 3 12 3 16-3 3-6 5-6 8 3 2 8 2 8 6 0 5 4 7 10 7 4 0 6 4 6 10h20c0-12 8-20 8-34 0-24-5-42-11-47z" {...common} /><path d="M10 125c6-18 22-26 40-26s30 8 40 26" {...common} /></>)}
      {guide === 'body' && (<><ellipse cx="50" cy="14" rx="7.5" ry="9.5" {...common} /><path d="M32 30c-8 2-10 8-10 18l-3 30M68 30c8 2 10 8 10 18l3 30M32 30h36l2 44H30zM36 74l-3 48M64 74l3 48" {...common} /></>)}
    </svg>
  );
}

const GUIDE_FOR: Record<Guide, Pose> = { front: 'front', left: 'left-profile', quarter: 'three-quarter-left', body: 'full-body' };

export function PhotoCapture({ kind, guide, label, hint, onAccepted, current, geometry = true, extraFields }: {
  kind: 'face' | 'body' | 'progress'; guide: Guide; label: string; hint?: string; current?: string | null; geometry?: boolean;
  onAccepted: (photo: PhotoView) => void; extraFields?: Record<string, string>;
}) {
  const t = useT();
  const [blob, setBlob] = useState<Blob | null>(null);
  const preview = useObjectUrl(blob);
  const [busy, setBusy] = useState<'measure' | 'upload' | null>(null);
  const [result, setResult] = useState<{ photo?: PhotoView; geoNote?: string; error?: string; issues?: { code: string; message: string; guidance: string; severity: string }[] } | null>(null);
  const [cam, setCam] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const useGeo = geometry && kind !== 'body' && guide !== 'left';

  useEffect(() => () => streamRef.current?.getTracks().forEach((x) => x.stop()), []);

  const handle = async (file: Blob) => {
    setBlob(file); setResult(null);
    const form = new FormData();
    form.set('kind', kind);
    form.set('pose', GUIDE_FOR[guide]);
    for (const [k, v] of Object.entries(extraFields ?? {})) form.set(k, v);
    let geoNote: string | undefined;
    if (useGeo) {
      setBusy('measure');
      try {
        const out = await measureFace(await loadImage(file));
        if (out.ok) form.set('geometry', JSON.stringify(out.geometry));
        else geoNote = t(`cap.geo.${out.reason}` as Key);
      } catch { geoNote = t('cap.geo.unavailable'); }
    }
    form.set('file', file, 'photo.jpg');
    setBusy('upload');
    try {
      const r = await upload<{ photo: PhotoView; geometryDropped?: boolean }>('/api/photos', form);
      setResult({ photo: r.photo, geoNote: geoNote ?? (r.geometryDropped ? t('cap.geo.invalid') : undefined), issues: r.photo.quality?.issues.filter((i) => i.severity === 'warn') });
      onAccepted(r.photo);
    } catch (e) {
      if (e instanceof ApiError) {
        const q = e.body.quality as { issues?: { code: string; message: string; guidance: string; severity: string }[] } | undefined;
        setResult({ error: e.status === 422 ? t('common.photoRejected') : e.message, issues: q?.issues, geoNote });
      } else setResult({ error: t('common.error') });
    } finally { setBusy(null); }
  };

  const openCamera = async () => {
    setCam(true);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: kind === 'body' ? 'environment' : 'user', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      streamRef.current = s;
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play(); }
    } catch { setCam(false); setResult({ error: t('cap.camera.denied') }); }
  };
  const closeCamera = () => { streamRef.current?.getTracks().forEach((x) => x.stop()); streamRef.current = null; setCam(false); };
  const snap = () => {
    const v = videoRef.current;
    if (!v) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => { closeCamera(); if (b) void handle(b); }, 'image/jpeg', 0.92);
  };

  const accepted = Boolean(result?.photo);
  const showId = accepted ? result!.photo!.id : preview ? null : current;
  return (
    <div className="min-w-0" data-testid={`capture-${guide}`}>
      <div className="frame stage" style={{ aspectRatio: guide === 'body' ? '3/4' : '4/5' }}>
        {cam ? <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" /> : preview ? <img src={preview} alt={label} /> : showId ? <Photo id={showId} alt={label} className="h-full w-full" /> : null}
        {!preview && !showId && !cam && <div className="absolute inset-0 grid place-items-center px-6 text-center text-[13px] text-mute">{hint}</div>}
        {!accepted && <GuideOverlay guide={guide} />}
        {busy && <div className="absolute inset-0 z-[5] grid place-items-center bg-black/55 backdrop-blur-[2px]"><div className="flex items-center gap-3 text-[13px]"><Spinner />{busy === 'measure' ? t('cap.measuring') : t('common.uploading')}</div></div>}
        {accepted && <span className="chip chip-on absolute left-3 top-3 z-[5] bg-ink/70"><Icon name="check" size={13} />{t('common.photoOk')}</span>}
      </div>
      <p className="micro mt-2">{label}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {cam ? (
          <><button className="btn btn-primary btn-sm" onClick={snap}>{t('common.takePhoto')}</button><button className="btn btn-sm" onClick={closeCamera}>{t('common.cancel')}</button></>
        ) : (
          <>
            <button className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>{preview || showId ? t('common.retake') : t('common.choosePhoto')}</button>
            {typeof navigator !== 'undefined' && 'mediaDevices' in navigator && <button className="btn btn-quiet btn-sm" onClick={() => void openCamera()} disabled={Boolean(busy)}><Icon name="camera" size={16} />{t('common.useCamera')}</button>}
          </>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`${label}: ${t('common.choosePhoto')}`} data-testid={`file-${guide}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handle(f); }} />
      </div>
      {result?.error && <p role="alert" className="mt-3 text-[13.5px] text-alert">{result.error}</p>}
      {result?.issues && result.issues.length > 0 && (
        <ul className={cx('mt-2 list-none space-y-1.5 p-0 text-[13px]', result.error ? 'text-bone' : 'text-silver')}>
          {result.issues.map((i) => <li key={i.code}><span className={i.severity === 'block' ? 'text-alert' : 'text-champagne'}>{i.message}</span> <span className="text-mute">{i.guidance}</span></li>)}
        </ul>
      )}
      {result?.geoNote && <p className="mt-2 text-[12.5px] text-mute">{result.geoNote}</p>}
    </div>
  );
}
