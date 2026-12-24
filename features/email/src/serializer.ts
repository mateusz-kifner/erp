// Step 6.4 stage S2 — the browser-facing credential serializer
// (docs/step6-email-modernization-plan.md §3.5, recorded SECURITY FIX).
//
// `email.getAllConfigs` and `settings.getAllMailCredentials` return
// `email_credentials` rows to the browser; the legacy app leaked the
// IMAP password with them. Both procedures now run their rows through
// `toPublicEmailCredential`: `password` is omitted entirely and a
// derived `hasPassword` boolean answers the only question the UI ever
// had for it ("is a password set?"). Nothing else is omitted — OAuth
// tokens live in `email_oauth_tokens` (S1), a table these queries
// cannot reach, which is exactly why the tokens table exists.
//
// Server-safe AND browser-safe: pure function, type-only deps — the
// barrel re-export must not drag server-only modules into the client
// bundle (see ./index.ts NOTE).
import type { EmailCredential } from "./validator";

/** A credential row with the secret removed and `hasPassword` derived. */
export type PublicEmailCredential = Omit<
  EmailCredential,
  "password"
> & { hasPassword: boolean };

export function toPublicEmailCredential(
  credential: EmailCredential,
): PublicEmailCredential {
  const { password, ...rest } = credential;
  return { ...rest, hasPassword: password !== null && password !== "" };
}