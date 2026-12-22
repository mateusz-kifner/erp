/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Ported from the legacy app (src/utils/sortObjectByDateOrNull.ts).
//
// Deviation from legacy, recorded (verification stage): the legacy util
// called `.getTime()` unconditionally, which throws on the STRING dates
// drizzle's `date()` columns produce (e.g. `orders.dateOfCompletion` ->
// "2026-12-23"). Legacy carries the identical latent crash — the task
// list (src/pages/erp/task/index.tsx:84) just never hit it because the
// seeded demo user had no date-bearing orders linked. With representative
// data the legacy page crashes the same way. The port makes string dates
// comparable instead: Date inputs keep the exact legacy behavior, nullish
// inputs keep the null-last ordering, strings parse via `Date.parse`.
const toTime = (value: unknown): number =>
  value instanceof Date ? value.getTime() : (Date.parse(value as string) ?? NaN)

const sortObjectByDateOrNull =
  (keyName: string, sortOrder: "asc" | "desc" = "asc") =>
  (a: any, b: any) => {
    const multiplier = sortOrder === "asc" ? -1 : 1
    if (!a[keyName] && !b[keyName]) return 0
    if (!a[keyName]) return 1
    if (!b[keyName]) return -1
    const aTime = toTime(a[keyName])
    const bTime = toTime(b[keyName])
    if (Number.isNaN(aTime)) return 1
    if (Number.isNaN(bTime)) return -1
    return (aTime - bTime) * multiplier
  }

export default sortObjectByDateOrNull
