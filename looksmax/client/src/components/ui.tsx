import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError, photoUrl } from '../lib/api';
import { useT } from '../lib/i18n';

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ');

export function Spinner({ label }: { label?: string }) {
  return <span role="status" aria-label={label ?? 'Loading'} className="spinner inline-block" />;
}

export function Page({ title, kicker, lead, actions, children, wide }: { title: ReactNode; kicker?: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cx('mx-auto w-full px-5 pb-28 pt-8 md:px-10 md:pb-24 md:pt-12', wide ? 'max-w-[1360px]' : 'max-w-[1120px]')}>
      <header className="rise mb-8 flex flex-wrap items-end justify-between gap-5 md:mb-12">
        <div className="max-w-[46rem]">
          {kicker && <p className="micro mb-3">{kicker}</p>}
          <h1 className="display text-[2.6rem] md:text-[4.1rem]">{title}</h1>
          {lead && <p className="mt-4 max-w-[38rem] text-[15.5px] leading-relaxed text-silver">{lead}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-12', className)}>
      {(title || aside) && (
        <div className="mb-5 flex items-baseline justify-between gap-4 border-b hair pb-3">
          {title && <h2 className="display text-[1.7rem] md:text-[2rem]">{title}</h2>}
          {aside && <div className="text-[13px] text-mute">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1.5 block text-[13px] text-silver">{label}</label>
      {children(id)}
      {hint && !error && <p className="mt-1.5 text-[12.5px] text-mute">{hint}</p>}
      {error && <p role="alert" className="mt-1.5 text-[12.5px] text-alert">{error}</p>}
    </div>
  );
}

export function Notice({ kind = 'info', title, children, action }: { kind?: 'info' | 'warn' | 'error' | 'ok'; title?: string; children: ReactNode; action?: ReactNode }) {
  const tone = { info: 'border-line2 text-silver', warn: 'border-champagne2 text-bone bg-champagne/5', error: 'border-alert/60 text-bone bg-alert/5', ok: 'border-line2 text-bone' }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={cx('mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[3px] border px-4 py-3 text-[14px]', tone)}>
      <div>{title && <strong className="mr-2 font-medium text-bone">{title}</strong>}{children}</div>
      {action}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: ApiError | Error | string | null; onRetry?: () => void }) {
  const t = useT();
  if (!error) return null;
  if (error instanceof ApiError && error.code === 'not_configured') return <NotConfigured message={error.message} />;
  const msg = typeof error === 'string' ? error : error.message;
  return <Notice kind="error" action={onRetry ? <button className="btn btn-sm" onClick={onRetry}>{t('common.retry')}</button> : undefined}>{msg}</Notice>;
}

export function NotConfigured({ message }: { message?: string }) {
  const t = useT();
  return (
    <div className="plate mb-6 p-6" data-testid="not-configured">
      <p className="micro mb-2">{t('common.notConfigured')}</p>
      <p className="max-w-[38rem] text-[15px] text-bone">{message ?? t('notconf.body')}</p>
      <Link to="/status" className="btn btn-accent btn-sm mt-4">{t('notconf.cta')}</Link>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="plate-flat flex flex-col items-start gap-3 px-6 py-10 md:px-10">
      <h3 className="display text-[1.7rem]">{title}</h3>
      {body && <p className="max-w-[34rem] text-silver">{body}</p>}
      {action}
    </div>
  );
}

/** Authenticated image from the encrypted blob store. */
/** `top` anchors the crop to the top edge: tall full-body photos keep the head in frame. */
type PhotoProps = { id: string | null | undefined; variant?: 'full' | 'thumb'; alt: string; className?: string; contain?: boolean; top?: boolean };

/** Keyed by image so that loaded/failed state never leaks from one picture to the next. */
export function Photo(props: PhotoProps) {
  return <PhotoImage key={`${props.id ?? ''}:${props.variant ?? 'full'}`} {...props} />;
}

function PhotoImage({ id, variant = 'full', alt, className, contain, top }: PhotoProps) {
  const t = useT();
  const [ok, setOk] = useState(false);
  const [bad, setBad] = useState(false);
  if (!id) return <div className={cx('shimmer', className)} aria-hidden />;
  return (
    <>
      {!ok && !bad && <div className={cx('shimmer absolute inset-0', className)} aria-hidden />}
      <img
        src={photoUrl(id, variant)} alt={alt} loading="lazy" decoding="async" onLoad={() => setOk(true)} onError={() => setBad(true)}
        className={cx(className, contain ? 'object-contain' : 'object-cover', top && 'object-top', 'transition-opacity duration-700', ok ? 'opacity-100' : 'opacity-0')}
      />
      {bad && <div className="absolute inset-0 grid place-items-center px-3 text-center text-[12.5px] text-mute" data-testid="photo-gone">{t('photo.gone')}</div>}
    </>
  );
}

export function Frame({ id, alt, ratio = '4/5', caption, className, variant = 'full', stage, contain, top }: { id?: string | null; alt: string; ratio?: string; caption?: ReactNode; className?: string; variant?: 'full' | 'thumb'; stage?: boolean; contain?: boolean; top?: boolean }) {
  return (
    <figure className={cx('m-0', className)}>
      <div className={cx('frame', stage && 'stage')} style={{ aspectRatio: ratio }}>
        <Photo id={id} alt={alt} variant={variant} contain={contain} top={top} className="h-full w-full" />
      </div>
      {caption && <figcaption className="micro mt-2">{caption}</figcaption>}
    </figure>
  );
}

/** Score meter with an uncertainty whisker (low..high on the same 0..max scale). */
export function Meter({ value, max = 10, low, high, label }: { value: number | null; max?: number; low?: number | null; high?: number | null; label: string }) {
  if (value == null) return <div className="meter opacity-40" aria-label={label} />;
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <div className="meter" role="img" aria-label={label}>
      {low != null && high != null && <b style={{ left: pct(low), width: `${Math.max(1, ((high - low) / max) * 100)}%` }} />}
      <i style={{ width: pct(value) }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[]; label: string }) {
  return (
    <div className="tabs mb-8" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} role="tab" id={`tab-${i.id}`} aria-selected={value === i.id} aria-controls={`panel-${i.id}`} className="tab" onClick={() => onChange(i.id)}>{i.label}</button>
      ))}
    </div>
  );
}

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const t = useT();
  return (
    <dialog
      ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}
      className={cx('fade m-auto max-h-[92dvh] w-[min(94vw,var(--w))] overflow-auto rounded-[4px] border border-line2 bg-graphite p-0 text-bone backdrop:bg-black/70 backdrop:backdrop-blur-sm')}
      style={{ ['--w' as string]: wide ? '980px' : '560px' }}
    >
      {open && (
        <div className="p-6 md:p-8">
          <div className="mb-6 flex items-start justify-between gap-4">
            <h2 className="display text-[2rem]">{title}</h2>
            <button className="btn btn-quiet btn-sm" onClick={onClose} aria-label={t('common.close')}>{t('common.close')}</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

// ---- toasts ----
interface Toast { id: number; msg: string; kind: 'ok' | 'error' }
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, msg, kind }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 5200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[70] flex flex-col items-center gap-2 px-4 md:bottom-8">
        {list.map((x) => (
          <div key={x.id} className={cx('rise pointer-events-auto max-w-md rounded-[3px] border bg-graphite px-4 py-2.5 text-[14px] shadow-2xl', x.kind === 'error' ? 'border-alert/60' : 'border-line2')}>{x.msg}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Progress({ value, stage }: { value: number; stage?: string | null }) {
  return (
    <div className="plate-flat px-5 py-4" role="status" aria-live="polite">
      <div className="mb-2 flex items-center justify-between text-[13px] text-silver"><span className="flex items-center gap-2"><Spinner />{stage ?? ''}</span><span className="tnum text-mute">{Math.round(value * 100)}%</span></div>
      <div className="meter"><i style={{ width: `${Math.max(4, value * 100)}%` }} /></div>
    </div>
  );
}

export function Seal({ ok, size = 56 }: { ok: boolean; size?: number }) {
  // A thin double ring with a check: the "identity locked" mark. Champagne is reserved for verified states.
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" fill="none" aria-hidden>
      <circle cx="28" cy="28" r="26.5" stroke={ok ? '#cdb48a' : '#c2706a'} strokeWidth="1" opacity=".5" />
      <circle cx="28" cy="28" r="21" stroke={ok ? '#cdb48a' : '#c2706a'} strokeWidth="1.2" />
      {ok ? <path d="M19 28.5l6 6 12-13" stroke="#cdb48a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M20 20l16 16M36 20L20 36" stroke="#c2706a" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

export function Pill({ children, on }: { children: ReactNode; on?: boolean }) { return <span className={cx('chip', on && 'chip-on')}>{children}</span>; }
