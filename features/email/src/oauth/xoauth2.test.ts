// Step 6.4 stage S11 (plan §5.2/§5.3 step 3, §7 row S11): the XOAUTH2
// WIRE PROOF — `createImapClient` (../router.ts) speaks
// `AUTHENTICATE XOAUTH2` for oauth2 credentials: the exact SASL payload
// (`user=<u>\x01auth=Bearer <t>\x01\x01`, the imapflow 1.0.164
// XOAUTH2 shape verified in the dist), the token resolving through the
// S6 access-provider seam, and the loud PRECONDITION_FAILED denials when
// no provider/token exists (the flag-off wiring posture — never a
// silent empty-password login).
//
// Fixtures are DUPLICATED by convention (the S3/S4/S9 precedent: the
// shared imap.test.ts fixture cannot express the AUTH=XOAUTH2
// capability advertisement or an AUTHENTICATE handler) — this file owns
// its own fake IMAP server, bound to 127.0.0.1 only.
//
// ZERO GOOGLE NETWORK CALLS (§5.5): the access token is a MOCK string
// from a fake provider registered over the S6 seam — nothing here
// fetches, and the provider seam is the only token source. The
// password-credential control proves the legacy LOGIN path is untouched
// (no AUTHENTICATE, provider never called).
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { TRPCError } from "@trpc/server";

import { createImapClient } from "../router";
import { registerSmtpAccessTokenProvider } from "../smtp";
import type { EmailCredential } from "../validator";

// ---------------------------------------------------------------------------
// Configurable fake IMAP server (test fixture — S11 copy)
// ---------------------------------------------------------------------------

interface FakeXoauth2Imap {
  port: number;
  /** Mutable — the capability-control proof flips it off mid-suite. */
  advertiseXoauth2: boolean;
  /** Every command line the server received (tag stripped). */
  commands: string[];
  /** Every AUTHENTICATE the server received, decoded. */
  authenticates: Array<{ mechanism: string; payload: string }>;
  close(): Promise<void>;
}

