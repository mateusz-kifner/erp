// Integration tests for the step 6.4 S9 sync surface against a REAL
// Postgres + the configurable fake IMAP server: `email.sync` (the
// mutation the sidebar button and the S10+ client-driven interval fire)
// and `email.syncStatus` (the state-row read they poll). Proves the
// router layer end-to-end: credential scoping through getImapAuth
// (NOT_FOUND for foreign/unknown ids — the S2 existence-hiding rule),
// the employee role gate, the zod boundary (mailbox defaults to INBOX),
// the engine's graceful error state for a missing mailbox (the demo
// shape — plan §6.2: "sync against the seeded demo credential fails
// into the error state gracefully"), and the state row the UI reads
// back.
//
// GATED (plan §7 DB-skip convention): skips without DATABASE_URL pointing
// at a MIGRATED throwaway database. Driver used for the stage proof
// (recorded in the S9 commit + stage report):
//
//   docker run -d --name email-s9-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55449:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s9-proof psql -U postgres -c 'CREATE DATABASE email_s9_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55449/email_s9_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55449/email_s9_test \
//     pnpm --filter @bluevoid/email test
//
// NEVER a real mail server: the credential points at the in-test fake
// IMAP fixture (the sync.test.ts pattern — a compact copy here keeps
// the two gated files independent, the S3/S4/S6 fixture precedent).
// Fixtures are RUN-namespaced; afterAll removes every row the file
// created (plus the cached .eml files and attachment bytes on disk).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  users,
} from "@bluevoid/db";
import { resolveEmailCacheFileName } from "./imap/utils";
import { emailRouter } from "./router";
import { emailSyncStates } from "./schema";

const hasDatabase = Boolean(process.env.DATABASE_URL);

