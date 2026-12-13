import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CRISIS_RESOURCES } from '../../../shared/instruments';
import { post } from '../lib/api';
import { useApp } from '../lib/app';
import { useLocale, useT } from '../lib/i18n';
import { ConsentPanel } from '../components/Consent';
import { Dialog, ErrorNote, Field, Page, Section, useToast } from '../components/ui';

export function CrisisResources() {
  const locale = useLocale();
  const t = useT();
  return (
    <aside className="plate-flat p-5" data-testid="crisis-resources" aria-label={t('wellbeing.title')}>
      <h3 className="display mb-2 text-[1.5rem]">{t('wellbeing.title')}</h3>
      <p className="mb-4 text-[14px] text-silver">{t('wellbeing.body')}</p>
      <ul className="m-0 list-none space-y-2 p-0 text-[14px]">
        {CRISIS_RESOURCES[locale].map((r) => (
          <li key={r.name} className="border-t hair pt-2"><strong className="font-medium">{r.name}</strong> <span className="text-champagne">{r.contact}</span><br /><span className="text-mute">{r.note}</span></li>
        ))}
      </ul>
    </aside>
  );
}

export default function Settings() {
  const { user, usage, setSupportive, signOut, refresh, locale, setLocale } = useApp();
  const t = useT();
  const toast = useToast();
  const nav = useNavigate();
  const [delOpen, setDelOpen] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [delText, setDelText] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e as Error); } finally { setBusy(false); } };

  return (
    <Page title={t('settings.title')} kicker={user?.email}>
      <ErrorNote error={err} />
      <Section title={t('settings.account')}>
        <div className="plate max-w-[34rem] p-6">
          <Field label={t('common.language')}>
            {(id) => (
              <select id={id} className="field" value={locale} onChange={(e) => void setLocale(e.target.value as 'en' | 'de')}>
                <option value="en">English</option><option value="de">Deutsch</option>
              </select>
            )}
          </Field>
          <button className="btn" onClick={() => void signOut().then(() => nav('/login'))}>{t('auth.signOut')}</button>
        </div>
      </Section>
      <Section title={t('consent.title')}><ConsentPanel /></Section>
      <Section title={t('settings.wellbeing')}>
        <div className="grid items-start gap-6 md:grid-cols-2">
          <div className="plate p-6">
            <label className="flex cursor-pointer items-start gap-4">
              <input type="checkbox" className="mt-1 h-[18px] w-[18px] accent-[#cdb48a]" checked={Boolean(user?.supportive)} onChange={(e) => void run(() => setSupportive(e.target.checked))} data-testid="supportive-toggle" />
              <span><span className="block text-[15px]">{t('settings.supportive')}</span><span className="mt-1 block text-[13.5px] text-silver">{t('settings.supportive.body')}</span></span>
            </label>
          </div>
          <CrisisResources />
        </div>
      </Section>
      <Section title={t('settings.privacy')}>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="plate p-6">
            <h3 className="display mb-2 text-[1.5rem]">{t('settings.export')}</h3>
            <p className="mb-5 text-[14px] text-silver">{t('settings.export.body')}</p>
            <a className="btn" href="/api/account/export" download data-testid="export-link">{t('settings.export')}</a>
          </div>
          <div className="plate p-6">
            <h3 className="display mb-2 text-[1.5rem]">{t('settings.delete')}</h3>
            <p className="mb-5 text-[14px] text-silver">{t('settings.delete.body')}</p>
            <button className="btn btn-danger" onClick={() => setDelOpen(true)}>{t('settings.delete')}</button>
          </div>
        </div>
        {usage && <p className="mt-5 text-[13.5px] text-mute"><strong className="font-medium text-silver">{t('settings.usage')}:</strong> {t('settings.usage.body', { used: usage.used, limit: usage.budget })}</p>}
      </Section>
      <Section title={t('settings.security')}>
        <form className="plate max-w-[34rem] p-6" onSubmit={(e) => { e.preventDefault(); void run(async () => { await post('/api/auth/password', { current: pw.current, next: pw.next }); setPw({ current: '', next: '' }); toast(t('settings.password.done')); await refresh(); }); }}>
          <h3 className="display mb-4 text-[1.5rem]">{t('settings.password')}</h3>
          <Field label={t('settings.password.current')}>{(id) => <input id={id} className="field" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />}</Field>
          <Field label={t('settings.password.new')} hint={t('auth.passwordHint')}>{(id) => <input id={id} className="field" type="password" autoComplete="new-password" minLength={10} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />}</Field>
          <div className="flex flex-wrap gap-3"><button className="btn btn-primary" disabled={busy}>{t('common.save')}</button><button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await post('/api/auth/logout-all'); toast(t('settings.logoutAll.done')); })}>{t('settings.logoutAll')}</button></div>
        </form>
      </Section>
      <Dialog open={delOpen} onClose={() => setDelOpen(false)} title={t('settings.delete')}>
        <p className="mb-5 text-[14.5px] text-silver">{t('settings.delete.confirm')}</p>
        <Field label={t('auth.password')}>{(id) => <input id={id} className="field" type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} />}</Field>
        <Field label="DELETE">{(id) => <input id={id} className="field" value={delText} onChange={(e) => setDelText(e.target.value)} placeholder="DELETE" data-testid="delete-confirm" />}</Field>
        <button className="btn btn-danger" disabled={busy || delText !== 'DELETE' || !delPw} data-testid="delete-account" onClick={() => void run(async () => {
          await post('/api/account/delete', { password: delPw, confirm: 'DELETE' });
          await refresh(); nav('/login');
        })}>{t('settings.delete')}</button>
      </Dialog>
    </Page>
  );
}

