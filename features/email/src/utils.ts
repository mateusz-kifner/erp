// Server-side helpers the legacy email IMAP pipeline imported from the
// app-level utils (src/utils/*). Ported here so the feature package
// stays self-contained (feature packages must not depend on apps/web):
//
// - `isMimeImage` from the legacy src/utils/isMimeImage.ts (the app's
//   own copy lives in apps/web/src/utils for its UI; both lists match).
// - `genRandomStringServerOnly` from the legacy
//   src/utils/genRandomString.ts (only the ServerOnly variant is used
//   by the email pipeline; the Math.random variant was not ported).
import Crypto from "node:crypto";

const supportedImageTypes = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/bmp",
  "image/webp",
  "image/svg+xml", // SVG images (vector graphics)
];

export const isMimeImage = (mimeType: string) => {
  return supportedImageTypes.includes(mimeType);
};

export function genRandomStringServerOnly(length = 40) {
  return Crypto.randomBytes(length)
    .toString("base64")
    .replaceAll("/", "_")
    .replaceAll("+", "-")
    .replaceAll("=", ".")
    .slice(0, length);
}