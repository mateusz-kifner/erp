// Step 6.4 stage S4 (docs/step6-email-modernization-plan.md §7 row S4,
// §3.2): the best-effort IMAP wire ops behind the folder LIFECYCLE —
// moveMessage/restore (MOVE with special-use folder provisioning) and
// permanentDelete (DELETE + EXPUNGE purge). S3 owns ./flags.ts (STORE/
// MOVE); this module adds the lifecycle-specific ops on top, reusing
// flags.ts's per-mailbox-group uid_validity guard.
//
// - ensureSpecialUseFolder: RFC 6154 special-use CREATE for the DB-side
//   system folders (Trash/Archive/Drafts/Sent, plan §3.2) when the
//   server does not have them yet — best-effort, never throws.
// - moveMessagesToFolder: provision-then-MOVE composite — the delegate
//   in ../server-ops.ts runs it for every moveMessages op, so every
//   move into a system folder converges on an existing server mailbox.
// - deleteMessagesOnTargets: UID DELETE + EXPUNGE purge, uid_validity-
//   guarded like every S3+ wire op (plan §3.1: "a stale UID must never
//   MOVE/DELETE the wrong server message"; §3.2: permanent delete is
//   the DB purge + best-effort IMAP DELETE+EXPUNGE).
//
// imapflow notes (verified against the installed 1.0.164 dist):
// - `messageDelete(uids, { uid: true })` issues `UID STORE <uids>
//   +FLAGS (\Deleted)` and then `UID EXPUNGE <uids>` when the server
//   advertises UIDPLUS, else a plain `EXPUNGE` (lib/commands/expunge.js)
//   — \Deleted must be in PERMANENTFLAGS (the fixture advertises it).
// - The PUBLIC `mailboxCreate(path)` sends a bare `CREATE <path>` with
//   no mailbox attributes (lib/commands/create.js takes none), but
//   special-use mailboxes are created per RFC 6154 as
//   `CREATE <path> (\HasNoChildren \Trash)`. The low-level `exec` the
//   command handlers themselves use (create.js calls
//   connection.exec('CREATE', ...)) compiles nested attribute arrays
//   into exactly that wire (verified by compiling the attribute
//   structure against the installed compiler); it is absent from
//   @types/imapflow, hence the narrow local interface + cast below.
// - `list()` (LIST "" *) answers the existence probe; folder names are
//   compared exactly (RFC 3501: mailbox names are case-sensitive —
//   servers that differ converge through the ALREADYEXISTS path).
// - ALREADYEXISTS detection mirrors imapflow's own getStatusCode
//   (lib/tools.js, as used by its CREATE handler): the response code
//   lives in attributes[0].section[0].value.
import type { ImapFlow } from "imapflow";
import Logger from "js-logger";
import type { EmailServerOpTarget } from "@bluevoid/email-message/serverOps";
import {
  applyPerMailboxGroup,
  moveMessagesOnTargets,
  type ServerOpOutcome,
} from "./flags";

/**
 * The DB-side system folders (plan §3.2) and their RFC 6154 special-use
 * attributes. A move whose destination is one of these provisions the
 * server-side mailbox (best-effort CREATE) before the MOVE; every other
 * destination (an IMAP folder path) must already exist on the server —
 * arbitrary folders are never auto-created (recorded decision: the plan
 * scopes folder creation to "missing special-use").
 */
export const SPECIAL_USE_FOLDERS: Readonly<Record<string, string>> = {
  Trash: "\\Trash",
  Archive: "\\Archive",
  Drafts: "\\Drafts",
  Sent: "\\Sent",
};

/**
 * Outcome of one special-use provisioning attempt (see
 * ensureSpecialUseFolder).
 */
export type SpecialUseFolderOutcome =
  /** The folder already existed (LIST probe). */
  | "exists"
  /** CREATE issued and accepted. */
  | "created"
  /** CREATE raced with another client: the server answered ALREADYEXISTS. */
  | "already-exists"
  /**
   * CREATE failed for any other reason (logged) — the caller still
   * attempts the MOVE (best-effort contract, plan §3.2/§8 risk 4).
   */
  | "failed";

/** The narrow slice of imapflow's internal command API this module needs. */
interface ImapFlowRawExec {
  /**
   * Resolves on the tagged OK/BYE with `{ response, next }` — the
   * reader loop (lib/imap-flow.js reader(), OK/BYE case) BLOCKS on
   * `await new Promise(resolve => request.resolve({ response, next:
   * resolve }))` until `next()` is called; every imapflow command
   * handler does so after its exec (e.g. lib/commands/create.js). A
   * raw caller MUST call `next()` too or the reader stalls forever and
   * every following server response goes unprocessed. On NO/BAD the
   * promise REJECTS with err.response instead (no next() involved).
   */
  exec(
    command: string,
    attributes: RawExecAttribute[],
  ): Promise<{ next?: () => void } | undefined>;
}
type RawExecAttribute =
  | { type: "ATOM"; value: string }
  | RawExecAttribute[];

