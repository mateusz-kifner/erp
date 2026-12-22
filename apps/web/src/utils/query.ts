/**
 * Query-param helpers — ported from the legacy `src/utils/query.ts`.
 *
 * The legacy versions took a Next.js `NextRouter`; the new app reads the
 * raw search record (TanStack Router `validateSearch` input /
 * `useSearch({ strict: false })`), so the functions take that record
 * directly. Semantics (arrays, comma-splitting, parseInt, defaults) are
 * unchanged. `getQueryAsIntOrNull` and `getQueryAsStringOrNull` are
 * carried over — the ported pages used just those two; the rest come
 * back with the pages that need them.
 */

/**
 * Function that returns query parameter with given key as int, if there are
 * many elements with given key first is returned.
 * if key doesn't exists or isNaN null is returned
 */
const getQueryAsIntOrNull = (
  query: Record<string, unknown>,
  key: string
): number | null => {
  const value = query[key]
  if (Array.isArray(value)) {
    if (value[0] === undefined) return null
    const queryAsInt = Number.parseInt(String(value[0]))
    return Number.isNaN(queryAsInt) ? null : queryAsInt
  }
  if (typeof value === "string" || typeof value === "number") {
    // Recorded port deviation: TanStack Router's default `parseSearch`
    // JSON-parses search values, so `?id=1` reaches validateSearch as the
    // NUMBER 1 (legacy Next.js always handed `router.query` raw strings).
    // Numbers go through the same parseInt semantics, so e.g. 1.5 truncates
    // to 1 exactly like the legacy parseInt("1.5") did.
    const queryAsInt = Number.parseInt(String(value))
    return Number.isNaN(queryAsInt) ? null : queryAsInt
  }
  return null
}

/**
 * Function that returns query parameter with given key as string, if
 * there are many elements with given key first is returned.
 * if key doesn't exists or the value is empty null is returned
 * (legacy `src/utils/query.ts` semantics, verbatim modulo the raw
 * record vs NextRouter change documented above).
 */
const getQueryAsStringOrNull = (
  query: Record<string, unknown>,
  key: string
): string | null => {
  const value = query[key]
  if (Array.isArray(value)) {
    return value[0] !== undefined && String(value[0]).length > 0
      ? String(value[0])
      : null
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value).length > 0 ? String(value) : null
  }
  return null
}

export { getQueryAsIntOrNull, getQueryAsStringOrNull }
