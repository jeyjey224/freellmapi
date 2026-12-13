import { useState, type ReactNode } from 'react';
import { CONSENT_SCOPES, type ConsentScope } from '../../../shared/common';
import { put } from '../lib/api';
import { useApp, type ConsentView } from '../lib/app';
import { useT, type Key } from '../lib/i18n';
import { cx, ErrorNote, Notice, useToast } from './ui';

export function ConsentPanel({ highlight = [], onSaved }: { highlight?: ConsentScope[]; onSaved?: () => void }) {
  const { consent, setConsent } = useApp();
  const t = useT();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<ConsentScope, boolean>>(() => Object.fromEntries(CONSENT_SCOPES.map((s) => [s, consent?.scopes[s].granted ?? false])) as Record<ConsentScope, boolean>);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  if (!consent) return null;
  const save = async () => {
    setBusy(true); setErr(null);
    try { setConsent(await put<ConsentView>('/api/consent', draft)); toast(t('settings.saved')); onSaved?.(); } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  };
  return (
    <div className="plate p-5 md:p-7" data-testid="consent-panel">
      <p className="micro mb-2">{t('consent.version', { v: consent.version })}</p>
      <p className="mb-5 max-w-[40rem] text-[14.5px] text-silver">{t('consent.lead')}</p>
      <ul className="m-0 list-none space-y-3 p-0">
        {CONSENT_SCOPES.map((s) => (
          <li key={s} className={cx('flex items-start gap-4 rounded-[3px] border p-4', highlight.includes(s) ? 'border-champagne2 bg-champagne/5' : 'border-line')}>
            <input id={`c-${s}`} type="checkbox" className="mt-1 h-[18px] w-[18px] accent-[#cdb48a]" checked={draft[s]} onChange={(e) => setDraft({ ...draft, [s]: e.target.checked })} />
            <label htmlFor={`c-${s}`} className="flex-1 cursor-pointer">
              <span className="block text-[15px] text-bone">{t(`consent.${s}` as Key)}</span>
              <span className="mt-1 block text-[13.5px] text-silver">
                {t(`consent.${s}.body` as Key)}{' '}
                {s === 'ai_transfer' && <code className="rounded-[2px] bg-black/40 px-1.5 py-0.5 font-mono text-[12.5px] text-champagne" data-testid="provider-host">{consent.providerHost}</code>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {consent.mock && <p className="mt-4 text-[13px] text-champagne">{t('consent.mockNote')}</p>}
      <div className="mt-6"><ErrorNote error={err} /><button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{t('consent.save')}</button></div>
    </div>
  );
}

/** Renders children when every listed scope is granted; otherwise the consent panel in place. */
export function NeedConsent({ scopes, children }: { scopes: ConsentScope[]; children: ReactNode }) {
  const { consent } = useApp();
  const t = useT();
  const missing = scopes.filter((s) => !consent?.scopes[s].granted);
  if (!consent || !missing.length) return <>{children}</>;
  return (
    <div className="mb-8">
      <Notice kind="warn">{t('consent.needed', { scopes: missing.map((s) => t(`consent.${s}` as Key)).join(', ') })}</Notice>
      <ConsentPanel highlight={missing} />
    </div>
  );
}
