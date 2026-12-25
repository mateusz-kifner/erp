// Step 6.4 stage S11 (docs/step6-email-modernization-plan.md §5.4): the
// at-rest encryption for `email_oauth_tokens` — the tokens never persist
// in plaintext and never leave the server (the table is unreachable by
// every router query; the §3.5 password-strip precedent made structural
// what a serializer discipline could not).
//
// The envelope (plan §5.4, literal):
//
//   v1.<iv>.<tag>.<ciphertext>   (base64 parts)
//
// AES-256-GCM; the key is DERIVED from the app's existing secret —
// `scryptSync(BETTER_AUTH_SECRET, "bluevoid/email-oauth-token", 32)` —
// so no new secret is required. Rotating BETTER_AUTH_SECRET invalidates
// stored tokens (recorded in the plan as acceptable: they are
// re-obtainable by one consent click); ./store.ts maps a decryption
// failure to the loud "reconnect" denial, never to a silent fallback.
//
// Env reading: BETTER_AUTH_SECRET lives in apps/web's env contract, which
// this package cannot import (dependency direction); the value is read
// straight from `process.env` — the `isClamEnabled()` precedent
// (../imap/config.ts). The key is derived lazily and cached per secret
// (scrypt is deliberately slow; the cache must not survive a rotation —
// a different secret re-derives).
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

/** The envelope version prefix (plan §5.4 literal). */
const ENVELOPE_VERSION = "v1";

/**
 * The scrypt salt — the plan's literal string (§5.4:
 * "bluevoid/email-oauth-token"). Changing it would orphan every stored
 * token; it is part of the on-disk format.
 */
const SCRYPT_SALT = "bluevoid/email-oauth-token";

/** Key length: AES-256 (plan §5.4). */
const KEY_LENGTH = 32;

/** GCM standard IV length (bytes). */
const IV_LENGTH = 12;

/** GCM standard auth-tag length (bytes). */
const TAG_LENGTH = 16;

/** Envelope segment count: version.iv.tag.ciphertext. */
const ENVELOPE_PARTS = 4;

let cachedKey: { secret: string; key: Buffer } | undefined;

function getEncryptionKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is not set — email OAuth tokens cannot be encrypted or decrypted",
    );
  }
  // Re-derive whenever the secret changed (a rotation must invalidate,
  // never reuse, the previous key).
  if (cachedKey?.secret !== secret) {
    cachedKey = { secret, key: scryptSync(secret, SCRYPT_SALT, KEY_LENGTH) };
  }
  return cachedKey.key;
}

/**
 * Encrypt one token (access or refresh) into the §5.4 envelope. The
 * plaintext never leaves this function's arguments.
 */
export function encryptToken(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    ENVELOPE_VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

/**
 * Decrypt one §5.4 envelope back to its plaintext token. Throws on a
 * malformed envelope, a wrong key (the GCM tag check fails) or any
 * tampering — the tag covers version, IV, ciphertext and AAD-free
 * integrity of the whole message.
 */
export function decryptToken(envelope: string): string {
  const parts = envelope.split(".");
  if (
    parts.length !== ENVELOPE_PARTS ||
    parts[0] !== ENVELOPE_VERSION ||
    parts[1] === "" ||
    parts[2] === "" ||
    parts[3] === ""
  ) {
    throw new Error(
      `Malformed email OAuth token envelope (expected ${ENVELOPE_VERSION}.<iv>.<tag>.<ciphertext>)`,
    );
  }
  const iv = Buffer.from(parts[1] as string, "base64");
  const tag = Buffer.from(parts[2] as string, "base64");
  const ciphertext = Buffer.from(parts[3] as string, "base64");
  if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) {
    throw new Error("Malformed email OAuth token envelope (bad IV/tag length)");
  }
  const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  // update+final throws ("Unsupported state or unable to authenticate
  // data") on a wrong key or tampering — the GCM tag verification.
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
    "utf8",
  );
}