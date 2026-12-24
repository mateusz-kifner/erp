// Offline wire tests for the step 6.4 S3 best-effort IMAP flag ops
// (docs/step6-email-modernization-plan.md §9 row S3 proof: "fake-IMAP
// test asserting STORE/MOVE wire + uid_validity guard").
//
// Same fixture pattern as imap.test.ts (a plain-socket fake IMAP
// server, no TLS, no network) but purpose-built and configurable:
// - the reported UIDVALIDITY is an option (and can be OMITTED, to
//   prove the guard fails safe when the server reports nothing),
// - the existing mailbox set is an option (an unknown mailbox proves
//   the per-group error isolation: one bad folder never blocks the
//   rest of the batch),
// - every command line the server receives is recorded, so the tests
//   assert the exact wire (UID STORE +FLAGS/-FLAGS, UID MOVE) and the
//   guard's negative case (no STORE/MOVE recorded at all).
//
// No database involved — these run in the offline battery.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { ImapFlow } from "imapflow";

import {
  moveMessagesOnTargets,
  storeFlagsOnTargets,
  type ServerOpOutcome,
} from "./flags";
import type { EmailServerOpTarget } from "@bluevoid/email-message/serverOps";

// ---------------------------------------------------------------------------
// Fake IMAP server (test fixture — configurable, command-recording)
// ---------------------------------------------------------------------------

interface FakeFlagsOptions {
  /** UIDVALIDITY the SELECT responses report; null = omit the code. */
  uidValidity?: number | null;
  /** Mailboxes that exist (case-insensitive; default INBOX/Archive/Trash). */
  mailboxes?: string[];
}

interface FakeFlagsServer {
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
    mailboxes: Set<string>;
  },
): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  // Recorded without the volatile tag prefix, so assertions read like
  // the wire ("UID STORE 1,2 +FLAGS (\Seen)").
  let rest = space === -1 ? "" : line.slice(space + 1);
  state.commands.push(rest);
  if (rest.toUpperCase().startsWith("UID ")) {
    rest = rest.slice(4);
  }
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);
  const send = (s: string) => socket.write(s);

  switch (cmd) {
    case "CAPABILITY":
      // MOVE advertised so messageMove issues `UID MOVE` (without it
      // imapflow silently falls back to COPY + \Deleted).
      send("* CAPABILITY IMAP4rev1 MOVE NAMESPACE\r\n");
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
      // (the imap.test.ts fixture comment: an empty-pattern probe must
      // come back empty, or imapflow derives a bogus prefix; any real
      // pattern gets the fixture's fixed folder set).
      const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
        p.startsWith('"') ? p.slice(1, -1) : p,
      );
      if ((tokens[1] ?? "") === "") {
        send(`${tag} OK LIST completed\r\n`);
        break;
      }
      send('* LIST (\\HasNoChildren) "." INBOX\r\n');
      send('* LIST (\\HasNoChildren \\Trash) "." Trash\r\n');
      send('* LIST (\\HasNoChildren) "." Archive\r\n');
      send(`${tag} OK LIST completed\r\n`);
      break;
    }
    case "LOGOUT":
      send("* BYE fake-flags-imap closing connection\r\n");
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
        send(
          `* OK [UIDVALIDITY ${state.uidValidity}] UIDs valid\r\n`,
        );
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
    case "STORE":
    case "MOVE":
    case "COPY":
      // Recorded above; every op acknowledges.
      send(`${tag} OK ${cmd} completed\r\n`);
      break;
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

