// Server-side helpers the legacy upload route imported from the app-level
// utils (src/utils/genRandomString.ts). Ported here so the feature package
// stays self-contained (feature packages must not depend on apps/web):
//
// - `genRandomStringServerOnly` from the legacy src/utils/genRandomString.ts
//   (only the ServerOnly variant is used by the upload pipeline; the
//   Math.random variant was not ported — same call as stage D's
//   features/email/src/utils.ts, which carries its own copy for the IMAP
//   pipeline).
import Crypto from "node:crypto";

export function genRandomStringServerOnly(length = 40) {
  return Crypto.randomBytes(length)
    .toString("base64")
    .replaceAll("/", "_")
    .replaceAll("+", "-")
    .replaceAll("=", ".")
    .slice(0, length);
}