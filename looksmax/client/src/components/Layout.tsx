import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useApp } from '../lib/app';
import { useLocale, useT, type Key } from '../lib/i18n';
import { cx, Dialog } from './ui';
import { Icon, Mark } from './icons';
import { ShortcutsDialog, useShortcuts } from './Shortcuts';

type Item = { to: string; key: Key; icon: Parameters<typeof Icon>[0]['name'] };
const DESKTOP: Item[] = [
  { to: '/', key: 'nav.studio', icon: 'studio' }, { to: '/face', key: 'nav.face', icon: 'face' }, { to: '/roadmap', key: 'nav.roadmap', icon: 'roadmap' }, { to: '/grooming', key: 'nav.grooming', icon: 'grooming' },
  { to: '/wardrobe', key: 'nav.wardrobe', icon: 'wardrobe' }, { to: '/tryon', key: 'nav.tryon', icon: 'tryon' }, { to: '/lookbook', key: 'nav.lookbook', icon: 'lookbook' }, { to: '/progress', key: 'nav.progress', icon: 'progress' }, { to: '/lifestyle', key: 'nav.lifestyle', icon: 'lifestyle' },
];
const MOBILE: Item[] = [DESKTOP[0]!, DESKTOP[4]!, DESKTOP[5]!, DESKTOP[6]!];
const MORE: Item[] = [DESKTOP[1]!, DESKTOP[2]!, DESKTOP[3]!, DESKTOP[7]!, DESKTOP[8]!, { to: '/style', key: 'nav.style', icon: 'style' }, { to: '/status', key: 'nav.status', icon: 'status' }, { to: '/settings', key: 'nav.settings', icon: 'settings' }];

export function MockBanner() {
  const { mock } = useApp();
  const t = useT();
  if (!mock) return null;
  return (
    <div role="note" data-testid="mock-banner" className="border-b border-champagne2/60 bg-[#14110b] px-4 py-1.5 text-center text-[12px] text-champagne">
      <strong className="mr-2 font-mono tracking-[0.18em]">{t('banner.mock')}</strong>
      <span className="text-champagne/80">{t('banner.mockBody')}</span>
    </div>
  );
}

function LocaleSwitch() {
  const { locale, setLocale } = useApp();
  return (
    <div className="flex items-center gap-1 font-mono text-[11px] tracking-[0.14em]" role="group" aria-label="Language">
      {(['en', 'de'] as const).map((l) => (
        <button key={l} onClick={() => void setLocale(l)} aria-pressed={locale === l} className={cx('rounded-[2px] px-1.5 py-1 uppercase transition-colors', locale === l ? 'text-champagne' : 'text-mute hover:text-bone')}>{l}</button>
      ))}
    </div>
  );
}

export function Shell() {
  const { user, signOut } = useApp();
  const t = useT();
  const loc = useLocation();
  const nav = useNavigate();
  const [more, setMore] = useState(false);
  const keys = useShortcuts();
  const locale = useLocale();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:bg-bone focus:px-3 focus:py-2 focus:text-ink">{t('nav.skip')}</a>
      <div className="sticky top-0 z-40 bg-ink/70 backdrop-blur-xl">
      <MockBanner />
      <header className="border-b hair">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-6 px-5 md:px-10">
          <Link to="/" className="flex items-center gap-2.5 no-underline" aria-label="Chiaro">
            <Mark />
            <span className="display text-[1.55rem] italic leading-none">Chiaro</span>
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-6 lg:flex">
            {DESKTOP.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => cx('relative py-4 text-[13.5px] no-underline transition-colors', isActive ? 'text-bone after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-champagne' : 'text-mute hover:text-bone')}>
                {t(i.key)}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-4">
            <LocaleSwitch />
            <NavLink to="/style" className="hidden text-mute hover:text-bone lg:block" aria-label={t('nav.style')}><Icon name="style" size={18} /></NavLink>
            <NavLink to="/status" className="hidden text-mute hover:text-bone lg:block" aria-label={t('nav.status')}><Icon name="status" size={18} /></NavLink>
            <NavLink to="/settings" className="hidden text-mute hover:text-bone lg:block" aria-label={t('nav.settings')}><Icon name="settings" size={18} /></NavLink>
          </div>
        </div>
      </header>
      </div>
      {user?.supportive && <div role="note" className="border-b hair bg-plate px-5 py-2 text-center text-[13px] text-silver">{t('banner.supportive')}</div>}
      <main id="main" key={loc.pathname} className="fade min-h-[70dvh]">
        <Outlet />
      </main>
      <footer className="border-t hair px-5 py-8 pb-28 text-center text-[12.5px] text-mute md:pb-10">
        <p>{t('footer.privacy')}</p>
        <button type="button" onClick={() => keys.setOpen(true)} className="mt-3 hidden bg-transparent p-0 font-mono text-[11px] tracking-[0.14em] text-mute underline decoration-line2 underline-offset-4 hover:text-bone lg:inline">{t('kbd.title')} <span aria-hidden>?</span></button>
      </footer>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t hair bg-ink/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        {MOBILE.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => cx('flex flex-col items-center gap-1 py-2.5 text-[11px] no-underline', isActive ? 'text-champagne' : 'text-mute')}>
            <Icon name={i.icon} />{t(i.key)}
          </NavLink>
        ))}
        <button onClick={() => setMore(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] text-mute" aria-haspopup="dialog"><Icon name="more" />{t('nav.more')}</button>
      </nav>
      <ShortcutsDialog open={keys.open} onClose={() => keys.setOpen(false)} />
      <Dialog open={more} onClose={() => setMore(false)} title={t('nav.more')}>
        <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0">
          {MORE.map((i) => (
            <li key={i.to}>
              <Link to={i.to} onClick={() => setMore(false)} className="plate-flat flex items-center gap-3 px-4 py-3.5 text-[14px] no-underline"><Icon name={i.icon} />{t(i.key)}</Link>
            </li>
          ))}
        </ul>
        <button className="btn btn-quiet mt-4" onClick={() => { setMore(false); void signOut().then(() => nav('/login')); }}>{t('auth.signOut')}</button>
        <p className="mt-2 text-[12px] text-mute">{locale.toUpperCase()}</p>
      </Dialog>
    </>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex min-h-[80dvh] max-w-[1200px] items-center px-5 py-10 md:px-10">{children}</div>;
}
