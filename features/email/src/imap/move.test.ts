// Offline wire tests for the step 6.4 S4 folder-lifecycle IMAP ops
// (docs/step6-email-modernization-plan.md §7 row S4 proof: "fake-IMAP
// wire tests").
//
// Same fixture pattern as flags.test.ts (a plain-socket fake IMAP
// server, no TLS, no network) but lifecycle-configurable:
// - the server-side mailbox set is an option, and LIST responses can
//   hide existing mailboxes (probe/CREATE race simulation),
// - the CREATE handler answers either OK (creating the folder) or
//   NO [ALREADYEXISTS],
// - UIDPLUS is advertised so messageDelete issues the `UID EXPUNGE`
//   wire (without it imapflow falls back to a plain EXPUNGE — recorded
//   in move.ts),
// - MOVE checks the destination against the server-side set (a move
//   into a missing folder is rejected like a real server would),
// - every command line the server receives is recorded, so the tests
//   assert the exact wire (RFC 6154 CREATE with the special-use
//   attribute, SUBSCRIBE, UID STORE +FLAGS (\Deleted), UID EXPUNGE,
//   UID MOVE) and the negative cases (no CREATE for arbitrary folders,
//   nothing recorded under a stale uid_validity).
//
// No database involved — these run in the offline battery.
import { afterAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { ImapFlow } from "imapflow";

import {
  deleteMessagesOnTargets,
  moveMessagesToFolder,
  SPECIAL_USE_FOLDERS,
} from "./move";
import type { EmailServerOpTarget } from "@bluevoid/email-message/serverOps";

// ---------------------------------------------------------------------------
// Fake IMAP server (test fixture — lifecycle-configurable, command-recording)
// ---------------------------------------------------------------------------

const DEFAULT_MAILBOXES = ["INBOX", "Trash", "Archive", "Projects"];

interface FakeLifecycleOptions {
  /** UIDVALIDITY the SELECT responses report; null = omit the code. */
  uidValidity?: number | null;
  /** Mailboxes that exist server-side (case-insensitive). */
  mailboxes?: string[];
  /** Existing mailboxes the LIST responses must NOT report (race simulation). */
  listHidden?: string[];
  /** CREATE handler behavior: "ok" (default — creates) | "already-exists". */
  createResponse?: "ok" | "already-exists";
}

interface FakeLifecycleServer {
  port: number;
  /** Every command line received (tag included, CRLF stripped). */
  commands: string[];
  close: () => Promise<void>;
}

function handleLine(
  socket: net.Socket,
  line: string,
  state: {
    commands: string[];
    uidValidity: number | null;
    /** Uppercased server-side mailbox set (SELECT/MOVE accept these). */
    mailboxes: Set<string>;
    /** Original-cased names LIST reports (minus the hidden ones). */
    listed: string[];
    createResponse: "ok" | "already-exists";
  },
): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  // Recorded without the volatile tag prefix, so assertions read like
  // the wire ("UID MOVE 1,2 Trash").
  let rest = space === -1 ? "" : line.slice(space + 1);
  state.commands.push(rest);
  if (rest.toUpperCase().startsWith("UID ")) {
    rest = rest.slice(4);
  }
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);
  const send = (s: string) => socket.write(s);
  const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
    p.startsWith('"') ? p.slice(1, -1) : p,
  );

  switch (cmd) {
    case "CAPABILITY":
      // MOVE for `UID MOVE`, UIDPLUS for the `UID EXPUNGE` wire
      // (move.ts docblock: without UIDPLUS messageDelete falls back
      // to a plain EXPUNGE).
      send("* CAPABILITY IMAP4rev1 MOVE NAMESPACE UIDPLUS\r\n");
      send(`${tag} OK CAPABILITY completed\r\n`);
      break;
    case "NAMESPACE":
      // Personal namespace with empty prefix + "." delimiter (the
      // imap.test.ts fixture comment: without it imapflow garbles
      // folder paths via normalizePath).
      send('* NAMESPACE (("" ".")) NIL NIL\r\n');
      send(`${tag} OK NAMESPACE completed\r\n`);
      break;
    case "LOGIN":
      send(`${tag} OK LOGIN completed\r\n`);
      break;
    case "LIST": {
      // imapflow probes LIST while resolving the namespace/folder set
      // (the flags.test.ts fixture comment: an empty-pattern probe
      // must come back empty). The real pattern (`LIST "" *` — what
      // client.list() sends for the existence probe) gets the
      // fixture's configured folder set, special-use flags included.
      if ((tokens[1] ?? "") === "") {
        send(`${tag} OK LIST completed\r\n`);
        break;
      }
      for (const name of state.listed) {
        const specialUse = SPECIAL_USE_FOLDERS[name];
        const flags = specialUse
          ? `\\HasNoChildren ${specialUse}`
          : "\\HasNoChildren";
        send(`* LIST (${flags}) "." ${name}\r\n`);
      }
      send(`${tag} OK LIST completed\r\n`);
      break;
    }
    case "CREATE": {
      // RFC 6154: `CREATE <path> (\HasNoChildren <special-use>)` —
      // the attributes are recorded with the command line above.
      const name = tokens[0] ?? "";
      if (state.createResponse === "already-exists") {
        send(`${tag} NO [ALREADYEXISTS] Mailbox already exists\r\n`);
        break;
      }
      state.mailboxes.add(name.toUpperCase());
      if (!state.listed.some((n) => n.toUpperCase() === name.toUpperCase())) {
        state.listed.push(name);
      }
      send(`${tag} OK CREATE completed\r\n`);
      break;
    }
    case "SUBSCRIBE":
      send(`${tag} OK SUBSCRIBE completed\r\n`);
      break;
    case "LOGOUT":
      send("* BYE fake-lifecycle-imap closing connection\r\n");
      send(`${tag} OK LOGOUT completed\r\n`);
      socket.end();
      break;
    case "SELECT": {
      const path = args.replace(/^"|"$/g, "");
      if (!state.mailboxes.has(path.toUpperCase())) {
        send(`${tag} NO [TRYCREATE] Mailbox does not exist\r\n`);
        break;
      }
      send("* 2 EXISTS\r\n");
      send("* 0 RECENT\r\n");
      send("* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n");
      send(
        "* OK [PERMANENTFLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)] Limited\r\n",
      );
      if (state.uidValidity !== null) {
        send(`* OK [UIDVALIDITY ${state.uidValidity}] UIDs valid\r\n`);
      }
      send("* OK [UIDNEXT 4] Next UID\r\n");
      send(`${tag} OK [READ-WRITE] SELECT completed\r\n`);
      break;
    }
    case "LSUB":
      // imapflow's subscription probe (the imap.test.ts fixture
      // answers it with a bare OK).
      send(`${tag} OK LSUB completed\r\n`);
      break;
    case "MOVE": {
      // `UID MOVE <range> <destination>` — a real server rejects a
      // move into a missing folder; arbitrary folders are never
      // auto-created (move.ts recorded decision), so the rejection is
      // part of what the tests prove.
      const destination = tokens[1] ?? "";
      if (!state.mailboxes.has(destination.toUpperCase())) {
        send(`${tag} NO Mailbox does not exist\r\n`);
        break;
      }
      send(`${tag} OK MOVE completed\r\n`);
      break;
    }
    case "STORE":
    case "COPY":
    case "EXPUNGE":
      // Recorded above; every op acknowledges.
      send(`${tag} OK ${cmd} completed\r\n`);
      break;
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

async function startFakeLifecycleServer(
  options: FakeLifecycleOptions = {},
): Promise<FakeLifecycleServer> {
  const mailboxes = options.mailboxes ?? DEFAULT_MAILBOXES;
  const hidden = (options.listHidden ?? []).map((m) => m.toUpperCase());
  const state = {
    commands: [] as string[],
    uidValidity:
      options.uidValidity === undefined ? 1 : options.uidValidity,
    mailboxes: new Set(mailboxes.map((m) => m.toUpperCase())),
    listed: mailboxes.filter((m) => !hidden.includes(m.toUpperCase())),
    createResponse: options.createResponse ?? ("ok" as const),
  };
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-lifecycle-imap ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl = buffer.indexOf("\r\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (line) handleLine(socket, line, state);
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
    commands: state.commands,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

function target(
  overrides: Partial<EmailServerOpTarget> = {},
): EmailServerOpTarget {
  return {
    clientUser: "demo@example.invalid",
    mailbox: "INBOX",
    uid: 1,
    uidValidity: 1,
    ...overrides,
  };
}

describe("S4 folder-lifecycle ops against a fake IMAP server", () => {
  /** Runs `work` against one fresh server instance (options per test). */
  async function withServer<T>(
    options: FakeLifecycleOptions,
    work: (
      client: ImapFlow,
      fake: FakeLifecycleServer,
    ) => Promise<T>,
  ): Promise<T> {
    const fake = await startFakeLifecycleServer(options);
    const client = new ImapFlow({
      host: "127.0.0.1",
      port: fake.port,
      auth: { user: "demo@example.invalid", pass: "demo-pass" },
      secure: false,
      logger: false,
    });
    await client.connect();
    try {
      return await work(client, fake);
    } finally {
      await client.logout().catch(() => {});
      await fake.close();
    }
  }

  const createCommands = (fake: FakeLifecycleServer) =>
    fake.commands.filter((c) => c.startsWith("CREATE "));
  const subscribeCommands = (fake: FakeLifecycleServer) =>
    fake.commands.filter((c) => c.startsWith("SUBSCRIBE "));
  const moveCommands = (fake: FakeLifecycleServer) =>
    fake.commands.filter((c) => c.includes("MOVE"));
  const deleteWireCommands = (fake: FakeLifecycleServer) =>
    fake.commands.filter((c) => c.includes(" STORE ") || c.includes("EXPUNGE"));

  it("provisions a missing Trash (special-use CREATE), then moves", async () => {
    await withServer({ mailboxes: ["INBOX", "Archive", "Projects"] }, async (client, fake) => {
      const outcome = await moveMessagesToFolder(
        client,
        [target({ uid: 1 }), target({ uid: 2 })],
        "Trash",
      );
      expect(outcome).toEqual({
        applied: 2,
        skippedStaleValidity: 0,
        skippedError: 0,
      });
      // The RFC 6154 wire: CREATE with the \Trash attribute, then the
      // best-effort SUBSCRIBE (imapflow's mailboxCreate parity), then
      // the guarded UID MOVE.
      expect(createCommands(fake)).toEqual([
        "CREATE Trash (\\HasNoChildren \\Trash)",
      ]);
      expect(subscribeCommands(fake)).toEqual(["SUBSCRIBE Trash"]);
      expect(moveCommands(fake)).toEqual(["UID MOVE 1,2 Trash"]);
      // The existence probe ran before the CREATE — the exact LIST
      // command client.list() sends (the pattern is quoted on the wire).
      expect(fake.commands).toContain('LIST "" "*"');
    });
  }, 20000);

  it("skips CREATE when the special-use folder already exists", async () => {
    // Default fixture set — Trash exists and LIST reports it.
    await withServer({}, async (client, fake) => {
      const outcome = await moveMessagesToFolder(
        client,
        [target({ uid: 1 })],
        "Trash",
      );
      expect(outcome.applied).toBe(1);
      expect(createCommands(fake)).toEqual([]);
      expect(subscribeCommands(fake)).toEqual([]);
      expect(moveCommands(fake)).toEqual(["UID MOVE 1 Trash"]);
    });
  }, 20000);

  it("maps every system folder to its RFC 6154 attribute (Archive wire)", async () => {
    await withServer(
      { mailboxes: ["INBOX", "Trash", "Projects"] },
      async (client, fake) => {
        const outcome = await moveMessagesToFolder(
          client,
          [target({ uid: 1 })],
          "Archive",
        );
        expect(outcome.applied).toBe(1);
        expect(createCommands(fake)).toEqual([
          "CREATE Archive (\\HasNoChildren \\Archive)",
        ]);
        expect(moveCommands(fake)).toEqual(["UID MOVE 1 Archive"]);
      },
    );
  }, 20000);

  it("treats ALREADYEXISTS as provisioned (probe/CREATE race)", async () => {
    // Trash exists server-side but LIST hides it (another client's
    // folder set raced ours); CREATE answers NO [ALREADYEXISTS] — the
    // MOVE must still go through, no throw.
    await withServer(
      { listHidden: ["Trash"], createResponse: "already-exists" },
      async (client, fake) => {
        const outcome = await moveMessagesToFolder(
          client,
          [target({ uid: 1 })],
          "Trash",
        );
        expect(outcome).toEqual({
          applied: 1,
          skippedStaleValidity: 0,
          skippedError: 0,
        });
        expect(createCommands(fake)).toHaveLength(1);
        // No subscribe — the CREATE was rejected, nothing new to follow.
        expect(subscribeCommands(fake)).toEqual([]);
        expect(moveCommands(fake)).toEqual(["UID MOVE 1 Trash"]);
      },
    );
  }, 20000);

  it("never auto-creates arbitrary IMAP folders", async () => {
    // "Ghost" is not a system folder and does not exist: no CREATE is
    // ever attempted (the plan scopes folder creation to missing
    // SPECIAL-USE folders); the MOVE is issued and rejected by the
    // server like a real one would. S3 semantics: `applied` counts
    // issued ops (the rejection is logged by imapflow, not thrown —
    // applyPerMailboxGroup never throws).
    await withServer({}, async (client, fake) => {
      const outcome = await moveMessagesToFolder(
        client,
        [target({ uid: 1 })],
        "Ghost",
      );
      expect(outcome.applied).toBe(1);
      expect(createCommands(fake)).toEqual([]);
      expect(subscribeCommands(fake)).toEqual([]);
      expect(moveCommands(fake)).toEqual(["UID MOVE 1 Ghost"]);
    });
  }, 20000);

  it("moves into an existing arbitrary folder without CREATE", async () => {
    // Default fixture set — Projects exists.
    await withServer({}, async (client, fake) => {
      const outcome = await moveMessagesToFolder(
        client,
        [target({ uid: 1 })],
        "Projects",
      );
      expect(outcome).toEqual({
        applied: 1,
        skippedStaleValidity: 0,
        skippedError: 0,
      });
      expect(createCommands(fake)).toEqual([]);
      expect(moveCommands(fake)).toEqual(["UID MOVE 1 Projects"]);
    });
  }, 20000);

  it("purges with the DELETE+EXPUNGE wire (UID STORE +FLAGS + UID EXPUNGE)", async () => {
    await withServer({}, async (client, fake) => {
      const outcome = await deleteMessagesOnTargets(client, [
        target({ uid: 1 }),
        target({ uid: 2 }),
      ]);
      expect(outcome).toEqual({
        applied: 2,
        skippedStaleValidity: 0,
        skippedError: 0,
      });
      // UIDPLUS is advertised → imapflow expunges by UID (move.ts
      // docblock; without it the wire falls back to a plain EXPUNGE).
      expect(deleteWireCommands(fake)).toEqual([
        "UID STORE 1,2 +FLAGS (\\Deleted)",
        "UID EXPUNGE 1,2",
      ]);
    });
  }, 20000);

  it("refuses to purge under a stale uid_validity", async () => {
    await withServer({}, async (client, fake) => {
      // The fixture reports UIDVALIDITY 1; the target claims 999
      // (mailbox recreated — its uids mean something else now).
      const outcome = await deleteMessagesOnTargets(client, [
        target({ uid: 1, uidValidity: 999 }),
      ]);
      expect(outcome).toEqual({
        applied: 0,
        skippedStaleValidity: 1,
        skippedError: 0,
      });
      // The mailbox was opened (the guard needs the current validity)
      // but NOTHING was stored or expunged.
      expect(deleteWireCommands(fake)).toEqual([]);
      expect(fake.commands.some((c) => c.startsWith("SELECT INBOX"))).toBe(
        true,
      );
    });
  }, 20000);

  it("isolates a missing mailbox on purge: the rest still applies", async () => {
    await withServer({}, async (client, fake) => {
      const outcome = await deleteMessagesOnTargets(client, [
        target({ uid: 1 }),
        target({ mailbox: "Ghost", uid: 2 }),
      ]);
      expect(outcome).toEqual({
        applied: 1,
        skippedStaleValidity: 0,
        skippedError: 1,
      });
      expect(deleteWireCommands(fake)).toEqual([
        "UID STORE 1 +FLAGS (\\Deleted)",
        "UID EXPUNGE 1",
      ]);
    });
  }, 20000);

  it("provisions the special-use folder ONCE per batch (cross-mailbox groups)", async () => {
    await withServer({ mailboxes: ["INBOX", "Archive"] }, async (client, fake) => {
      const outcome = await moveMessagesToFolder(
        client,
        [target({ mailbox: "INBOX", uid: 1 }), target({ mailbox: "Archive", uid: 2 })],
        "Trash",
      );
      expect(outcome.applied).toBe(2);
      // One CREATE + one SUBSCRIBE for the whole batch (provisioning
      // happens before the per-group MOVE loop), one MOVE per group.
      expect(createCommands(fake)).toHaveLength(1);
      expect(subscribeCommands(fake)).toHaveLength(1);
      expect(moveCommands(fake)).toEqual([
        "UID MOVE 1 Trash",
        "UID MOVE 2 Trash",
      ]);
    });
  }, 20000);

  it("provisions nothing and moves nothing for an empty target list", async () => {
    await withServer({ mailboxes: ["INBOX"] }, async (client, fake) => {
      const outcome = await moveMessagesToFolder(client, [], "Trash");
      expect(outcome).toEqual({
        applied: 0,
        skippedStaleValidity: 0,
        skippedError: 0,
      });
      expect(createCommands(fake)).toEqual([]);
      expect(subscribeCommands(fake)).toEqual([]);
      expect(moveCommands(fake)).toEqual([]);
      // Not even the existence probe ran.
      expect(fake.commands).not.toContain('LIST "" "*"');
    });
  }, 20000);
});
