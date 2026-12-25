// Step 6.4 stage S9 (docs/step6-email-modernization-plan.md §6.1, §7 row
// S9): the sync engine's proof — a CONFIGURABLE fake IMAP server (the
// S3 flags.test.ts / S4 move.test.ts fixture precedent: the shared
// imap.test.ts fixture cannot express dynamic message sets, a switchable
// UIDVALIDITY or a failing download, which the sync proofs need) plus:
//
// - OFFLINE wire tests (no database, run in the root battery): the exact
//   STATUS / SEARCH UID / UID FETCH (FLAGS) wire the engine rides, and
//   the readMailboxStatus / searchUidRange / fetchMessageSeenFlag
//   contracts (including the missing-mailbox failure);
// - GATED engine tests (skip without DATABASE_URL, the established
//   convention): incremental sync inserts only new uids with
//   seen/thread/uid_validity capture, sync-state transitions
//   (syncing → idle / syncing → error), re-run idempotency (no
//   duplicates), the seeded-coherence baseline surviving a run, the
//   uid_validity-change reset, mid-sync failure leaving coherent
//   RETRYABLE state + recovery, the per-(credential,mailbox) mutex
//   joining concurrent callers, and the event sequence.
//
// Driver used for the stage proof (recorded in the S9 commit + stage
// report):
//
//   docker run -d --name email-s9-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55449:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s9-proof psql -U postgres -c 'CREATE DATABASE email_s9_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55449/email_s9_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55449/email_s9_test \
//     pnpm --filter @bluevoid/email test
//
// Fixtures are RUN-namespaced; afterAll removes every row the file
// created (plus the cached .eml files and the attachment bytes on disk).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { ImapFlow } from "imapflow";

import { fetchMessageSeenFlag } from "./transfer";
import { readMailboxStatus, searchUidRange, syncMailbox, type SyncEvent } from "./sync";
import { resolveEmailCacheFileName } from "./utils";

// ---------------------------------------------------------------------------
// Configurable fake IMAP server (test fixture)
// ---------------------------------------------------------------------------

interface FakeSyncMessage {
  uid: number;
  seen: boolean;
  raw: Buffer;
}

interface FakeSyncImap {
  port: number;
  /** Mutable between runs — the incremental-sync proofs add uids. */
  messages: FakeSyncMessage[];
  /** Mutable — the uid_validity-change proof flips it mid-suite. */
  uidValidity: number;
  /** Uids whose BODY[] fetch answers NO — the mid-sync-failure proof. */
  failDownloadUids: Set<number>;
  /** Known folder names (LIST matching + STATUS/SELECT existence). */
  mailboxes: string[];
  /** Every command line the server received (tag stripped). */
  commands: string[];
  reset(): void;
  close(): Promise<void>;
}

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function buildEml(
  subject: string,
  extraHeaders: string[] = [],
  withAttachment = false,
): Buffer {
  const lines = [
    "From: Jan Kowalski <jan@example.com>",
    "To: BlueVoid Admin <admin@bluevoid.local>",
    `Subject: ${subject}`,
    "Date: Sun, 20 Dec 2026 09:00:00 +0000",
    `Message-ID: <${subject.replace(/\W+/g, "-").toLowerCase()}@fake.local>`,
    ...extraHeaders,
  ];
  if (!withAttachment) {
    return Buffer.from(
      [...lines, "MIME-Version: 1.0", "Content-Type: text/plain", "", "Treść wiadomości testowej.", ""].join("\r\n"),
      "utf8",
    );
  }
  return Buffer.from(
    [
      ...lines,
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="fakebound"',
      "",
      "--fakebound",
      'Content-Type: text/plain; charset="utf-8"',
      "",
      "Załącznik poniżej.",
      "",
      "--fakebound",
      'Content-Type: image/png; name="pixel.png"',
      'Content-Disposition: attachment; filename="pixel.png"',
      "Content-Transfer-Encoding: base64",
      "",
      PNG_BASE64,
      "--fakebound--",
      "",
    ].join("\r\n"),
    "utf8",
  );
}