async function startFakeFlagsServer(
  options: FakeFlagsOptions = {},
): Promise<FakeFlagsServer> {
  const state = {
    commands: [] as string[],
    uidValidity: options.uidValidity === undefined ? 1 : options.uidValidity,
    mailboxes: new Set(
      (options.mailboxes ?? ["INBOX", "Archive", "Trash"]).map((m) =>
        m.toUpperCase(),
      ),
    ),
  };
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-flags-imap ready\r\n");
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

describe("S3 flag ops against a fake IMAP server", () => {
  let fake: FakeFlagsServer;

  beforeAll(async () => {
    fake = await startFakeFlagsServer();
  });
  afterAll(async () => {
    await fake.close();
  });

  /** Connects one client, runs `work`, logs out. */
  async function withClient<T>(
    work: (client: ImapFlow) => Promise<T>,
  ): Promise<T> {
    const client = new ImapFlow({
      host: "127.0.0.1",
      port: fake.port,
      auth: { user: "demo@example.invalid", pass: "demo-pass" },
      secure: false,
      logger: false,
    });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.logout().catch(() => {});
    }
  }

  const storeCommands = () =>
    fake.commands.filter((c) => c.includes(" STORE "));
  const moveCommands = () => fake.commands.filter((c) => c.includes("MOVE"));

  it("stores \\Seen over the target uids (UID STORE +FLAGS wire)", async () => {
    fake.commands.length = 0;
    const outcome = await withClient((client) =>
      storeFlagsOnTargets(
        client,
        [target({ uid: 1 }), target({ uid: 2 })],
        { seen: true },
      ),
    );
    expect(outcome).toEqual({
      applied: 2,
      skippedStaleValidity: 0,
      skippedError: 0,
    });
    expect(storeCommands()).toEqual(["UID STORE 1,2 +FLAGS (\\Seen)"]);
    expect(moveCommands()).toEqual([]);
  }, 20000);

  it("clears \\Seen and sets \\Flagged in one batch (add + remove wire)", async () => {
    fake.commands.length = 0;
    const outcome = await withClient((client) =>
      storeFlagsOnTargets(client, [target({ uid: 1 })], {
        seen: false,
        starred: true,
      }),
    );
    expect(outcome.applied).toBe(1);
    // Both STOREs issued — order follows the changes object.
    expect(storeCommands()).toEqual([
      "UID STORE 1 -FLAGS (\\Seen)",
      "UID STORE 1 +FLAGS (\\Flagged)",
    ]);
  }, 20000);

  it("moves the target uids into the destination folder (UID MOVE wire)", async () => {
    fake.commands.length = 0;
    const outcome = await withClient((client) =>
      moveMessagesOnTargets(
        client,
        [target({ uid: 1 }), target({ uid: 2 })],
        "Archive",
      ),
    );
    expect(outcome).toEqual({
      applied: 2,
      skippedStaleValidity: 0,
      skippedError: 0,
    });
    expect(moveCommands()).toEqual(["UID MOVE 1,2 Archive"]);
    expect(storeCommands()).toEqual([]);
  }, 20000);

  it("groups one batch across mailboxes (one SELECT per source folder)", async () => {
    fake.commands.length = 0;
    const outcome = await withClient((client) =>
      moveMessagesOnTargets(
        client,
        [target({ mailbox: "INBOX", uid: 1 }), target({ mailbox: "Archive", uid: 2 })],
        "Trash",
      ),
    );
    expect(outcome.applied).toBe(2);
    expect(moveCommands()).toEqual([
      "UID MOVE 1 Trash",
      "UID MOVE 2 Trash",
    ]);
    const selects = fake.commands.filter((c) => c.startsWith("SELECT "));
    expect(selects).toEqual(["SELECT INBOX", "SELECT Archive"]);
  }, 20000);

  it("refuses to STORE when the stored uid_validity differs from the mailbox's current one", async () => {
    fake.commands.length = 0;
    // The fixture reports UIDVALIDITY 1; the target claims 999 (the
    // mailbox was recreated — its uids mean something else now).
    const outcome = await withClient((client) =>
      storeFlagsOnTargets(client, [target({ uid: 1, uidValidity: 999 })], {
        seen: true,
      }),
    );
    expect(outcome).toEqual({
      applied: 0,
      skippedStaleValidity: 1,
      skippedError: 0,
    });
    // The mailbox was opened (the guard needs the current validity)
    // but NOTHING was stored.
    expect(storeCommands()).toEqual([]);
    expect(
      fake.commands.some((c) => c.startsWith("SELECT INBOX")),
    ).toBe(true);
  }, 20000);

  it("fails the guard safe when the server reports no UIDVALIDITY at all", async () => {
    const silent = await startFakeFlagsServer({ uidValidity: null });
    try {
      const client = new ImapFlow({
        host: "127.0.0.1",
        port: silent.port,
        auth: { user: "demo@example.invalid", pass: "demo-pass" },
        secure: false,
        logger: false,
      });
      await client.connect();
      let outcome: ServerOpOutcome;
      try {
        outcome = await storeFlagsOnTargets(client, [target()], {
          seen: true,
        });
      } finally {
        await client.logout().catch(() => {});
      }
      expect(outcome.applied).toBe(0);
      expect(outcome.skippedStaleValidity).toBe(1);
      expect(
        silent.commands.some((c) => c.includes(" STORE ")),
      ).toBe(false);
    } finally {
      await silent.close();
    }
  }, 20000);

  it("isolates a missing mailbox: the rest of the batch still applies", async () => {
    fake.commands.length = 0;
    // "Ghost" is not in the fixture's mailbox set — its SELECT answers
    // NO; the INBOX group must still be STOREd.
    const outcome = await withClient((client) =>
      storeFlagsOnTargets(
        client,
        [target({ uid: 1 }), target({ mailbox: "Ghost", uid: 2 })],
        { seen: true },
      ),
    );
    expect(outcome).toEqual({
      applied: 1,
      skippedStaleValidity: 0,
      skippedError: 1,
    });
    expect(storeCommands()).toEqual(["UID STORE 1 +FLAGS (\\Seen)"]);
  }, 20000);

  it("never throws on a wholly unreachable batch (best-effort contract)", async () => {
    // Mixed: valid INBOX group + stale-validity group + missing folder.
    fake.commands.length = 0;
    const outcome = await withClient((client) =>
      storeFlagsOnTargets(
        client,
        [
          target({ uid: 1 }),
          target({ uid: 2, uidValidity: 42 }),
          target({ mailbox: "Ghost", uid: 3 }),
        ],
        { starred: true },
      ),
    );
    expect(outcome).toEqual({
      applied: 1,
      skippedStaleValidity: 1,
      skippedError: 1,
    });
    expect(storeCommands()).toEqual(["UID STORE 1 +FLAGS (\\Flagged)"]);
  }, 20000);
});