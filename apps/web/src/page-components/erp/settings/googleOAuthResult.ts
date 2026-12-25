// Step 6.4 stage S15 (docs/step6-email-modernization-plan.md §5.3, §7 row
// S15): the `?google_oauth=<reason>` redirect the S11 callback routes fire
// back at THIS settings page, mapped onto a toast.
//
// The reason set is S11's contract (step6-email-s11-report.md, S12
// handoff): connected | disabled | invalid-state | missing-code |
// exchange-failed | no-email | denied | error. Unknown reasons degrade to
// the generic error — a reason this build does not know is still a
// failed connect worth surfacing (the mapping is total).
//
// Variants (recorded): "connected" is a success; "denied" is a WARNING
// (the user cancelled consent — not a server failure); every other reason
// is an error. Sonner is the app's toast surface (useEmailActions precedent).
import type { TranslationDictionary } from "@bluevoid/i18n"

export type GoogleOAuthToastVariant = "success" | "error" | "warning"

export interface GoogleOAuthToast {
  variant: GoogleOAuthToastVariant
  message: string
}

export function googleOAuthToast(
  reason: string,
  t: TranslationDictionary
): GoogleOAuthToast {
  const toasts = t.emailSettings.toasts
  switch (reason) {
    case "connected":
      return { variant: "success", message: toasts.connected }
    case "denied":
      return { variant: "warning", message: toasts.denied }
    case "disabled":
      return { variant: "error", message: toasts.disabled }
    case "invalid-state":
      return { variant: "error", message: toasts.invalid_state }
    case "missing-code":
      return { variant: "error", message: toasts.missing_code }
    case "exchange-failed":
      return { variant: "error", message: toasts.exchange_failed }
    case "no-email":
      return { variant: "error", message: toasts.no_email }
    // "error" and anything unknown land here — the generic failure.
    default:
      return { variant: "error", message: toasts.error }
  }
}