const RUN = `${Date.now()}`;
const alice = `s9r-alice-${RUN}`; // employee WITH an IMAP credential
const bob = `s9r-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s9r-carol-${RUN}`; // normal role — role-gate denial
const ALICE_IMAP_USER = `s9r-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP_USER = `s9r-bob-imap-${RUN}@example.invalid`;
const CREDENTIAL_PASSWORD = `s9r-secret-${RUN}`;

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function buildEml(subject: string, extraHeaders: string[] = []): Buffer {
  const lines = [
    "From: Jan Kowalski <jan@example.com>",
    "To: BlueVoid Admin <admin@bluevoid.local>",
    `Subject: ${subject}`,
    "Date: Sun, 20 Dec 2026 09:00:00 +0000",
    `Message-ID: <${subject.replace(/\W+/g, "-").toLowerCase()}@fake.local>`,
    ...extraHeaders,
  ];
  return Buffer.from(
    [
      ...lines,
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="fakebound"',
      "",
      "--fakebound",
      'Content-Type: text/plain; charset="utf-8"',
      "",
      "Treść wiadomości testowej.",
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

/** The three fixture messages (uid 2 replies to uid 1; uid 3 is \Seen). */
const MESSAGES = [
  { uid: 1, seen: false, raw: buildEml("Order confirmation") },
  {
    uid: 2,
    seen: false,
    raw: buildEml("Weekly report", [
      "In-Reply-To: <order-confirmation@fake.local>",
      "References: <order-confirmation@fake.local>",
    ]),
  },
  { uid: 3, seen: true, raw: buildEml("New design files") },
];

const MAILBOXES = ["INBOX", "Sent", "Archive"];
const UID_VALIDITY = 1;

async function startFakeImap() {
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-sync-imap ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl = buffer.indexOf("\r\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (line) handleLine(socket, line);
        nl = buffer.indexOf("\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function handleLine(socket: net.Socket, line: string): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  let rest = space === -1 ? "" : line.slice(space + 1);
  if (rest.toUpperCase().startsWith("UID ")) rest = rest.slice(4);
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);
  const send = (s: string) => socket.write(s);

  switch (cmd) {
    case "CAPABILITY":
      send("* CAPABILITY IMAP4rev1\r\n");
      send(`${tag} OK done\r\n`);
      break;
    case "NAMESPACE":
      send('* NAMESPACE (("" ".")) NIL NIL\r\n');
      send(`${tag} OK done\r\n`);
      break;
    case "LOGIN":
      send(`${tag} OK done\r\n`);
      break;
    case "LOGOUT":
      send("* BYE closing\r\n");
      send(`${tag} OK done\r\n`);
      socket.end();
      break;
    case "SELECT":
    case "EXAMINE":
      send(`* ${MESSAGES.length} EXISTS\r\n`);
      send("* 0 RECENT\r\n");
      send("* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n");
      send(
        "* OK [PERMANENTFLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)] Limited\r\n",
      );
      send(`* OK [UIDVALIDITY ${UID_VALIDITY}] UIDs valid\r\n`);
      send(`* OK [UIDNEXT ${MESSAGES.length + 1}] Next UID\r\n`);
      send(`${tag} OK [READ-WRITE] done\r\n`);
      break;
    case "LIST": {
      const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
        p.startsWith('"') ? p.slice(1, -1) : p,
      );
      const pattern = tokens[1] ?? "";
      const matched =
        pattern === "*" ? MAILBOXES : MAILBOXES.includes(pattern) ? [pattern] : [];
      for (const name of matched) {
        send(`* LIST (\\HasNoChildren) "." ${name}\r\n`);
      }
      send(`${tag} OK done\r\n`);
      break;
    }
    case "LSUB":
      send(`${tag} OK done\r\n`);
      break;
    case "STATUS": {
      const match = args.match(/^"?([^"\s]+)"?\s+\((.*)\)\s*$/);
      const path = match?.[1];
      if (!path || !MAILBOXES.includes(path)) {
        send(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        break;
      }
      send(
        `* STATUS ${path} (MESSAGES ${MESSAGES.length} UIDNEXT ${MESSAGES.length + 1} UIDVALIDITY ${UID_VALIDITY})\r\n`,
      );
      send(`${tag} OK done\r\n`);
      break;
    }
    case "SEARCH": {
      // The engine only ever sends `SEARCH UID N:*`.
      let from = 1;
      if (args.toUpperCase().startsWith("UID ")) {
        const spec = args.slice(4).trim();
        const nums = spec.split(":")[0] ?? "";
        const parsed = Number.parseInt(nums, 10);
        from = Number.isFinite(parsed) ? parsed : 1;
      }
      const uids = MESSAGES.map((m) => m.uid).filter((uid) => uid >= from);
      send(uids.length ? `* SEARCH ${uids.join(" ")}\r\n` : "* SEARCH\r\n");
      send(`${tag} OK done\r\n`);
      break;
    }
    case "FETCH": {
      const match = args.match(/^(\d+)\s+\((.*)\)\s*$/);
      const message = MESSAGES.find(
        (m) => m.uid === Number.parseInt(match?.[1] ?? "", 10),
      );
      if (!match || !message) {
        send(`${tag} NO [UNAVAILABLE] not found\r\n`);
        break;
      }
      const items = match[2] ?? "";
      if (/body(\.peek)?\[\]/i.test(items)) {
        send(`* ${message.uid} FETCH (BODY[] {${message.raw.length}}\r\n`);
        socket.write(message.raw);
        send(")\r\n");
      } else {
        send(
          `* ${message.uid} FETCH (FLAGS (${message.seen ? "\\Seen" : ""}) UID ${message.uid})\r\n`,
        );
      }
      send(`${tag} OK done\r\n`);
      break;
    }
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

type Caller = ReturnType<typeof emailRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller({ session: { user: { id: userId, role } } });

let fakePort = 0;
let aliceCredentialId = 0;
let bobCredentialId = 0;

async function cleanup() {
  const db = getDb();
  const {
    email_messages,
    email_messages_to_files,
  } = await import("@bluevoid/email-message/schema");
  const { files } = await import("@bluevoid/file/schema");
  const { eq, inArray } = await import("drizzle-orm");

  // Every fixture message (both IMAP users' transfers).
  const fixtureUsers = [ALICE_IMAP_USER, BOB_IMAP_USER];
  const messages = await db
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(inArray(email_messages.clientUser, fixtureUsers));
  for (const row of messages) {
    const links = await db
      .select({
        fileId: email_messages_to_files.fileId,
        filepath: files.filepath,
      })
      .from(email_messages_to_files)
      .innerJoin(files, eq(files.id, email_messages_to_files.fileId))
      .where(eq(email_messages_to_files.emailMessageId, row.id));
    await db
      .delete(email_messages_to_files)
      .where(eq(email_messages_to_files.emailMessageId, row.id));
    for (const link of links) {
      await db.delete(files).where(eq(files.id, link.fileId));
      await rm(link.filepath, { force: true });
    }
  }
  await db
    .delete(email_messages)
    .where(inArray(email_messages.clientUser, fixtureUsers));

  // Sync states + credentials + joins + users.
  const credentials = await db
    .select({ id: email_credentials.id })
    .from(email_credentials)
    .where(inArray(email_credentials.user, fixtureUsers));
  const credentialIds = credentials.map((row) => row.id);
  if (credentialIds.length > 0) {
    await db
      .delete(emailSyncStates)
      .where(inArray(emailSyncStates.emailCredentialsId, credentialIds));
    await db
      .delete(email_credentials_to_users)
      .where(inArray(email_credentials_to_users.emailCredentialsId, credentialIds));
    await db
      .delete(email_credentials)
      .where(inArray(email_credentials.id, credentialIds));
  }
  await db.delete(users).where(inArray(users.id, [alice, bob, carol]));

  // The transfer's .eml cache for both fixture accounts.
  for (const user of fixtureUsers) {
    for (const uid of ["1", "2", "3"]) {
      const { outputFilePath } = resolveEmailCacheFileName(
        { user, pass: CREDENTIAL_PASSWORD },
        uid,
      );
      await rm(outputFilePath, { force: true });
    }
  }
}

describe.skipIf(!hasDatabase)("email.sync / email.syncStatus (requires DATABASE_URL)", () => {
  let fake: Awaited<ReturnType<typeof startFakeImap>>;

  beforeAll(async () => {
    fake = await startFakeImap();
    fakePort = fake.port;
    const db = getDb();
    await db.insert(users).values([
      { id: alice, name: "S9R Alice", email: `${alice}@example.com`, role: "employee" },
      { id: bob, name: "S9R Bob", email: `${bob}@example.com`, role: "employee" },
      { id: carol, name: "S9R Carol", email: `${carol}@example.com`, role: "normal" },
    ]);
    const [aCred] = await db
      .insert(email_credentials)
      .values({
        host: "127.0.0.1",
        port: fakePort,
        user: ALICE_IMAP_USER,
        protocol: "imap",
        password: CREDENTIAL_PASSWORD,
        secure: false,
      })
      .returning();
    const [bCred] = await db
      .insert(email_credentials)
      .values({
        host: "127.0.0.1",
        port: fakePort,
        user: BOB_IMAP_USER,
        protocol: "imap",
        password: CREDENTIAL_PASSWORD,
        secure: false,
      })
      .returning();
    if (!aCred || !bCred) throw new Error("S9R seed: credentials insert failed");
    aliceCredentialId = aCred.id;
    bobCredentialId = bCred.id;
    await db.insert(email_credentials_to_users).values([
      { emailCredentialsId: aliceCredentialId, userId: alice },
      { emailCredentialsId: bobCredentialId, userId: bob },
      // carol is assigned too — the denial must come from the ROLE gate.
      { emailCredentialsId: aliceCredentialId, userId: carol },
    ]);
  });

  afterAll(async () => {
    await cleanup().catch(() => {});
    await fake.close();
  });

  it(
    "sync pulls the mailbox into the store end-to-end; syncStatus reads the state back",
    async () => {
      const outcome = await caller(alice).sync({ credentialId: aliceCredentialId });
      expect(outcome.ok).toBe(true);
      expect(outcome.status).toBe("idle");
      expect(outcome.newMessages).toBe(3);
      expect(outcome.lastUid).toBe(3);
      expect(outcome.uidValidity).toBe(UID_VALIDITY);

      const { email_messages } = await import("@bluevoid/email-message/schema");
      const { eq } = await import("drizzle-orm");
      const rows = await getDb()
        .select()
        .from(email_messages)
        .where(eq(email_messages.clientUser, ALICE_IMAP_USER));
      expect(rows).toHaveLength(3);
      // The reply's thread key agrees with the root's (the S2/S5 rule).
      const byUid = new Map(rows.map((row) => [row.messageUid, row]));
      expect(byUid.get(2)?.threadKey).toBe("<order-confirmation@fake.local>");
      expect(byUid.get(3)?.seen).toBe(true);

      const status = await caller(alice).syncStatus({ credentialId: aliceCredentialId });
      expect(status?.status).toBe("idle");
      expect(status?.lastUid).toBe(3);
      expect(status?.uidValidity).toBe(UID_VALIDITY);
      expect(status?.lastError).toBeNull();
      expect(status?.lastSyncedAt).toBeInstanceOf(Date);
    },
    60000,
  );

  it(
    "syncStatus is null for a mailbox never synced (declared BEFORE the Ghost-error test)",
    async () => {
      const status = await caller(alice).syncStatus({
        credentialId: aliceCredentialId,
        mailbox: "NeverSynced",
      });
      expect(status).toBeNull();
    },
    20000,
  );

  it(
    "sync + syncStatus are scoped to the caller's credentials (NOT_FOUND, existence hiding)",
    async () => {
      await expect(
        caller(bob).sync({ credentialId: aliceCredentialId }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(bob).syncStatus({ credentialId: aliceCredentialId }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      // bob's own credential works (and syncs his own account).
      const outcome = await caller(bob).sync({ credentialId: bobCredentialId });
      expect(outcome.ok).toBe(true);
      expect(outcome.newMessages).toBe(3);
    },
    60000,
  );

  it(
    "the employee role gate denies a normal user (FORBIDDEN)",
    async () => {
      await expect(
        caller(carol, "normal").sync({ credentialId: aliceCredentialId }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(carol, "normal").syncStatus({ credentialId: aliceCredentialId }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    },
    20000,
  );

  it(
    "a missing mailbox fails into the error state gracefully (no throw — the demo shape)",
    async () => {
      const outcome = await caller(alice).sync({
        credentialId: aliceCredentialId,
        mailbox: "Ghost",
      });
      expect(outcome.ok).toBe(false);
      expect(outcome.status).toBe("error");
      expect(outcome.error).toBeTruthy();

      const status = await caller(alice).syncStatus({
        credentialId: aliceCredentialId,
        mailbox: "Ghost",
      });
      expect(status?.status).toBe("error");
      expect(status?.lastError).toBeTruthy();
      expect(status?.lastSyncedAt).toBeNull(); // a failed run stamps none
    },
    60000,
  );
});
