import en from "./locales/en.json";
import pl from "./locales/pl.json";

/**
 * Locale constants and dictionary resolution — the portable core of the
 * legacy i18n setup (`next.config.mjs` `i18n` block + `src/hooks/useTranslation.ts`).
 *
 * Legacy semantics carried over 1:1:
 *
 * - Locales: `["en", "pl"]`, default `"pl"` (the legacy `next.config.mjs`
 *   `i18n` config; the legacy pages-router detection semantics live in
 *   ./detect.ts and ./cookie.ts).
 * - Dictionary selection: legacy `useTranslation` did
 *   `const locale = router.locale ?? "pl"; return locale === "pl" ? pl : en`
 *   — a missing locale falls back to the default (Polish), and ONLY `"pl"`
 *   selects the Polish dictionary; anything else gets English.
 *   `getDictionary` below keeps that expression verbatim.
 *
 * The dictionaries themselves (`./locales/*.json`) are byte-identical
 * carry-overs of the legacy `src/locales/*.json`; domain-stage ports add
 * their page strings here as the legacy app grew its dictionary.
 */

export const LOCALES = ["en", "pl"] as const;

export type Locale = (typeof LOCALES)[number];

/** Legacy `defaultLocale` — also the fallback for a missing/unknown locale. */
export const DEFAULT_LOCALE: Locale = "pl";

/**
 * The shape of a translation dictionary, derived from the English carry-over
 * (no hand-maintained key list, no churn when keys are added). `useTranslation`
 * returns this, so feature-package code gets typed, autocomplete-able keys:
 * `t.customer.singular`, `t.sign_out`, ...
 */
export type TranslationDictionary = typeof en;

/**
 * Resolve the dictionary for a locale string, faithfully to legacy
 * `useTranslation`: `locale ?? DEFAULT_LOCALE`, then `=== "pl" ? pl : en`.
 *
 * Accepts anything (cookie values, header fragments, `router.locale`-style
 * strings); invalid input degrades the same way legacy did — unknown strings
 * get English, missing input gets the default locale.
 */
export function getDictionary(locale?: string | null): TranslationDictionary {
  const resolved = locale ?? DEFAULT_LOCALE;
  return resolved === "pl" ? pl : en;
}
