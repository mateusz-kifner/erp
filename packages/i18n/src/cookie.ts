import type { Locale } from "./locales";

/**
 * Locale persistence — the cookie that replaces the legacy URL locale
 * prefix.
 *
 * Legacy (Next.js pages-router i18n) kept the active locale in the URL
 * (`/pl/...`, `/en/...`) and switched via `router.push(path, query,
 * { locale })`. TanStack Start routes are file-based with no locale prefix,
 * so the new app persists the choice in a plain (non-HttpOnly — client code
 * must read it to sync the first render) cookie instead. Switching stays
 * equivalent to legacy: instant, no reload, survives navigation.
 *
 * The serialize helper is also usable server-side (`Set-Cookie` header) for
 * a future request-level wiring of ./detect.ts.
 */

export const LOCALE_COOKIE_NAME = "bluevoid-locale";

const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Parse a locale out of a `Cookie` header string; `null` when absent/invalid. */
export function parseLocaleFromCookieString(
  cookieString: string | null | undefined,
): Locale | null {
  if (!cookieString) {
    return null;
  }

  for (const part of cookieString.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() !== LOCALE_COOKIE_NAME) {
      continue;
    }
    const value = part.slice(separator + 1).trim();
    return value === "en" || value === "pl" ? value : null;
  }

  return null;
}

/**
 * Serialize the locale cookie for `document.cookie = ...` (client) or a
 * `Set-Cookie` response header (server): one year, site-wide, lax.
 */
export function serializeLocaleCookie(locale: Locale): string {
  return `${LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}
