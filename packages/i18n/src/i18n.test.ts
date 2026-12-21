import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_COOKIE_NAME,
  detectLocaleFromAcceptLanguage,
  getDictionary,
  parseLocaleFromCookieString,
  serializeLocaleCookie,
  type Locale,
  type TranslationDictionary,
} from "./index";

// The legacy dictionaries (root src/locales/*.json) carried over byte-for-byte
// into ./locales/*.json. These tests pin the carry-over: the legacy app's
// observable behavior (key resolution + fallbacks) must keep working for both
// locales, and the two dictionaries must stay structurally identical.

function collectKeyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    collectKeyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("locale constants", () => {
  it("carries over the legacy locale list and default", () => {
    // next.config.mjs: i18n: { locales: ["en", "pl"], defaultLocale: "pl" }
    expect(LOCALES).toEqual(["en", "pl"]);
    expect(DEFAULT_LOCALE).toBe("pl");
  });
});

describe("getDictionary (legacy useTranslation selection)", () => {
  it("resolves English keys", () => {
    const t: TranslationDictionary = getDictionary("en");
    expect(t.language).toBe("Language");
    expect(t.customer.singular).toBe("customer");
    expect(t.customer.plural).toBe("customers");
    expect(t["order-archive"].plural).toBe("archived orders");
    expect(t.sign_out).toBe("Sign Out");
  });

  it("resolves Polish keys", () => {
    const t: TranslationDictionary = getDictionary("pl");
    expect(t.language).toBe("Język");
    expect(t.customer.singular).toBe("klient");
    expect(t.customer.plural).toBe("klienci");
    expect(t["order-archive"].plural).toBe("zamówienia archiwalne");
    expect(t.sign_out).toBe("Wyloguj");
  });

  it("falls back like legacy: missing locale -> default (pl), anything else -> en", () => {
    // Legacy: `const locale = router.locale ?? "pl"; return locale === "pl" ? pl : en`
    expect(getDictionary().customer.singular).toBe("klient");
    expect(getDictionary(null).customer.singular).toBe("klient");
    expect(getDictionary(undefined).customer.singular).toBe("klient");
    expect(getDictionary("pl").customer.singular).toBe("klient");
    expect(getDictionary("en").customer.singular).toBe("customer");
    // Only "pl" selects Polish — an unknown string got English in legacy too.
    expect(getDictionary("fr").customer.singular).toBe("customer");
  });
});

describe("dictionary carry-over parity", () => {
  it("en and pl have identical key structures", () => {
    const en = getDictionary("en");
    const pl = getDictionary("pl");
    const enPaths = collectKeyPaths(en).sort();
    const plPaths = collectKeyPaths(pl).sort();
    expect(plPaths).toEqual(enPaths);
    // Sanity: the legacy dictionaries are deep (nested singular/plural groups),
    // not flattened to a handful of keys.
    expect(enPaths.length).toBeGreaterThan(100);
  });

  it("every string value is present in both locales", () => {
    const en = collectKeyPaths(getDictionary("en"));
    const pl = collectKeyPaths(getDictionary("pl"));
    expect(new Set(pl)).toEqual(new Set(en));
  });
});

describe("detectLocaleFromAcceptLanguage", () => {
  it("picks the configured locale from a header", () => {
    expect(detectLocaleFromAcceptLanguage("pl-PL,pl;q=0.9,en-US;q=0.8")).toBe(
      "pl",
    );
    expect(detectLocaleFromAcceptLanguage("en-US,en;q=0.9,pl;q=0.8")).toBe(
      "en",
    );
    expect(detectLocaleFromAcceptLanguage("en")).toBe("en");
    expect(detectLocaleFromAcceptLanguage("pl")).toBe("pl");
    expect(detectLocaleFromAcceptLanguage("PL-pl")).toBe("pl");
    expect(detectLocaleFromAcceptLanguage("en_GB")).toBe("en");
  });

  it("respects q-values (higher quality wins, q=0 is a rejection)", () => {
    expect(
      detectLocaleFromAcceptLanguage("de-DE,de;q=0.9,en;q=0.8,pl;q=0.7"),
    ).toBe("en");
    expect(
      detectLocaleFromAcceptLanguage("pl;q=0.2,en;q=0.9"),
    ).toBe("en");
    expect(detectLocaleFromAcceptLanguage("en;q=0,pl;q=0.5")).toBe("pl");
    expect(detectLocaleFromAcceptLanguage("en;q=0")).toBeNull();
  });

  it("returns null for headers without a configured locale", () => {
    expect(detectLocaleFromAcceptLanguage("de-DE,de;q=0.9")).toBeNull();
    expect(detectLocaleFromAcceptLanguage("*")).toBeNull();
    expect(detectLocaleFromAcceptLanguage("")).toBeNull();
    expect(detectLocaleFromAcceptLanguage(null)).toBeNull();
    expect(detectLocaleFromAcceptLanguage(undefined)).toBeNull();
  });
});

describe("locale cookie", () => {
  it("round-trips a locale through serialize/parse", () => {
    for (const locale of LOCALES satisfies readonly Locale[]) {
      const cookie = serializeLocaleCookie(locale);
      expect(cookie).toContain(`${LOCALE_COOKIE_NAME}=${locale}`);
      expect(cookie).toContain("Path=/");
      expect(cookie).toContain("SameSite=Lax");
      expect(parseLocaleFromCookieString(cookie)).toBe(locale);
    }
  });

  it("finds the locale among other cookies", () => {
    expect(
      parseLocaleFromCookieString(
        `session=abc; ${LOCALE_COOKIE_NAME}=pl; theme=dark`,
      ),
    ).toBe("pl");
  });

  it("rejects missing or invalid values", () => {
    expect(parseLocaleFromCookieString(null)).toBeNull();
    expect(parseLocaleFromCookieString("")).toBeNull();
    expect(parseLocaleFromCookieString("session=abc")).toBeNull();
    expect(parseLocaleFromCookieString(`${LOCALE_COOKIE_NAME}=fr`)).toBeNull();
    expect(parseLocaleFromCookieString(`${LOCALE_COOKIE_NAME}=`)).toBeNull();
  });
});
