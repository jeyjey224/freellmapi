import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { en } from '../locales/en';
import { de } from '../locales/de';

export type Locale = 'en' | 'de';
export type Key = keyof typeof en;
export type Dict = Record<Key, string>;
const DICTS: Record<Locale, Dict> = { en, de };

export function detectLocale(): Locale {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('chiaro_locale') : null;
  if (saved === 'en' || saved === 'de') return saved;
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export type T = (key: Key, vars?: Record<string, string | number>) => string;

/** Dynamic keys (`t(`x.${y}` as Key)`) bypass the compiler, so a missing one is reported once instead of silently showing the key. */
const reported = new Set<string>();
function missing(key: string): void {
  if (reported.has(key)) return;
  reported.add(key);
  console.error(`[i18n] missing translation key: ${key}`);
}

const Ctx = createContext<{ locale: Locale; t: T }>({ locale: 'en', t: (k) => en[k] as string });

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const t = useCallback<T>((key, vars) => {
    let s: string | undefined = DICTS[locale][key] ?? (en[key] as string | undefined);
    if (s === undefined) { missing(key); s = key; }
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  }, [locale]);
  const value = useMemo(() => ({ locale, t }), [locale, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useT = (): T => useContext(Ctx).t;
export const useLocale = (): Locale => useContext(Ctx).locale;

/** Picks the localized string of a shared { en, de } pair (instrument texts). */
export const pick = (l: { en: string; de: string }, locale: Locale): string => l[locale] ?? l.en;