const UID1_MESSAGE_ID = "<order-confirmation@fake.local>";

function defaultMessages(): FakeSyncMessage[] {
  return [
    {
      uid: 1,
      seen: false,
      raw: buildEml("Order confirmation"),
    },
    {
      // A reply to uid 1 — the thread-capture proof (In-Reply-To /
      // References chain, the imap.test.ts fixture's shape).
      uid: 2,
      seen: false,
      raw: buildEml("Weekly report", [
        `In-Reply-To: ${UID1_MESSAGE_ID}`,
        `References: ${UID1_MESSAGE_ID}`,
      ]),
    },
    {
      // Read on the server + carrying an attachment — the seen-capture
      // and the transfer-reuse (files rows + join rows) proofs.
      uid: 3,
      seen: true,
      raw: buildEml("New design files", [], true),
    },
  ];
}

function parseUidSpec(spec: string, maxUid: number): number[] {
  // The engine only ever sends `N:*` / `*`; A:B and single N are handled
  // for fixture honesty. Uids beyond the fixture's set simply match
  // nothing.
  const all: number[] = [];
  for (const part of spec.split(",")) {
    if (part === "*") {
      all.push(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
      continue;
    }
    const nums = part
      .split(":")
      .map((v) => Number.parseInt(v, 10))
      .filter((v) => Number.isFinite(v));
    const start = nums[0] ?? 1;
    const end = nums.length > 1 ? (nums[1] ?? maxUid) : maxUid;
    for (let i = start; i <= end; i++) all.push(i);
  }
  return all;
}

function handleLine(
  fake: FakeSyncImap,
  socket: net.Socket,
  line: string,
): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  let rest = space === -1 ? "" : line.slice(space + 1);
  fake.commands.push(rest);

  let uidMode = false;
  if (rest.toUpperCase().startsWith("UID ")) {
    uidMode = true;
    rest = rest.slice(4);
  }
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);

  const send = (s: string) => socket.write(s);
  const maxUid = fake.messages.reduce((m, x) => Math.max(m, x.uid), 0);
  const nextUid = maxUid + 1;

  switch (cmd) {
    case "CAPABILITY":
      send("* CAPABILITY IMAP4rev1\r\n");
      send(`${tag} OK CAPABILITY completed\r\n`);
      break;
    case "NAMESPACE":
      send('* NAMESPACE (("" ".")) NIL NIL\r\n');
      send(`${tag} OK NAMESPACE completed\r\n`);
      break;
    case "LOGIN":
      send(`${tag} OK LOGIN completed\r\n`);
      break;
    case "NOOP":
      send(`${tag} OK NOOP completed\r\n`);
      break;
    case "LOGOUT":
      send("* BYE fake-sync-imap closing connection\r\n");
      send(`${tag} OK LOGOUT completed\r\n`);
      socket.end();
      break;
    case "SELECT":
    case "EXAMINE": {
      const name = args.replace(/"/g, "").split(" ")[0] ?? "";
      if (name !== "INBOX" && !fake.mailboxes.includes(name)) {
        send(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        break;
      }
      send(`* ${fake.messages.length} EXISTS\r\n`);
      send("* 0 RECENT\r\n");
      send("* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n");
      send(
        "* OK [PERMANENTFLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)] Limited\r\n",
      );
      send(`* OK [UIDVALIDITY ${fake.uidValidity}] UIDs valid\r\n`);
      send(`* OK [UIDNEXT ${nextUid}] Next UID\r\n`);
      send(`${tag} OK [READ-WRITE] ${cmd} completed\r\n`);
      break;
    }
    case "LIST": {
      // RFC 3501: an empty pattern matches nothing (imapflow's namespace
      // probe); a specific pattern matches exact names only (status.js's
      // existence probe for a missing mailbox must come back empty).
      const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
        p.startsWith('"') ? p.slice(1, -1) : p,
      );
      const pattern = tokens[1] ?? "";
      const matched =
        pattern === "*"
          ? fake.mailboxes
          : pattern !== "" && fake.mailboxes.includes(pattern)
            ? [pattern]
            : [];
      for (const name of matched) {
        send(`* LIST (\\HasNoChildren) "." ${name}\r\n`);
      }
      send(`${tag} OK LIST completed\r\n`);
      break;
    }
    case "STATUS": {
      // `STATUS <path> (<items>)` — the engine's readMailboxStatus.
      const match = args.match(/^"?([^"\s]+)"?\s+\((.*)\)\s*$/);
      const path = match?.[1];
      if (!path || !fake.mailboxes.includes(path)) {
        // NO — imapflow then probes LIST "" <path>; an empty answer makes
        // it throw NotFound (lib/commands/status.js).
        send(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        break;
      }
      send(
        `* STATUS ${path} (MESSAGES ${fake.messages.length} UIDNEXT ${nextUid} UIDVALIDITY ${fake.uidValidity})\r\n`,
      );
      send(`${tag} OK STATUS completed\r\n`);
      break;
    }
    case "LSUB":
      // mailboxOpen probes LIST+LSUB before SELECT (subscribed state);
      // an OK with no entries answers the probe (the imap.test.ts
      // fixture's pattern).
      send(`${tag} OK LSUB completed\r\n`);
      break;
    case "SEARCH": {
      // The engine's form: `SEARCH UID <spec>` (imapflow compiles
      // { uid: "N:*" } to exactly that). Plain SEARCH answers ALL.
      let spec = "ALL";
      if (args.toUpperCase().startsWith("UID ")) {
        spec = args.slice(4).trim();
      } else if (args.toUpperCase() === "ALL") {
        spec = "*";
      }
      const present = new Set(fake.messages.map((m) => m.uid));
      const uids =
        spec === "ALL"
          ? fake.messages.map((m) => m.uid)
          : parseUidSpec(spec, maxUid).filter((uid) => present.has(uid));
      uids.sort((a, b) => a - b);
      send(uids.length ? `* SEARCH ${uids.join(" ")}\r\n` : "* SEARCH\r\n");
      send(`${tag} OK SEARCH completed\r\n`);
      break;
    }
    case "FETCH": {
      // `<uid> (<items>)` — single-uid targets (the engine and the
      // transfer fetch one message at a time). ITEMS: FLAGS and/or
      // BODY[]; a uid in failDownloadUids answers NO on BODY[].
      const match = args.match(/^(\d+)\s+\((.*)\)\s*$/);
      const target = match?.[1];
      const items = match?.[2];
      const message = fake.messages.find((m) => m.uid === Number.parseInt(target ?? "", 10));
      if (!match || target === undefined || items === undefined || !message) {
        send(`${tag} NO [UNAVAILABLE] Message not found\r\n`);
        break;
      }
      const wantsFlags = /\bFLAGS\b/i.test(items);
      const wantsBody = /body(\.peek)?\[\]/i.test(items);
      if (wantsBody && !wantsFlags && fake.failDownloadUids.has(message.uid)) {
        send(`${tag} NO [TEMPORARY] fetch failed\r\n`);
        break;
      }
      const prefix = wantsFlags
        ? `* ${message.uid} FETCH (FLAGS (${message.seen ? "\\Seen" : ""}) UID ${message.uid}`
        : `* ${message.uid} FETCH (`;
      if (wantsBody) {
        if (wantsFlags) send(`${prefix} BODY[] {${message.raw.length}}\r\n`);
        else send(`* ${message.uid} FETCH (BODY[] {${message.raw.length}}\r\n`);
        socket.write(message.raw);
        send(")\r\n");
      } else {
        send(`${prefix})\r\n`);
      }
      send(`${tag} OK FETCH completed\r\n`);
      break;
    }
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

async function startFakeSyncImap(): Promise<FakeSyncImap> {
  const fake: FakeSyncImap = {
    port: 0,
    messages: defaultMessages(),
    uidValidity: 1,
    failDownloadUids: new Set(),
    mailboxes: ["INBOX", "Sent", "Archive"],
    commands: [],
    reset() {
      this.messages = defaultMessages();
      this.uidValidity = 1;
      this.failDownloadUids = new Set();
      this.commands = [];
    },
    close: () => Promise.resolve(),
  };

  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-sync-imap ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl = buffer.indexOf("\r\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (line) handleLine(fake, socket, line);
        nl = buffer.indexOf("\r\n");
      }
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );
  const { port } = server.address() as AddressInfo;
  fake.port = port;
  fake.close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  return fake;
}

// ---------------------------------------------------------------------------
// Offline wire tests (no database — root-battery green)
// ---------------------------------------------------------------------------

const FAKE_USER = "s9-wire@fake.local";
const FAKE_PASS = "s9-wire-pass";

describe("sync wire layer against a fake server (offline)", () => {
  let fake: FakeSyncImap;

  const client = () =>
    new ImapFlow({
      host: "127.0.0.1",
      port: fake.port,
      auth: { user: FAKE_USER, pass: FAKE_PASS },
      secure: false,
      logger: false,
    });

  beforeAll(async () => {
    fake = await startFakeSyncImap();
  });

  afterAll(async () => {
    await fake.close();
  });

  it(
    "readMailboxStatus reads STATUS (exists/uidNext/uidValidity) without selecting",
    async () => {
      fake.reset();
      const c = client();
      await c.connect();
      try {
        const status = await readMailboxStatus(c, "INBOX");
        expect(status).toEqual({ exists: 3, uidNext: 4, uidValidity: 1 });
        // The exact wire (plan §6.1 step 2: STATUS read).
        expect(
          fake.commands.some(
            (command) =>
              /^STATUS INBOX \(/.test(command) &&
              command.includes("MESSAGES") &&
              command.includes("UIDNEXT") &&
              command.includes("UIDVALIDITY"),
          ),
        ).toBe(true);
        // STATUS needs no SELECT — the mailbox was never opened.
        expect(fake.commands.some((command) => command.startsWith("SELECT"))).toBe(false);
      } finally {
        await c.logout().catch(() => {});
      }
    },
    20000,
  );

  it(
    "readMailboxStatus fails for a mailbox that does not exist",
    async () => {
      fake.reset();
      const c = client();
      await c.connect();
      try {
        await expect(readMailboxStatus(c, "Ghost")).rejects.toThrow();
      } finally {
        await c.logout().catch(() => {});
      }
    },
    20000,
  );

  it(
    "searchUidRange issues SEARCH UID <from>:* and returns ascending uids",
    async () => {
      fake.reset();
      const c = client();
      await c.connect();
      try {
        expect(await searchUidRange(c, "INBOX", 2)).toEqual([2, 3]);
        expect(await searchUidRange(c, "INBOX", 99)).toEqual([]);
        expect(fake.commands).toContain("SEARCH UID 2:*");
        expect(fake.commands).toContain("SEARCH UID 99:*");
      } finally {
        await c.logout().catch(() => {});
      }
    },
    20000,
  );

  it(
    "fetchMessageSeenFlag reads \\Seen from a FLAGS-only FETCH",
    async () => {
      fake.reset();
      const c = client();
      await c.connect();
      try {
        await c.mailboxOpen("INBOX");
        expect(await fetchMessageSeenFlag(c, 3)).toBe(true);
        expect(await fetchMessageSeenFlag(c, 1)).toBe(false);
        // The exact wire (imapflow appends UID to the FETCH items).
        expect(
          fake.commands.some((command) =>
            /^UID FETCH 3 \(FLAGS UID\)/.test(command),
          ),
        ).toBe(true);
      } finally {
        await c.logout().catch(() => {});
      }
    },
    20000,
  );
});

// ---------------------------------------------------------------------------
// Gated engine tests (require a migrated DATABASE_URL)
// ---------------------------------------------------------------------------

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("syncMailbox engine (requires DATABASE_URL)", () => {
  let fake: FakeSyncImap;
  let credentialId = 0;
  const RUN = `${Date.now()}`;
  const CLIENT_USER = `s9-alice-imap-${RUN}@example.invalid`;
  const CREDENTIAL_PASSWORD = `s9-secret-${RUN}`;

  const client = () =>
    new ImapFlow({
      host: "127.0.0.1",
      port: fake.port,
      auth: { user: CLIENT_USER, pass: CREDENTIAL_PASSWORD },
      secure: false,
      logger: false,
    });

  async function db() {
    const { getDb } = await import("@bluevoid/db");
    return getDb();
  }

  /** Removes every row + file the suite created (FK order; disk too). */
  async function cleanup() {
    const {
      email_messages,
      email_messages_to_files,
    } = await import("@bluevoid/email-message/schema");
    const { files } = await import("@bluevoid/file/schema");
    const { email_credentials, email_credentials_to_users, emailSyncStates } =
      await import("../schema");
    const { and, eq, inArray } = await import("drizzle-orm");
    const database = await db();

    const messages = await database
      .select({ id: email_messages.id })
      .from(email_messages)
      .where(eq(email_messages.clientUser, CLIENT_USER));
    for (const row of messages) {
      const links = await database
        .select({
          fileId: email_messages_to_files.fileId,
          filepath: files.filepath,
        })
        .from(email_messages_to_files)
        .innerJoin(files, eq(files.id, email_messages_to_files.fileId))
        .where(eq(email_messages_to_files.emailMessageId, row.id));
      await database
        .delete(email_messages_to_files)
        .where(eq(email_messages_to_files.emailMessageId, row.id));
      for (const link of links) {
        await database.delete(files).where(eq(files.id, link.fileId));
        await rm(link.filepath, { force: true });
      }
    }
    await database
      .delete(email_messages)
      .where(eq(email_messages.clientUser, CLIENT_USER));

    const credentials = await database
      .select({ id: email_credentials.id })
      .from(email_credentials)
      .where(eq(email_credentials.user, CLIENT_USER));
    const credentialIds = credentials.map((row) => row.id);
    if (credentialIds.length > 0) {
      await database
        .delete(emailSyncStates)
        .where(inArray(emailSyncStates.emailCredentialsId, credentialIds));
      await database
        .delete(email_credentials_to_users)
        .where(inArray(email_credentials_to_users.emailCredentialsId, credentialIds));
      await database
        .delete(email_credentials)
        .where(inArray(email_credentials.id, credentialIds));
    }
    // The transfer's .eml cache (deterministic filenames).
    for (const uid of ["1", "2", "3", "4", "5"]) {
      const { outputFilePath } = resolveEmailCacheFileName(
        { user: CLIENT_USER, pass: CREDENTIAL_PASSWORD },
        uid,
      );
      await rm(outputFilePath, { force: true });
    }
  }

  async function seedCredential(options?: {
    lastUid?: number;
    uidValidity?: number | null;
    withStateRow?: boolean;
    lastSyncedAt?: Date;
  }) {
    const { email_credentials } = await import("../schema");
    const database = await db();
    const [credential] = await database
      .insert(email_credentials)
      .values({
        host: "127.0.0.1",
        port: fake.port,
        user: CLIENT_USER,
        protocol: "imap",
        password: CREDENTIAL_PASSWORD,
        secure: false,
      })
      .returning();
    if (!credential) throw new Error("S9 seed: credential insert failed");
    credentialId = credential.id;

    if (options?.withStateRow !== false) {
      const { emailSyncStates } = await import("../schema");
      await database.insert(emailSyncStates).values({
        emailCredentialsId: credential.id,
        mailbox: "INBOX",
        lastUid: options?.lastUid ?? 0,
        uidValidity: options?.uidValidity === undefined ? fake.uidValidity : options.uidValidity,
        status: "idle",
        lastSyncedAt: options?.lastSyncedAt,
      });
    }
    return credential.id;
  }

  async function syncStateRow(mailbox = "INBOX") {
    const { emailSyncStates } = await import("../schema");
    const { eq: eqOp, and: andOp } = await import("drizzle-orm");
    const database = await db();
    const [row] = await database
      .select()
      .from(emailSyncStates)
      .where(
        andOp(
          eqOp(emailSyncStates.emailCredentialsId, credentialId),
          eqOp(emailSyncStates.mailbox, mailbox),
        ),
      )
      .limit(1);
    return row;
  }

  async function messageRows(mailbox = "INBOX") {
    const { email_messages } = await import("@bluevoid/email-message/schema");
    const { and: andOp, eq: eqOp } = await import("drizzle-orm");
    const database = await db();
    return database
      .select()
      .from(email_messages)
      .where(
        andOp(
          eqOp(email_messages.clientUser, CLIENT_USER),
          eqOp(email_messages.mailbox, mailbox),
        ),
      );
  }

  beforeAll(async () => {
    fake = await startFakeSyncImap();
  });

  afterAll(async () => {
    await cleanup().catch(() => {});
    await fake.close();
  });

  it(
    "incremental sync: inserts only new uids with seen/thread/uid_validity capture + state transitions",
    async () => {
      await cleanup();
      fake.reset();
      const id = await seedCredential();

      const events: SyncEvent[] = [];
      const outcome = await syncMailbox(client(), id, "INBOX", {
        onEvent: (event) => events.push(event),
      });

      expect(outcome.ok).toBe(true);
      expect(outcome.status).toBe("idle");
      expect(outcome.candidates).toBe(3);
      expect(outcome.processed).toBe(3);
      expect(outcome.newMessages).toBe(3);
      expect(outcome.lastUid).toBe(3);
      expect(outcome.uidValidity).toBe(1);
      expect(outcome.error).toBeNull();

      // seen capture: uid 3 was \Seen on the server, uids 1/2 were not.
      const rows = await messageRows();
      expect(rows).toHaveLength(3);
      const byUid = new Map(rows.map((row) => [row.messageUid, row]));
      expect(byUid.get(1)?.seen).toBe(false);
      expect(byUid.get(2)?.seen).toBe(false);
      expect(byUid.get(3)?.seen).toBe(true);

      // uid_validity capture on every row (S3's guard needs it).
      for (const row of rows) {
        expect(row.uidValidity).toBe(1);
      }

      // thread capture: uid 2 is a reply to uid 1 — both share uid 1's
      // Message-ID as the thread key (the S2/S5 derivation).
      expect(byUid.get(1)?.threadKey).toBe(UID1_MESSAGE_ID);
      expect(byUid.get(1)?.inReplyTo).toBeNull();
      expect(byUid.get(2)?.inReplyTo).toBe(UID1_MESSAGE_ID);
      expect(byUid.get(2)?.messageReferences).toBe(UID1_MESSAGE_ID);
      expect(byUid.get(2)?.threadKey).toBe(UID1_MESSAGE_ID);

      // transfer reuse: uid 3's attachment landed as files rows + joins
      // (the S8 handoff rule — reuse, never rebuild).
      const { email_messages_to_files } = await import(
        "@bluevoid/email-message/schema"
      );
      const { eq: eqOp } = await import("drizzle-orm");
      const database = await db();
      const joins = await database
        .select()
        .from(email_messages_to_files)
        .where(eqOp(email_messages_to_files.emailMessageId, byUid.get(3)?.id ?? 0));
      expect(joins).toHaveLength(1);

      // state transitions: idle + the high-water mark + the generation +
      // the timestamp; no error.
      const state = await syncStateRow();
      expect(state?.status).toBe("idle");
      expect(state?.lastUid).toBe(3);
      expect(state?.uidValidity).toBe(1);
      expect(state?.lastError).toBeNull();
      expect(state?.lastSyncedAt).toBeInstanceOf(Date);

      // event sequence (plan §6.1 steps 1/3/4): start → one new-mail per
      // inserted message → progress per chunk → done.
      expect(events.map((event) => event.type)).toEqual([
        "sync-start",
        "new-mail",
        "new-mail",
        "new-mail",
        "progress",
        "sync-done",
      ]);
      const progress = events.find((event) => event.type === "progress");
      expect(progress?.type === "progress" && [progress.processed, progress.total]).toEqual([3, 3]);
    },
    60000,
  );

  it(
    "re-run idempotency: no duplicates, lastUid stable; then only the new uid transfers",
    async () => {
      await cleanup();
      fake.reset();
      const id = await seedCredential();

      const first = await syncMailbox(client(), id, "INBOX");
      expect(first.newMessages).toBe(3);

      // Second run with nothing new: the search comes back empty, no
      // row is touched, lastUid does not move, lastSyncedAt advances.
      const firstState = await syncStateRow();
      const second = await syncMailbox(client(), id, "INBOX");
      expect(second.ok).toBe(true);
      expect(second.candidates).toBe(0);
      expect(second.newMessages).toBe(0);
      expect(second.processed).toBe(0);
      expect(second.lastUid).toBe(3);
      expect(await messageRows()).toHaveLength(3);
      const secondState = await syncStateRow();
      expect(secondState?.lastUid).toBe(3);
      expect(secondState?.lastSyncedAt?.getTime()).toBeGreaterThanOrEqual(
        firstState?.lastSyncedAt?.getTime() ?? 0,
      );

      // One new message on the server → only it transfers.
      fake.messages.push({
        uid: 4,
        seen: false,
        raw: Buffer.from(
          [
            "From: Anna Nowak <anna@example.com>",
            "To: BlueVoid Admin <admin@bluevoid.local>",
            "Subject: Fourth message",
            "Date: Mon, 21 Dec 2026 10:00:00 +0000",
            "Message-ID: <fourth-message@fake.local>",
            "",
            "Nowa wiadomość.",
            "",
          ].join("\r\n"),
          "utf8",
        ),
      });
      fake.commands = [];
      const third = await syncMailbox(client(), id, "INBOX");
      expect(third.ok).toBe(true);
      expect(third.candidates).toBe(1);
      expect(third.newMessages).toBe(1);
      expect(third.lastUid).toBe(4);
      expect(await messageRows()).toHaveLength(4);
      // The incremental search only asks for uids AFTER the stored
      // high-water mark.
      expect(fake.commands).toContain("SEARCH UID 4:*");
    },
    60000,
  );

  it(
    "seeded coherence survives: an agreeing lastUid/uidValidity is not regressed",
    async () => {
      await cleanup();
      fake.reset();
      // The seed's shape (S1b): a resting row with lastUid at the
      // highest uid already in the store's space and the mailbox's
      // generation — a first sync must search only NEWER uids and leave
      // the row's identity intact.
      const id = await seedCredential({
        lastUid: 110,
        uidValidity: 1,
        lastSyncedAt: new Date(Date.now() - 3 * 3_600_000),
      });

      const before = await syncStateRow();
      const outcome = await syncMailbox(client(), id, "INBOX");
      expect(outcome.ok).toBe(true);
      expect(outcome.candidates).toBe(0); // SEARCH UID 111:* → nothing
      expect(outcome.newMessages).toBe(0);
      expect(outcome.lastUid).toBe(110); // NOT regressed to the fixture's uids

      const state = await syncStateRow();
      expect(state?.lastUid).toBe(110);
      expect(state?.uidValidity).toBe(1);
      expect(state?.status).toBe("idle");
      expect(state?.lastSyncedAt?.getTime()).toBeGreaterThan(
        before?.lastSyncedAt?.getTime() ?? 0,
      );
      expect(await messageRows()).toHaveLength(0);
    },
    60000,
  );

  it(
    "uid_validity change: cursor resets, everything resyncs idempotently (no duplicates)",
    async () => {
      await cleanup();
      fake.reset();
      fake.messages = fake.messages.slice(0, 2); // uids 1-2 only
      const id = await seedCredential();

      const first = await syncMailbox(client(), id, "INBOX");
      expect(first.newMessages).toBe(2);
      expect(first.lastUid).toBe(2);

      // The mailbox is "recreated": a new generation + new messages.
      fake.uidValidity = 2;
      fake.messages.push({
        uid: 3,
        seen: false,
        raw: Buffer.from(
          [
            "From: Jan Kowalski <jan@example.com>",
            "To: BlueVoid Admin <admin@bluevoid.local>",
            "Subject: After the reset",
            "Date: Tue, 22 Dec 2026 11:00:00 +0000",
            "Message-ID: <after-the-reset@fake.local>",
            "",
            "Po resecie.",
            "",
          ].join("\r\n"),
          "utf8",
        ),
      });
      fake.commands = [];

      const second = await syncMailbox(client(), id, "INBOX");
      expect(second.ok).toBe(true);
      // The reset searched from uid 1 — every uid came back, but the
      // already-transferred ones are no-ops (transfer's guard + the
      // unique index): only the genuinely new uid counts.
      expect(second.candidates).toBe(3);
      expect(second.newMessages).toBe(1);
      expect(second.lastUid).toBe(3);
      expect(fake.commands).toContain("SEARCH UID 1:*");
      expect(await messageRows()).toHaveLength(3);

      const state = await syncStateRow();
      expect(state?.uidValidity).toBe(2); // the new generation stamped
      expect(state?.lastUid).toBe(3);
      expect(state?.status).toBe("idle");

      // The OLD rows keep their old validity on purpose — S3+'s
      // server-op guard must keep refusing them (fail-safe).
      const rows = await messageRows();
      expect(rows.map((row) => row.uidValidity).sort()).toEqual([1, 1, 2]);
    },
    60000,
  );

  it(
    "mid-sync failure: coherent retryable state (error + cursor before the failed uid); recovery completes",
    async () => {
      await cleanup();
      fake.reset();
      const id = await seedCredential();

      // uid 2's download fails on the wire.
      fake.failDownloadUids.add(2);
      const events: SyncEvent[] = [];
      const failed = await syncMailbox(client(), id, "INBOX", {
        onEvent: (event) => events.push(event),
      });

      expect(failed.ok).toBe(false);
      expect(failed.status).toBe("error");
      expect(failed.error).toContain("uid 2");
      // Coherent state: uid 1 (transferred BEFORE the failure) is
      // stored; the cursor stopped at it — the next run resumes there.
      expect(failed.lastUid).toBe(1);
      const rows = await messageRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.messageUid).toBe(1);

      const state = await syncStateRow();
      expect(state?.status).toBe("error");
      expect(state?.lastUid).toBe(1);
      expect(state?.lastError).toContain("uid 2");
      expect(state?.lastSyncedAt).toBeNull(); // a failed run stamps none

      expect(events.map((event) => event.type)).toEqual([
        "sync-start",
        "new-mail", // uid 1 landed before the failure
        "sync-error",
      ]);

      // Recovery: the server heals; the retry transfers from the cursor.
      fake.failDownloadUids.clear();
      fake.commands = [];
      const recovered = await syncMailbox(client(), id, "INBOX");
      expect(recovered.ok).toBe(true);
      expect(recovered.candidates).toBe(2); // SEARCH UID 2:* — resumes
      expect(recovered.newMessages).toBe(2);
      expect(recovered.lastUid).toBe(3);
      expect(fake.commands).toContain("SEARCH UID 2:*");
      expect(await messageRows()).toHaveLength(3);

      const healed = await syncStateRow();
      expect(healed?.status).toBe("idle");
      expect(healed?.lastUid).toBe(3);
      expect(healed?.lastError).toBeNull(); // success erases the error
    },
    60000,
  );

  it(
    "concurrent callers join ONE run (per-(credential,mailbox) mutex)",
    async () => {
      await cleanup();
      fake.reset();
      const id = await seedCredential();

      // Two tabs / a double-click: the second caller joins the running
      // promise (plan §6.1) — its client is never connected.
      const [first, second] = await Promise.all([
        syncMailbox(client(), id, "INBOX"),
        syncMailbox(client(), id, "INBOX"),
      ]);

      expect(second).toBe(first); // the very same outcome object
      expect(first.ok).toBe(true);
      expect(first.newMessages).toBe(3);
      // One run = one connection = one STATUS read; no interleaving.
      expect(fake.commands.filter((command) => command.startsWith("STATUS"))).toHaveLength(1);
      expect(fake.commands.filter((command) => command.startsWith("LOGIN"))).toHaveLength(1);
      expect(await messageRows()).toHaveLength(3);

      const state = await syncStateRow();
      expect(state?.status).toBe("idle");
      expect(state?.lastUid).toBe(3);
    },
    60000,
  );
});
