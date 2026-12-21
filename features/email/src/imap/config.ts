// Ported from the legacy app (src/server/api/email/imap/config.ts).
//
// Recorded deviations (stage D):
// - `ensureEmailDirs()`: the legacy app relied on the deployment
//   pre-creating `cache/email/` and `uploads/` in the process CWD (a
//   fresh checkout crashed the first download with ENOENT). The port
//   creates both directories lazily (idempotent, recursive) before any
//   write, so the pipeline also works offline in a fresh clone.
// - `isClamEnabled()`: the legacy read `env.ENABLE_CLAMAV` from the
//   t3-env module (src/env.ts, parsed as "true"/"1" → boolean, default
//   false). The new apps/web env contract dropped ENABLE_CLAMAV (it
//   belongs to the uploads stage), so the flag is read straight from
//   `process.env` here with the same legacy parsing. No ClamAV daemon
//   is required unless the flag is on.
import { mkdirSync } from "node:fs";

export const mailDir = "./cache/email/";
export const uploadDir = "./uploads/";

export function ensureEmailDirs() {
  mkdirSync(mailDir, { recursive: true });
  mkdirSync(uploadDir, { recursive: true });
}

export function isClamEnabled() {
  const value = process.env.ENABLE_CLAMAV;
  return value === "true" || value === "1";
}