/**
 * imapflow's getStatusCode (lib/tools.js) over a rejected command's
 * response — the [CODE] the server attached to the NO/BAD.
 */
function responseStatusCode(error: unknown): string | undefined {
  const response = (
    error as {
      response?: { attributes?: Array<{ section?: Array<{ value?: unknown }> }> };
    }
  )?.response;
  const value = response?.attributes?.[0]?.section?.[0]?.value;
  return typeof value === "string" ? value.toUpperCase().trim() : undefined;
}

/**
 * Ensures the server has `path` as a special-use mailbox (RFC 6154):
 * LIST probe, then `CREATE <path> (\HasNoChildren <specialUse>)` when
 * missing, then a best-effort SUBSCRIBE (imapflow's own mailboxCreate
 * subscribes to new folders — lib/commands/create.js; a subscribe
 * failure here is cosmetic and never fails the attempt). Never throws:
 * every failure is logged and reported as "failed".
 */
export async function ensureSpecialUseFolder(
  client: ImapFlow,
  path: string,
  specialUse: string,
): Promise<SpecialUseFolderOutcome> {
  try {
    const folders = await client.list();
    if (folders.some((folder) => folder.path === path)) return "exists";
  } catch (error) {
    Logger.warn(
      `email move: LIST probe failed for special-use folder ${path}:`,
      error,
    );
    // The probe failed but the folder may well exist — fall through to
    // CREATE; ALREADYEXISTS (if the server reports it) converges.
  }
  try {
    const raw = client as unknown as ImapFlowRawExec;
    const result = await raw.exec("CREATE", [
      { type: "ATOM", value: path },
      [
        { type: "ATOM", value: "\\HasNoChildren" },
        { type: "ATOM", value: specialUse },
      ],
    ]);
    // Reader-loop handshake (ImapFlowRawExec.exec docblock): the OK
    // response only unblocks imapflow's reader once next() is called —
    // without it every later command on this connection would hang.
    result?.next?.();
    await client.mailboxSubscribe(path).catch((error: unknown) => {
      Logger.warn(
        `email move: subscribe to new special-use folder ${path} failed:`,
        error,
      );
    });
    return "created";
  } catch (error) {
    if (responseStatusCode(error) === "ALREADYEXISTS") {
      // Another client created it between our probe and our CREATE.
      return "already-exists";
    }
    Logger.warn(
      `email move: CREATE special-use folder ${path} failed:`,
      error,
    );
    return "failed";
  }
}

/**
 * MOVE with special-use provisioning: when `destination` is a DB-side
 * system folder (plan §3.2), ensure the server mailbox exists first
 * (best-effort — a provisioning failure is logged and the MOVE is still
 * attempted), then run the S3 guarded MOVE (uid_validity per source
 * mailbox group). An empty target list provisions nothing and moves
 * nothing.
 */
export async function moveMessagesToFolder(
  client: ImapFlow,
  targets: EmailServerOpTarget[],
  destination: string,
): Promise<ServerOpOutcome> {
  if (targets.length === 0) {
    return { applied: 0, skippedStaleValidity: 0, skippedError: 0 };
  }
  const candidate = SPECIAL_USE_FOLDERS[destination];
  const specialUse = typeof candidate === "string" ? candidate : undefined;
  if (specialUse !== undefined) {
    const provisioned = await ensureSpecialUseFolder(
      client,
      destination,
      specialUse,
    );
    if (provisioned === "failed") {
      Logger.warn(
        `email move: special-use folder ${destination} could not be provisioned — attempting the MOVE anyway`,
      );
    }
  }
  return moveMessagesOnTargets(client, targets, destination);
}

/**
 * Permanent-delete purge (plan §3.2): UID DELETE + EXPUNGE over the
 * targets — `messageDelete(uids, {uid:true})` issues `UID STORE <uids>
 * +FLAGS (\Deleted)` + `UID EXPUNGE <uids>` (UIDPLUS) per group. The
 * target's `mailbox` is the folder the message lives in (the service
 * collects targets BEFORE the DB rows are deleted). uid_validity-
 * guarded like every S3+ wire op; never throws.
 */
export async function deleteMessagesOnTargets(
  client: ImapFlow,
  targets: EmailServerOpTarget[],
): Promise<ServerOpOutcome> {
  return applyPerMailboxGroup(
    client,
    targets,
    async (_mailbox, uids) => {
      await client.messageDelete(uids, { uid: true });
    },
    "deleteMessages",
  );
}
