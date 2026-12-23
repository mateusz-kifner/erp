// Chat time formatting (step 4 stage C) — design §7.2: "time (dayjs,
// already app-wide via @/lib/dayjs)".
//
// Today → the localized "Today" label + HH:mm; anything older →
// DD.MM.YY HH:mm (the app's Polish-first convention; the label itself
// comes from the dictionary so both locales read correctly).
import dayjs from "dayjs"

export function formatChatTime(value: Date, todayLabel: string): string {
  const date = dayjs(value)
  return date.isToday()
    ? `${todayLabel} ${date.format("HH:mm")}`
    : date.format("DD.MM.YY HH:mm")
}
