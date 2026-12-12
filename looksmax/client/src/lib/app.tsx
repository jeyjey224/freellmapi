import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ConsentScope } from '../../../shared/common';
import { get, patch, post, setCsrf } from './api';
import { I18nProvider, detectLocale, type Locale } from './i18n';

export interface User { id: string; email: string; displayName: string | null; locale: Locale; adult: boolean; supportive: boolean }
export interface ConsentView { version: string; providerHost: string; providerName: string; mock: boolean; scopes: Record<ConsentScope, { granted: boolean; at: string | null }> }
interface Me { user: User | null; csrfToken: string | null; consent?: ConsentView; ai?: { provider: string; host: string; mock: boolean; usage: { used: number; budget: number } } }

interface AppState {
  ready: boolean;
  user: User | null;
  consent: ConsentView | null;
  mock: boolean;
  aiHost: string;
  usage: { used: number; budget: number } | null;
  locale: Locale;
  setLocale: (l: Locale) => Promise<void>;
  refresh: () => Promise<void>;
  signedIn: (user: User, csrf: string) => Promise<void>;
  signOut: () => Promise<void>;
  setSupportive: (on: boolean) => Promise<void>;
  setConsent: (c: ConsentView) => void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = (): AppState => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [guestLocale, setGuestLocale] = useState<Locale>(detectLocale());
  const [mockGuest, setMockGuest] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const m = await get<Me>('/api/auth/me');
      setCsrf(m.csrfToken);
      setMe(m);
      if (!m.user) {
        // The mock banner must also show on the sign-in screen; /api/status is public and cheap without ?deep.
        get<{ mock: boolean }>('/api/status').then((s) => setMockGuest(Boolean(s.mock))).catch(() => undefined);
      }
    } catch {
      setMe({ user: null, csrfToken: null });
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const locale: Locale = me?.user?.locale ?? guestLocale;
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const value = useMemo<AppState>(() => ({
    ready: me !== null,
    user: me?.user ?? null,
    consent: me?.consent ?? null,
    mock: Boolean(me?.ai?.mock ?? mockGuest),
    aiHost: me?.ai?.host ?? '',
    usage: me?.ai?.usage ?? null,
    locale,
    refresh,
    setLocale: async (l) => {
      localStorage.setItem('chiaro_locale', l);
      setGuestLocale(l);
      if (me?.user) {
        await patch('/api/auth/me', { locale: l });
        setMe((m) => (m?.user ? { ...m, user: { ...m.user, locale: l } } : m));
      }
    },
    signedIn: async (user, csrf) => { setCsrf(csrf); setMe((m) => ({ ...(m ?? {}), user, csrfToken: csrf })); await refresh(); },
    signOut: async () => { await post('/api/auth/logout'); setCsrf(null); setMe({ user: null, csrfToken: null }); void refresh(); },
    setSupportive: async (on) => { await post('/api/lifestyle/supportive', { enabled: on }); await refresh(); },
    setConsent: (c) => setMe((m) => (m ? { ...m, consent: c } : m)),
  }), [me, mockGuest, locale, refresh]);

  return (
    <Ctx.Provider value={value}>
      <I18nProvider locale={locale}>{children}</I18nProvider>
    </Ctx.Provider>
  );
}
