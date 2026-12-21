import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";

import {
  LOCALE_COOKIE_NAME,
  parseLocaleFromCookieString,
  serializeLocaleCookie,
} from "./cookie";
import {
  DEFAULT_LOCALE,
  getDictionary,
  type Locale,
  type TranslationDictionary,
} from "./locales";

/**
 * React glue: the counterpart of the legacy `useTranslation` hook (which
 * read `router.locale` from the Next.js router). The locale lives in a
 * context provided by `<TranslationsProvider>` at the app root, persisted in
 * the locale cookie (./cookie.ts).
 *
 * SSR note: the current TanStack Start version gives page renders no access
 * to request headers, so the server always renders DEFAULT_LOCALE and the
 * client syncs the persisted choice in a layout effect — before the first
 * paint, so there is neither a hydration mismatch nor a visible flash.
 */

interface TranslationsContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

const TranslationsContext = createContext<TranslationsContextValue | null>(
  null,
);

// `useLayoutEffect` warns on the server; pick it only where `document` exists
// (module-level constant — the choice cannot flip between renders).
const useIsoLayoutEffect =
  typeof document === "undefined" ? useEffect : useLayoutEffect;

export function TranslationsProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  // Sync the persisted choice before the first paint (client-only path).
  useIsoLayoutEffect(() => {
    const stored = parseLocaleFromCookieString(document.cookie);
    if (stored) {
      setLocaleState(stored);
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== "undefined") {
      document.cookie = serializeLocaleCookie(next);
    }
  }, []);

  return (
    <TranslationsContext.Provider value={{ locale, setLocale }}>
      {children}
    </TranslationsContext.Provider>
  );
}

function useTranslationsContext(): TranslationsContextValue {
  const context = useContext(TranslationsContext);
  if (!context) {
    throw new Error(
      `useTranslation/useLocale must be used within <TranslationsProvider> (cookie: ${LOCALE_COOKIE_NAME})`,
    );
  }
  return context;
}

/**
 * The legacy API, verbatim: `const t = useTranslation(); t.customer.singular`
 * — returns the whole dictionary of the active locale, with typed keys
 * (`TranslationDictionary`).
 */
export function useTranslation(): TranslationDictionary {
  return getDictionary(useTranslationsContext().locale);
}

/** The raw locale plus the setter that persists it (cookie + state). */
export function useLocale(): TranslationsContextValue {
  return useTranslationsContext();
}
