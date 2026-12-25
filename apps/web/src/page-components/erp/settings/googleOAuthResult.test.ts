// googleOAuthResult.test.ts — S15's toast mapping is the page's ONLY new
// logic surface (the rest is declarative UI over the S2–S11 procedures),
// so the S11 reason contract gets pinned here: every documented reason
// maps to its dedicated string + variant, and the mapping is TOTAL (an
// unknown reason — a future callback adding one — still surfaces the
// generic error, never silence).
import { describe, expect, it } from "vitest"
import { getDictionary } from "@bluevoid/i18n"

import { googleOAuthToast } from "./googleOAuthResult"

const t = getDictionary("en")

describe("googleOAuthToast — the S11 reason contract", () => {
  it("maps every documented reason to its dedicated string", () => {
    const expected: Array<[string, string]> = [
      ["connected", t.emailSettings.toasts.connected],
      ["disabled", t.emailSettings.toasts.disabled],
      ["invalid-state", t.emailSettings.toasts.invalid_state],
      ["missing-code", t.emailSettings.toasts.missing_code],
      ["exchange-failed", t.emailSettings.toasts.exchange_failed],
      ["no-email", t.emailSettings.toasts.no_email],
      ["denied", t.emailSettings.toasts.denied],
      ["error", t.emailSettings.toasts.error],
    ]
    for (const [reason, message] of expected) {
      expect(googleOAuthToast(reason, t).message, reason).toBe(message)
    }
  })

  it("variants: success for connected, warning for denied, error for the rest", () => {
    expect(googleOAuthToast("connected", t).variant).toBe("success")
    expect(googleOAuthToast("denied", t).variant).toBe("warning")
    for (const reason of [
      "disabled",
      "invalid-state",
      "missing-code",
      "exchange-failed",
      "no-email",
      "error",
    ]) {
      expect(googleOAuthToast(reason, t).variant, reason).toBe("error")
    }
  })

  it("is total: an unknown reason degrades to the generic error", () => {
    expect(googleOAuthToast("some-future-reason", t)).toEqual({
      variant: "error",
      message: t.emailSettings.toasts.error,
    })
    expect(googleOAuthToast("", t).variant).toBe("error")
  })

  it("resolves through the Polish dictionary too (parity carries the keys)", () => {
    const pl = getDictionary("pl")
    expect(googleOAuthToast("connected", pl).message).toBe(
      pl.emailSettings.toasts.connected
    )
    expect(googleOAuthToast("connected", pl).message).not.toBe(
      t.emailSettings.toasts.connected
    )
  })
})
