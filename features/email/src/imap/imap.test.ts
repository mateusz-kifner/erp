// Offline integration tests for the ported IMAP pipeline (stage D).
//
// A minimal fake IMAP server (plain net socket, no TLS) stands in for a
// real mail server so fetchFolders/fetchFolderTree/fetchEmails/
// emailSearch/downloadEmailByUid/downloadEmailAttachment/
// transferEmailToDbByUId all run WITHOUT network credentials — the
// kickoff's "IMAP sync code paths exercised offline" bar. The transfer
// test needs a database and skips itself when DATABASE_URL is unset.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { ImapFlow } from "imapflow";

import {
  downloadEmailAttachment,
  downloadEmailByUid,
} from "./download";
import { fetchFolders, fetchFolderTree } from "./folders";
import { emailSearch, fetchEmailByUid, fetchEmails } from "./fetch";
import { transferEmailToDbByUId } from "./transfer";
import { resolveEmailCacheFileName } from "./utils";

// ---------------------------------------------------------------------------
// Fake IMAP server (test fixture)
// ---------------------------------------------------------------------------

interface FakeMessage {
  uid: number;
  subject: string;
  fromName: string;
  fromLocal: string;
  fromHost: string;
  toName: string;
  toLocal: string;
  toHost: string;
  date: string;
  messageId: string;
  raw: Buffer;
}

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function buildEml(
  subject: string,
  from: string,
  to: string,
  extraHeaders: string[] = [],
): Buffer {
  return Buffer.from(
    [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      "Date: Sun, 20 Dec 2026 09:00:00 +0000",
      `Message-ID: <${subject.replace(/\W+/g, "-").toLowerCase()}@fake.local>`,
      ...extraHeaders,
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

const MESSAGES: FakeMessage[] = [
  {
    uid: 1,
    subject: "Order confirmation",
    fromName: "Jan Kowalski",
    fromLocal: "jan",
    fromHost: "example.com",
    toName: "BlueVoid Admin",
    toLocal: "admin",
    toHost: "bluevoid.local",
    date: "Sun, 20 Dec 2026 09:00:00 +0000",
    messageId: "<order-confirmation@fake.local>",
    raw: buildEml(
      "Order confirmation",
      "Jan Kowalski <jan@example.com>",
      "BlueVoid Admin <admin@bluevoid.local>",
    ),
  },
  {
    uid: 2,
    subject: "Weekly report",
    fromName: "Anna Nowak",
    fromLocal: "anna",
    fromHost: "example.com",
    toName: "BlueVoid Admin",
    toLocal: "admin",
    toHost: "bluevoid.local",
    date: "Sat, 19 Dec 2026 14:30:00 +0000",
    messageId: "<weekly-report@fake.local>",
    // S2 fixture: a REPLY to uid 1 (real In-Reply-To/References chain),
    // so the gated transfer test can prove the thread columns and the
    // root/reply thread-key agreement. The subject intentionally stays
    // un-prefixed — the other (offline) tests assert these subjects.
    raw: buildEml(
      "Weekly report",
      "Anna Nowak <anna@example.com>",
      "BlueVoid Admin <admin@bluevoid.local>",
      [
        "In-Reply-To: <order-confirmation@fake.local>",
        "References: <order-confirmation@fake.local>",
      ],
    ),
  },
  {
    uid: 3,
    subject: "New design files",
    fromName: "Jan Kowalski",
    fromLocal: "jan",
    fromHost: "example.com",
    toName: "BlueVoid Admin",
    toLocal: "admin",
    toHost: "bluevoid.local",
    date: "Fri, 18 Dec 2026 08:15:00 +0000",
    messageId: "<new-design-files@fake.local>",
    raw: buildEml(
      "New design files",
      "Jan Kowalski <jan@example.com>",
      "BlueVoid Admin <admin@bluevoid.local>",
    ),
  },
];

function envelopeOf(m: FakeMessage) {
  // RFC 3501 envelope field order: date, subject, from, sender, to, cc,
  // bcc, in-reply-to, message-id. NO outer parens here — the FETCH
  // template supplies the single paren set around the envelope list
  // (`ENVELOPE (...)`); doubling them makes imapflow parse the value as
  // a list-of-list and yield an empty envelope.
  const addr = (name: string, local: string, host: string) =>
    `(("${name}" NIL "${local}" "${host}"))`;
  const from = addr(m.fromName, m.fromLocal, m.fromHost);
  return `"${m.date}" "${m.subject}" ${from} ${from} ${addr(m.toName, m.toLocal, m.toHost)} NIL NIL NIL "${m.messageId}"`;
}

function resolveTargets(
  spec: string,
  uidMode: boolean,
): FakeMessage[] {
  const all = MESSAGES;
  if (spec === "*") {
    const last = all[all.length - 1];
    return last ? [last] : [];
  }
  const out: FakeMessage[] = [];
  for (const part of spec.split(",")) {
    // `N` or `A:B` — seq numbers and uids coincide in this fixture.
    const nums = part
      .split(/[:,]/)
      .map((v) => Number.parseInt(v, 10))
      .filter((v) => Number.isFinite(v));
    const start = nums[0] ?? 0;
    const end = nums.length > 1 ? (nums[1] ?? start) : start;
    for (let i = start; i <= end; i++) {
      const msg = uidMode ? all.find((m) => m.uid === i) : all[i - 1];
      if (msg) out.push(msg);
    }
  }
  return out;
}

function handleLine(
  socket: net.Socket,
  line: string,
): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  let rest = space === -1 ? "" : line.slice(space + 1);
  let uidMode = false;
  if (rest.toUpperCase().startsWith("UID ")) {
    uidMode = true;
    rest = rest.slice(4);
  }
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);

  const send = (s: string) => socket.write(s);

  switch (cmd) {
    case "CAPABILITY":
      send("* CAPABILITY IMAP4rev1 NAMESPACE\r\n");
      send(`${tag} OK CAPABILITY completed\r\n`);
      break;
    case "NAMESPACE":
      // RFC 2342: personal namespace with empty prefix + "." delimiter.
      // Without this, imapflow falls back to a `LIST "" ""` probe and
      // derives a bogus namespace prefix from whatever the server answers
      // (which then garbles every folder path via normalizePath).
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
      send("* BYE fake-imap closing connection\r\n");
      send(`${tag} OK LOGOUT completed\r\n`);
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
      send("* OK [UIDVALIDITY 1] UIDs valid\r\n");
      send(`* OK [UIDNEXT ${MESSAGES.length + 1}] Next UID\r\n`);
      send(`${tag} OK [READ-WRITE] ${cmd} completed\r\n`);
      break;
    case "LIST": {
      // A real server matches nothing against an empty pattern — imapflow's
      // namespace fallback probe (LIST "" "") must come back empty, or it
      // derives a bogus namespace prefix from the answer.
      const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
        p.startsWith('"') ? p.slice(1, -1) : p,
      );
      if ((tokens[1] ?? "") === "") {
        send(`${tag} OK LIST completed\r\n`);
        break;
      }
      send('* LIST (\\HasNoChildren) "." INBOX\r\n');
      send('* LIST (\\HasNoChildren \\Sent) "." Sent\r\n');
      send('* LIST (\\HasChildren) "." Archive\r\n');
      send('* LIST (\\HasNoChildren) "." Archive.2024\r\n');
      send(`${tag} OK LIST completed\r\n`);
      break;
    }
    case "LSUB":
      send(`${tag} OK LSUB completed\r\n`);
      break;
    case "SEARCH":
      send(
        `* SEARCH ${MESSAGES.map((m) => m.uid).join(" ")}\r\n`,
      );
      send(`${tag} OK SEARCH completed\r\n`);
      break;
    case "FETCH": {
      // `<target> (<items>)` — target may be `*`, `N`, `A:B` or `A,B`.
      const match = args.match(/^(\S+)\s+\((.*)\)\s*$/);
      const target = match?.[1];
      const items = match?.[2];
      if (target === undefined || items === undefined) {
        send(`${tag} BAD invalid FETCH arguments\r\n`);
        break;
      }
      const targets = resolveTargets(target, uidMode);
      const wantsEnvelope = /envelope/i.test(items);
      const wantsBody = /body(\.peek)?\[\]/i.test(items);
      for (const m of targets) {
        if (wantsBody) {
          send(`* ${m.uid} FETCH (BODY[] {${m.raw.length}}\r\n`);
          socket.write(m.raw);
          send(")\r\n");
        } else if (wantsEnvelope) {
          send(
            `* ${m.uid} FETCH (ENVELOPE (${envelopeOf(m)}) UID ${m.uid})\r\n`,
          );
        }
      }
      send(`${tag} OK FETCH completed\r\n`);
      break;
    }
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

async function startFakeImap() {
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-imap ready\r\n");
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
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const FAKE_USER = "demo@bluevoid.local";
const FAKE_PASS = "demo-pass";

describe("IMAP pipeline against a fake server", () => {
  let fake: Awaited<ReturnType<typeof startFakeImap>>;

  const client = () =>
    new ImapFlow({
      host: "127.0.0.1",
      port: fake.port,
      auth: { user: FAKE_USER, pass: FAKE_PASS },
      secure: false,
      logger: false,
    });

  beforeAll(async () => {
    fake = await startFakeImap();
  });

  afterAll(async () => {
    await fake.close();
  });

  it(
    "fetchFolders lists the mailbox folders",
    async () => {
      const folders = await fetchFolders(client());
      const names = folders.map((f) => f.name ?? f.path);
      expect(names).toContain("INBOX");
      expect(names).toContain("Sent");
      expect(names.some((n) => n.startsWith("Archive"))).toBe(true);
    },
    20000,
  );

  it(
    "fetchFolderTree nests Archive.2024 under Archive",
    async () => {
      const tree = await fetchFolderTree(client());
      const archive = tree.folders.find((f) => f.name === "Archive");
      expect(archive).toBeDefined();
      expect(archive?.folders?.map((f) => f.name)).toContain("2024");
      const inbox = tree.folders.find((f) => f.name === "INBOX");
      expect(inbox?.specialUse).toBe("\\Inbox");
      // Paths must be unprefixed: a missing NAMESPACE response makes
      // imapflow derive a bogus namespace prefix and garble them.
      expect(archive?.path).toBe("Archive");
      expect(archive?.folders?.[0]?.path).toBe("Archive.2024");
      const sent = tree.folders.find((f) => f.name === "Sent");
      expect(sent?.path).toBe("Sent");
    },
    20000,
  );

  it(
    "fetchEmails returns envelopes newest-first window with uids",
    async () => {
      const { results, totalItems } = await fetchEmails(
        client(),
        "INBOX",
        10,
        0,
      );
      expect(totalItems).toBe(3);
      expect(results).toHaveLength(3);
      expect(results.map((m) => m.uid).sort()).toEqual([1, 2, 3]);
      expect(results.map((m) => m.envelope?.subject).sort()).toEqual([
        "New design files",
        "Order confirmation",
        "Weekly report",
      ]);
      expect(results[0]?.envelope?.from?.[0]?.name).toBe("Jan Kowalski");
    },
    20000,
  );

  it(
    "fetchEmailByUid fetches one message by UID",
    async () => {
      const message = await fetchEmailByUid(client(), "2", "INBOX");
      expect(message?.uid).toBe(2);
      expect(message?.envelope?.subject).toBe("Weekly report");
    },
    20000,
  );

  it(
    "emailSearch returns the matched envelopes and mailbox count",
    async () => {
      const { results, totalItems } = await emailSearch(
        client(),
        "INBOX",
        "Order",
        10,
      );
      expect(totalItems).toBe(3);
      expect(results).toHaveLength(3);
    },
    20000,
  );

  it(
    "downloadEmailByUid parses the message and previews the PNG attachment",
    async () => {
      // Deterministic cache state: drop any file a previous run cached.
      const { outputFilePath } = resolveEmailCacheFileName(
        { user: FAKE_USER, pass: FAKE_PASS },
        "1",
      );
      await rm(outputFilePath, { force: true });

      const mail = await downloadEmailByUid(client(), "1", "INBOX");
      // Narrow the infected/clean union (truthiness on the discriminant).
      if (mail.avIsInfected) {
        throw new Error(`fixture flagged infected: ${mail.viruses}`);
      }
      expect(mail.subject).toBe("Order confirmation");
      expect(mail.from?.text).toContain("jan@example.com");
      expect(mail.text).toContain("Treść wiadomości testowej.");
      expect(mail.attachments).toHaveLength(1);
      const [attachment] = mail.attachments;
      expect(attachment?.name).toBe("pixel.png");
      expect(attachment?.mimetype).toBe("image/png");
      // sharp generated a JPEG preview for the image attachment.
      expect(typeof attachment?.preview).toBe("string");
      expect((attachment?.preview ?? "").length).toBeGreaterThan(0);

      await rm(outputFilePath, { force: true });
    },
    30000,
  );

  it(
    "downloadEmailAttachment returns the attachment bytes by name",
    async () => {
      const file = await downloadEmailAttachment(
        client(),
        "1",
        "INBOX",
        "pixel.png",
      );
      expect(file.filename).toBe("pixel.png");
      expect(file.contentType).toBe("image/png");
      expect(file.content.length).toBeGreaterThan(0);
    },
    30000,
  );
});

// The transfer step writes to the database; it skips without DATABASE_URL
// (run it explicitly against the local erp-pg for verification evidence).
const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)(
  "transferEmailToDbByUId (requires DATABASE_URL)",
  () => {
    let fake: Awaited<ReturnType<typeof startFakeImap>>;

    const client = () =>
      new ImapFlow({
        host: "127.0.0.1",
        port: fake.port,
        auth: { user: FAKE_USER, pass: FAKE_PASS },
        secure: false,
        logger: false,
      });

    beforeAll(async () => {
      fake = await startFakeImap();
    });

    afterAll(async () => {
      await fake.close();
    });

    // Shared hygiene for BOTH gated tests: removes the fixture's
    // message rows (join rows first — the FKs are NO ACTION), their
    // files rows and the files from disk, plus the cached .eml files
    // (the fixture for uid 2 changed in S2, so stale caches would leak
    // between runs).
    async function cleanupFixture() {
      const { getDb } = await import("@bluevoid/db");
      const {
        email_messages,
        email_messages_to_files,
      } = await import("@bluevoid/email-message/schema");
      const { files } = await import("@bluevoid/file/schema");
      const { and, eq, inArray } = await import("drizzle-orm");
      const { resolveEmailCacheFileName } = await import("./utils");

      const db = getDb();
      const rows = await db
        .select({ id: email_messages.id })
        .from(email_messages)
        .where(
          and(
            eq(email_messages.clientUser, FAKE_USER),
            inArray(email_messages.messageUid, [1, 2]),
            eq(email_messages.mailbox, "INBOX"),
          ),
        );
      for (const row of rows) {
        const links = await db
          .select({
            fileId: email_messages_to_files.fileId,
            filepath: files.filepath,
          })
          .from(email_messages_to_files)
          .innerJoin(files, eq(files.id, email_messages_to_files.fileId))
          .where(eq(email_messages_to_files.emailMessageId, row.id));
        // Join rows first — files are FK-referenced by them.
        await db
          .delete(email_messages_to_files)
          .where(eq(email_messages_to_files.emailMessageId, row.id));
        for (const link of links) {
          await db.delete(files).where(eq(files.id, link.fileId));
          // Also remove the file from disk so repeated runs do not
          // accumulate orphans in ./uploads (the legacy transfer
          // never deletes; this is test-only hygiene).
          await rm(link.filepath, { force: true });
        }
      }
      await db
        .delete(email_messages)
        .where(
          and(
            eq(email_messages.clientUser, FAKE_USER),
            inArray(email_messages.messageUid, [1, 2]),
            eq(email_messages.mailbox, "INBOX"),
          ),
        );
      for (const uid of ["1", "2"]) {
        const { outputFilePath } = resolveEmailCacheFileName(
          { user: FAKE_USER, pass: FAKE_PASS },
          uid,
        );
        await rm(outputFilePath, { force: true });
      }
    }

    it(
      "transfers a message (and its attachment) into the database, idempotently",
      async () => {
        await cleanupFixture();

        const transferred = await transferEmailToDbByUId(
          client(),
          "1",
          "INBOX",
        );
        try {
          expect(transferred.id).toBeDefined();
          expect(transferred.subject).toBe("Order confirmation");
          expect(transferred.clientUser).toBe(FAKE_USER);
          expect(transferred.messageUid).toBe(1);
          expect(transferred.mailbox).toBe("INBOX");
          expect(transferred.attachments).toHaveLength(1);
          const [attachment] = transferred.attachments;
          expect(attachment?.originalFilename).toBe("pixel.png");
          expect(attachment?.filepath).toContain("uploads/");
          // S2: the thread columns are filled at transfer — uid 1 is a
          // root (no In-Reply-To/References), so its thread key is its
          // OWN Message-ID (the §3.1 literal rule would key it on the
          // subject and never group it with uid 2, its reply).
          expect(transferred.threadKey).toBe("<order-confirmation@fake.local>");
          expect(transferred.inReplyTo).toBeNull();
          expect(transferred.messageReferences).toBeNull();
          // S9 (plan §3.1/§6.1 step 3): seen + uid_validity are stamped
          // at transfer — the fixture's SELECT reports UIDVALIDITY 1 and
          // the message carries no \Seen (its FLAGS fetch comes back
          // empty), so seen=false.
          expect(transferred.seen).toBe(false);
          expect(transferred.uidValidity).toBe(1);

          // Second call: the legacy idempotency path returns the stored
          // row (attachments mapped back to file rows) instead of
          // re-inserting.
          const again = await transferEmailToDbByUId(
            client(),
            "1",
            "INBOX",
          );
          expect(again.id).toBe(transferred.id);
          expect(again.attachments).toHaveLength(1);
          const [againAttachment] = again.attachments;
          expect(againAttachment?.id).toBe(attachment?.id);
        } finally {
          await cleanupFixture();
        }
      },
      60000,
    );

    it(
      "transfers a reply with its thread columns agreeing with the root's thread key",
      async () => {
        await cleanupFixture();

        const reply = await transferEmailToDbByUId(client(), "2", "INBOX");
        try {
          expect(reply.subject).toBe("Weekly report");
          expect(reply.messageUid).toBe(2);
          expect(reply.inReplyTo).toBe("<order-confirmation@fake.local>");
          expect(reply.messageReferences).toBe(
            "<order-confirmation@fake.local>",
          );
          // The root/reply agreement the S2 read API groups on.
          expect(reply.threadKey).toBe("<order-confirmation@fake.local>");
          // S9: the same capture on the reply row.
          expect(reply.seen).toBe(false);
          expect(reply.uidValidity).toBe(1);
        } finally {
          await cleanupFixture();
        }
      },
      60000,
    );
  },
);