function handleLine(
  fake: FakeXoauth2Imap,
  socket: net.Socket,
  line: string,
): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  const rest = space === -1 ? "" : line.slice(space + 1);
  fake.commands.push(rest);

  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);

  const send = (s: string) => socket.write(s);

  switch (cmd) {
    case "CAPABILITY":
      // imapflow's authenticate.js refuses XOAUTH2/OAUTHBEARER/XOAUTH
      // ('Unsupported authentication mechanism') unless the server
      // advertises one — the advertisement is what puts the client on
      // the AUTHENTICATE path (dist-verified, imapflow 1.0.164).
      send(
        fake.advertiseXoauth2
          ? "* CAPABILITY IMAP4rev1 AUTH=XOAUTH2 LOGIN-REFERRAL\r\n"
          : "* CAPABILITY IMAP4rev1 LOGIN-REFERRAL\r\n",
      );
      send(`${tag} OK CAPABILITY completed\r\n`);
      break;
    case "AUTHENTICATE": {
      // `AUTHENTICATE <mechanism> <base64>` — record the decoded SASL
      // payload, answer the plain `<tag> OK` success (no `+`
      // continuation — that is Google's error flow only).
      const [mechanism, b64] = args.split(/\s+/);
      const payload = b64
        ? Buffer.from(b64, "base64").toString("utf8")
        : "";
      fake.authenticates.push({ mechanism: mechanism ?? "", payload });
      send(`${tag} OK AUTHENTICATE completed\r\n`);
      break;
    }
    case "LOGIN":
      send(`${tag} OK LOGIN completed\r\n`);
      break;
    case "NAMESPACE":
      send('* NAMESPACE (("" ".")) NIL NIL\r\n');
      send(`${tag} OK NAMESPACE completed\r\n`);
      break;
    case "NOOP":
      send(`${tag} OK NOOP completed\r\n`);
      break;
    case "LOGOUT":
      send("* BYE fake-xoauth2-imap closing connection\r\n");
      send(`${tag} OK LOGOUT completed\r\n`);
      socket.end();
      break;
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

async function startFakeXoauth2Imap(): Promise<FakeXoauth2Imap> {
  const fake: FakeXoauth2Imap = {
    port: 0,
    advertiseXoauth2: true,
    commands: [],
    authenticates: [],
    close: () => Promise.resolve(),
  };

  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-xoauth2-imap ready\r\n");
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
// Fixtures
// ---------------------------------------------------------------------------

const OAUTH_CREDENTIAL_ID = 42;
const OAUTH_USER = "s11-oauth@fake.local";
const MOCK_ACCESS_TOKEN = "s11-mock-access-token";
/** The password column of the oauth2 credential — must NEVER reach the wire. */
const UNUSED_PASSWORD = "s11-must-not-be-used";

function credential(
  overrides: Partial<EmailCredential> = {},
): EmailCredential {
  return {
    id: OAUTH_CREDENTIAL_ID,
    host: "127.0.0.1",
    // The denial tests never connect (the factory rejects before any
    // socket); the wire tests override with the fake's port.
    port: 1,
    user: OAUTH_USER,
    protocol: "imap",
    password: UNUSED_PASSWORD,
    secure: false,
    authType: "oauth2",
    smtpHost: "smtp.example.invalid",
    smtpPort: 465,
    smtpSecure: true,
    signature: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    createdById: null,
    updatedById: null,
    ...overrides,
  };
}

/** The provider-call recorder (the S6 seam's fake implementation). */
function recordingProvider(
  behavior: (credentialId: number) => Promise<string | null> | string | null,
): { providerCalls: number[] } {
  const providerCalls: number[] = [];
  registerSmtpAccessTokenProvider(async (credentialId) => {
    providerCalls.push(credentialId);
    return behavior(credentialId);
  });
  return { providerCalls };
}

// ---------------------------------------------------------------------------
// Wire proofs
// ---------------------------------------------------------------------------

describe("createImapClient — XOAUTH2 for oauth2 credentials (§5.3 step 3)", () => {
  let fake: FakeXoauth2Imap;

  beforeAll(async () => {
    fake = await startFakeXoauth2Imap();
  });

  afterAll(async () => {
    registerSmtpAccessTokenProvider(null);
    await fake.close();
  });

  afterEach(() => {
    fake.commands = [];
    fake.authenticates = [];
    fake.advertiseXoauth2 = true;
  });

  it("rides AUTHENTICATE XOAUTH2 with the exact SASL payload — never LOGIN", async () => {
    const { providerCalls } = recordingProvider((id) =>
      id === OAUTH_CREDENTIAL_ID ? MOCK_ACCESS_TOKEN : null,
    );

    const client = await createImapClient(credential({ port: fake.port }));
    await client.connect();
    try {
      // The token resolved through the S6 seam, keyed by credential id.
      expect(providerCalls).toEqual([OAUTH_CREDENTIAL_ID]);

      // The wire: exactly one AUTHENTICATE, mechanism XOAUTH2, and the
      // imapflow 1.0.164 SASL shape — user=<u>\x01auth=Bearer <t>\x01\x01.
      expect(fake.authenticates).toHaveLength(1);
      const auth = fake.authenticates[0];
      expect(auth?.mechanism).toBe("XOAUTH2");
      expect(auth?.payload).toBe(
        [`user=${OAUTH_USER}`, `auth=Bearer ${MOCK_ACCESS_TOKEN}`, "", ""].join(
          "\u0001",
        ),
      );
      // The stored password column never reaches the wire.
      expect(auth?.payload).not.toContain(UNUSED_PASSWORD);
      // No LOGIN anywhere on the connection.
      expect(fake.commands.some((c) => c.toUpperCase().startsWith("LOGIN"))).toBe(
        false,
      );
      expect(client.authenticated).toBe(true);
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  it("refuses XOAUTH2 when the server does not advertise the capability (imapflow gate)", async () => {
    // Capability-control: without AUTH=XOAUTH2 imapflow's authenticate.js
    // throws 'Unsupported authentication mechanism' — proving the
    // advertisement above is what drives the XOAUTH2 path.
    fake.advertiseXoauth2 = false;
    recordingProvider(() => MOCK_ACCESS_TOKEN);

    const client = await createImapClient(credential({ port: fake.port }));
    await expect(client.connect()).rejects.toThrow(
      /Unsupported authentication mechanism/,
    );
    expect(fake.authenticates).toHaveLength(0);
    await client.logout().catch(() => undefined);
  });

  it("password credentials keep the byte-identical legacy LOGIN path", async () => {
    // The provider must NEVER be consulted for a password credential.
    const { providerCalls } = recordingProvider(() => {
      throw new Error("[s11] provider must not run for password credentials");
    });

    const client = await createImapClient(
      credential({ port: fake.port, id: 43, authType: "password" }),
    );
    await client.connect();
    try {
      expect(providerCalls).toEqual([]);
      expect(fake.authenticates).toHaveLength(0);
      expect(
        fake.commands.some((c) => c.toUpperCase().startsWith("LOGIN")),
      ).toBe(true);
      expect(client.authenticated).toBe(true);
    } finally {
      await client.logout().catch(() => undefined);
    }
  });
});

// ---------------------------------------------------------------------------
// Loud denials (the flag-off wiring posture — no silent fallbacks)
// ---------------------------------------------------------------------------

describe("createImapClient — oauth2 denials (PRECONDITION_FAILED, never a silent login)", () => {
  afterEach(() => {
    registerSmtpAccessTokenProvider(null);
  });

  it("no provider registered (flag off) => PRECONDITION_FAILED, names the posture", async () => {
    registerSmtpAccessTokenProvider(null);
    const error = await createImapClient(credential()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("PRECONDITION_FAILED");
    expect((error as TRPCError).message).toContain(
      "Google OAuth is not enabled on this server",
    );
  });

  it("provider returns null (no/decryption-failed token) => PRECONDITION_FAILED 'reconnect'", async () => {
    recordingProvider(() => null);
    const error = await createImapClient(credential()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("PRECONDITION_FAILED");
    expect((error as TRPCError).message).toContain(
      `No Google access token for ${OAUTH_USER}`,
    );
    expect((error as TRPCError).message).toContain("reconnect");
  });

  it("provider throws => the error propagates (loud, never swallowed)", async () => {
    registerSmtpAccessTokenProvider(async () => {
      throw new Error("[s11] provider exploded");
    });
    await expect(createImapClient(credential())).rejects.toThrow(
      "[s11] provider exploded",
    );
  });
});