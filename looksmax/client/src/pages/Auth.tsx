import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiError, post } from '../lib/api';
import { useApp, type User } from '../lib/app';
import { useT } from '../lib/i18n';
import { MeasurePlate } from '../components/Hero';
import { Mark } from '../components/icons';
import { Field, Notice, Spinner } from '../components/ui';

export default function Auth() {
  const { user, ready, locale, signedIn } = useApp();
  const t = useT();
  const nav = useNavigate();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (ready && user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (mode === 'up' && !adult) { setErr(t('auth.err.adult')); return; }
    setBusy(true);
    try {
      const r = mode === 'up'
        ? await post<{ user: User; csrfToken: string }>('/api/auth/register', { email, password, adult: true, locale, ...(name.trim() ? { displayName: name.trim() } : {}) })
        : await post<{ user: User; csrfToken: string }>('/api/auth/login', { email, password });
      await signedIn(r.user, r.csrfToken);
      nav('/');
    } catch (e2) {
      setErr(e2 instanceof ApiError ? (e2.code === 'bad_credentials' ? t('auth.err.invalid') : e2.message) : t('common.error'));
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto grid min-h-[100dvh] max-w-[1280px] items-center gap-10 px-5 py-10 md:px-10 lg:grid-cols-[1.05fr_0.95fr]">
      <section className="rise order-2 lg:order-1">
        <div className="mb-8 flex items-center gap-3"><Mark size={30} /><span className="display text-[2rem] italic">Chiaro</span></div>
        <h1 className="display max-w-[16ch] text-[2.9rem] md:text-[4.6rem]">{t('auth.heroTitle')}</h1>
        <p className="mt-6 max-w-[34rem] text-[16px] leading-relaxed text-silver">{t('auth.heroBody')}</p>
        <ul className="mt-8 grid max-w-[34rem] list-none gap-3 p-0 text-[14px] text-silver">
          {(['auth.promise1', 'auth.promise2', 'auth.promise3'] as const).map((k) => (
            <li key={k} className="flex gap-3 border-t hair pt-3"><span className="mt-[9px] h-px w-4 shrink-0 bg-champagne" />{t(k)}</li>
          ))}
        </ul>
      </section>
      <div className="order-1 grid gap-6 lg:order-2 lg:grid-cols-1">
        <div className="mx-auto hidden w-full max-w-[300px] lg:block"><div className="frame"><MeasurePlate className="block w-full" /></div></div>
        <form onSubmit={(e) => void submit(e)} className="plate rise mx-auto w-full max-w-[460px] p-6 md:p-8" aria-label={mode === 'in' ? t('auth.signIn') : t('auth.signUp')}>
          <h2 className="display mb-6 text-[2rem]">{mode === 'in' ? t('auth.signIn') : t('auth.signUp')}</h2>
          {err && <Notice kind="error">{err}</Notice>}
          <Field label={t('auth.email')}>{(id) => <input id={id} className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          {mode === 'up' && <Field label={`${t('auth.name')} (${t('common.optional')})`}>{(id) => <input id={id} className="field" autoComplete="nickname" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>}
          <Field label={t('auth.password')} hint={mode === 'up' ? t('auth.passwordHint') : undefined}>{(id) => <input id={id} className="field" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={mode === 'up' ? 10 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          {mode === 'up' && (
            <label className="mb-5 flex cursor-pointer items-start gap-3 text-[13.5px] text-silver">
              <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] accent-[#cdb48a]" checked={adult} onChange={(e) => setAdult(e.target.checked)} data-testid="adult-attest" />
              <span>{t('auth.adult')}</span>
            </label>
          )}
          <button className="btn btn-primary w-full" type="submit" disabled={busy}>{busy ? <Spinner /> : mode === 'in' ? t('auth.signIn') : t('auth.signUp')}</button>
          <p className="mt-5 text-center text-[13.5px] text-mute">
            {mode === 'in' ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
            <button type="button" className="text-bone underline decoration-champagne2 underline-offset-4" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(null); }}>{mode === 'in' ? t('auth.signUp') : t('auth.signIn')}</button>
          </p>
        </form>
      </div>
    </div>
  );
}
