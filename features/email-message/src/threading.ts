// Threading key derivation — step 6.4 (docs/step6-email-modernization-
// plan.md §3.1 `thread_key`, §9 rows S2/S5). One grouping key per
// message so the list UI can group a conversation (latest + count) and
// the reading pane can show a thread with expandable siblings.
//
// FALLBACK CHAIN (deliberate fix of the plan §3.1 literal rule):
//   firstReference(messageReferences) ?? ownMessageId ?? normalizeSubject(subject)
// The plan's literal rule (first reference ?? normalized subject) splits
// a thread's ROOT from its REPLIES: a reply keys on the root's
// Message-ID, but the root itself has no references, so it would key on
// its normalized subject and never group with its own replies. Falling
// back to the message's OWN Message-ID before the subject makes root and
// reply compute the same key. Recorded in the S2 commit + stage report;
// S5 (thread query/grouping) inherits this rule.
//
// Kept dependency-free (no drizzle, no mailparser) so every stage that
// computes thread columns — transfer/sync (S9), compose send (S6), the
// thread query (S5), draft save (S7) — shares one tested module. It also
// hosts the reply-header rule (buildReplyHeaders, moved here from
// features/email/src/send.ts in S7 so the draft path shares it too).

/**
 * Reply/forward subject prefixes to strip when normalizing, per plan
 * §3.1 ("Re:/Fw:/Od:/… prefixes stripped"). Covers the EN/PL/DE set the
 * plan and the legacy mail traffic use; matched repeatedly so
 * stacked prefixes ("Re: Fwd: …") fully collapse. Deliberately NOT
 * locale-driven — thread keys must be stable across UI languages, so
 * this list is intentionally broader than any one locale.
 */
const SUBJECT_PREFIX =
  /^(re|fw|fwd|aw|wg|od|odp|ot|rv|vw|vs|dp)\s*:\s+/i;

/**
 * Normalized subject: strip reply/forward prefixes (repeatedly), collapse
 * internal whitespace runs, case-fold, trim. `null`/empty result stays
 * `null` — an empty subject must not become the "" key that would group
 * every subject-less message together.
 */
export function normalizeSubject(
  subject: string | null | undefined,
): string | null {
  const stripped = stripSubjectPrefixes(subject);
  if (stripped === null) return null;
  const out = stripped.replace(/\s+/g, " ").trim().toLowerCase();
  return out === "" ? null : out;
}

/**
 * Strip reply/forward prefixes (repeatedly) for DISPLAY — the compose
 * prefill's "never double-prefix" rule (S13, plan §4.4: the subject gets
 * a LOCALIZED Re:/Fwd: prefix, so an existing prefix in the target must
 * come off first). Unlike {@link normalizeSubject} this keeps case and
 * internal whitespace — the result is shown to a human, not used as a
 * grouping key. `null` for null/empty-ish input. A prefix-looking word
 * without the colon-space shape ("Re:", "Revenue") is left intact — the
 * same rule {@link normalizeSubject} follows.
 */
export function stripSubjectPrefixes(
  subject: string | null | undefined,
): string | null {
  if (subject === null || subject === undefined) return null;
  let out = subject.trim();
  let previous: string;
  do {
    previous = out;
    out = out.replace(SUBJECT_PREFIX, "");
  } while (out !== previous);
  out = out.trim();
  return out === "" ? null : out;
}

/**
 * First Message-ID of a References header. mailparser yields
 * `string[] | string | undefined`; a raw string is the whole chain
 * (space-separated tokens). Returns the first token verbatim (already
 * `<id@host>` form) or `null`.
 */
export function firstReference(
  references: string[] | string | null | undefined,
): string | null {
  if (references === null || references === undefined) return null;
  const tokens = Array.isArray(references)
    ? references
    : references.split(/\s+/);
  const first = tokens.find((t) => t !== "");
  return first ?? null;
}

export interface ThreadKeyInput {
  /** References header chain (mailparser shape). */
  messageReferences?: string[] | string | null;
  /** The message's own Message-ID header. */
  messageId?: string | null;
  /** Subject header. */
  subject?: string | null;
}

/**
 * The `thread_key` for one message: first reference when present, else
 * the message's own Message-ID, else the normalized subject, else
 * `null` (nothing to group on — the message simply never groups).
 */
export function deriveThreadKey(input: ThreadKeyInput): string | null {
  return (
    firstReference(input.messageReferences) ??
    input.messageId ??
    normalizeSubject(input.subject)
  );
}

/** The target-row slice buildReplyHeaders needs. */
export interface ReplyTargetHeaders {
  messageId: string | null;
  messageReferences: string | null;
}

/**
 * The reply threading headers, per the S5 handoff rule: References =
 * the target's chain + the target's own Message-ID (oldest first,
 * deduplicated — a malformed target whose chain already carries its own
 * ID does not get it twice); In-Reply-To = the target's Message-ID. A
 * target WITHOUT a Message-ID contributes no In-Reply-To and keeps only
 * its chain (recorded — the thread then groups via the chain or falls
 * back to the subject key downstream).
 *
 * Step 6.4 S7 moved this here from features/email/src/send.ts: the
 * draft-save path (email-message) applies the SAME rule when storing a
 * reply draft's threading columns (§4.4: "In-Reply-To/References
 * carried into the new row's thread columns"), and the dependency runs
 * email → email-message, so the shared home is this module. The send
 * pipeline (features/email/src/send.ts) imports it from here.
 */
export function buildReplyHeaders(target: ReplyTargetHeaders): {
  inReplyTo: string | null;
  references: string[];
} {
  const chain = (target.messageReferences ?? "").split(/\s+/).filter(Boolean);
  const references = [...chain];
  const own = target.messageId;
  if (own && !references.includes(own)) references.push(own);
  return { inReplyTo: own ?? null, references };
}