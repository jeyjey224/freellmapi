import { useState } from 'react';
import type { CapabilityReport } from '../../../shared/common';
import { get } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useT, type Key } from '../lib/i18n';
import { ErrorNote, Page, Spinner, cx } from '../components/ui';

type Rep = CapabilityReport & { env?: { nodeEnv: string; secureCookies: boolean; masterKeyFromEnv: boolean } };

export default function Status() {
  const t = useT();
  const [deep, setDeep] = useState(false);
  const r = useAsync(() => get<Rep>(`/api/status${deep ? '?deep=1&force=1' : ''}`), [deep]);
  const d = r.data;
  return (
    <Page title={t('status.title')} lead={t('status.lead')} actions={<button className="btn" onClick={() => (deep ? void r.reload() : setDeep(true))} disabled={r.loading}>{r.loading ? <Spinner /> : null}{deep ? t('status.recheck') : t('status.deep')}</button>}>
      <ErrorNote error={r.error} onRetry={() => void r.reload()} />
      {d && (
        <>
          <div className="plate mb-8 flex flex-wrap items-center justify-between gap-4 p-5">
            <div><p className="micro mb-1">{t('status.provider')}</p><p className="text-[16px]">{d.provider} <span className="text-mute">· <code className="font-mono text-[13px] text-champagne">{d.providerHost}</code></span></p></div>
            {d.mock && <span className="chip chip-on" data-testid="status-mock">MOCK</span>}
          </div>
          <ul className="stagger m-0 grid list-none gap-3 p-0" data-testid="capabilities">
            {d.items.map((i) => (
              <li key={i.key} className="plate-flat grid gap-3 p-5 md:grid-cols-[1.2fr_2fr_auto] md:items-center" data-state={i.state}>
                <div><p className="text-[15px]">{t(`status.${i.key}` as Key)}</p>{i.latencyMs != null && <p className="micro mt-1">{i.latencyMs} ms</p>}</div>
                <div>
                  <p className="text-[13.5px] text-silver">{i.detail}</p>
                  {i.state !== 'ok' && i.envVars.length > 0 && <p className="mt-2 text-[12.5px] text-mute">{t('status.env')}: <code className="font-mono text-[12px] text-bone">{i.envVars.join(' · ')}</code></p>}
                </div>
                <span className={cx('chip justify-self-start md:justify-self-end', i.state === 'ok' && 'chip-on', i.state === 'error' && 'border-alert/60 text-alert')}>{t(`status.${i.state}` as Key)}</span>
              </li>
            ))}
          </ul>
          {d.notes.length > 0 && <ul className="mt-6 space-y-1 pl-5 text-[13.5px] text-silver">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          {d.env && <p className="mt-6 text-[12.5px] text-mute">{t('status.node')}: {d.env.nodeEnv}, secure cookies {String(d.env.secureCookies)}, master key from env {String(d.env.masterKeyFromEnv)}. {t('status.noKey')}</p>}
        </>
      )}
    </Page>
  );
}
