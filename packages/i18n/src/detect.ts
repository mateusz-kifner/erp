import { LOCALES, type Locale } from "./locales";

/**
 * Accept-Language detection — the portable half of the legacy first-visit
 * detection (Next.js pages-router `localeDetection`, which defaulted to true
 * and picked the locale from the request's `Accept-Language` header).
 *
 * The new app has no URL locale prefixes (see ./cookie.ts for the persistence
 * choice), so this function is the piece a server-side wiring can call with
 * `request.headers.get("accept-language")` to reproduce legacy's first-visit
 * behavior. It is pure and unit-tested; the apps/web render path of the
 * current TanStack Start version exposes no request headers to page SSR, so
 * wiring it into the initial render is recorded as a residual gap.
 */
export function detectLocaleFromAcceptLanguage(
  header: string | null | undefined,
): Locale | null {
  if (!header) {
    return null;
  }

  for (const { tag } of parseAcceptLanguage(header)) {
    for (const locale of LOCALES) {
      // Exact match or a regional subtag ("pl-PL", "en_US", ...).
      if (
        tag === locale ||
        tag.startsWith(`${locale}-`) ||
        tag.startsWith(`${locale}_`)
      ) {
        return locale;
      }
    }
  }

  return null;
}

interface LanguageRange {
  tag: string;
  q: number;
}

/**
 * Parse an `Accept-Language` header into language ranges sorted by quality
 * (stable sort: equal q-values keep the header's order, per HTTP semantics).
 * Ranges with `q=0` (explicitly rejected) and empty tags are dropped.
 */
function parseAcceptLanguage(header: string): LanguageRange[] {
  return header
    .split(",")
    .map((part) => {
      const [rawTag, ...params] = part.trim().split(";");
      let q = 1;
      for (const param of params) {
        const [key, value] = param.trim().split("=");
        if (key === "q") {
          const parsed = Number.parseFloat(value ?? "");
          if (!Number.isNaN(parsed)) {
            q = parsed;
          }
        }
      }
      return { tag: (rawTag ?? "").trim().toLowerCase(), q };
    })
    .filter((range) => range.tag !== "" && range.q > 0)
    .sort((a, b) => b.q - a.q);
}
