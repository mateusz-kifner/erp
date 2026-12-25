// Integration tests for the step 6.4 S8 compose attachments against a
// REAL Postgres: `email.send` with attachment references — the plan's
// §7 row S8 proof ("send with 2 file ids attaches both buffers; join
// rows created") plus the security/limit rules recorded in
// ./attachments.ts: the download-token capability gate (existence-
// hiding denials), the total-size cap (typed PAYLOAD_TOO_LARGE), the
// unreadable-bytes path, duplicate collapse, the S7 draft interplay
// (a consumed draft + join rows on the Sent row) and the reply-carries-
// attachment composition (the seeded wycena thread's shape). The read
// half: getMessageWithAttachments renders the Sent row's attachments —
// the seeded quote-PDF's exact surface (the import side's storage —
// imap/transfer.ts via the fake-IMAP fixture — is proven by imap.test.ts's
// gated transfer tests, run against the same driver).
//
// GATED (plan §7 DB-skip convention, features/email imap.test.ts
// precedent): every test skips unless DATABASE_URL points at a
// MIGRATED database, so the offline battery (`pnpm test` from the repo
// root) never touches a database. Driver used for the stage proof
// (recorded in the S8 commit + stage report):
//
//   docker run -d --name email-s8-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55448:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s8-proof psql -U postgres -c 'CREATE DATABASE email_s8_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55448/email_s8_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55448/email_s8_test pnpm db:seed
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55448/email_s8_test \
//     pnpm --filter @bluevoid/email test
//
// NEVER a real mail server: the SMTP side rides the injected fake
// transport factory seam (the plan's S6/S8 convention — recording
// fake, zero sockets); the best-effort Sent APPEND fails against the
// fixture's `.invalid` IMAP host exactly as in demo mode (logged, send
// unaffected).
//
// Fixture bytes are REAL files under ./uploads/ (the uploadDir the
// pipeline and the /api/files route use) — written in beforeAll,
// removed in afterAll (the imap.test.ts cleanupFixture hygiene).
// Fixtures are RUN-namespaced (s8-) so repeated runs never collide.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { rm, writeFile } from "node:fs/promises";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  email_messages,
  users,
} from "@bluevoid/db";
import { email_messages_to_files } from "@bluevoid/email-message/schema";
import { emailMessageService } from "@bluevoid/email-message";
import { ensureUploadsDir, files, uploadDir } from "@bluevoid/file";
import type { SendMailOptions } from "nodemailer";

import { MAX_TOTAL_ATTACHMENT_SIZE } from "./attachments";
import { emailRouter } from "./router";
import {
  registerSmtpTransportFactory,
  type ResolvedSmtpTransportOptions,
} from "./smtp";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s8-alice-${RUN}`; // employee WITH smtp-configured credentials
const carol = `s8-carol-${RUN}`; // normal role — role-gate denial
const ALICE_USER = `s8-alice-imap-${RUN}@example.invalid`;
const PNG_TOKEN = `s8-token-${RUN}`;

// The 1x1 PNG from the imap.test.ts fixture (real bytes, real preview).
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PDF_BYTES = Buffer.from("%PDF-1.4 s8 attachment proof");
const PNG_BYTES = Buffer.from(PNG_BASE64, "base64");

const ROOT_ID = `<s8-thread-root-${RUN}@fake.local>`;

/** Fixture file names (on-disk names under ./uploads/). */
const PDF_NEW_NAME = `s8-${RUN}-wycena.pdf`;
const PNG_NEW_NAME = `s8-${RUN}-pixel.png`;
const MISSING_NEW_NAME = `s8-${RUN}-missing.pdf`;

type Caller = ReturnType<typeof emailRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller({ session: { user: { id: userId, role } } });

let aliceCredentialId = 0;
let rootMessageId = 0;
let filePdfId = 0; // public (empty token) — the seeded quote-PDF shape
let filePngId = 0; // token-gated — exercises the capability check
let fileHugeId = 0; // size over the cap — no bytes needed (cap precedes the read)
let fileMissingId = 0; // row exists, bytes gone — the seed fixtures' shape

/** One recorded send: the resolved transport options + the message data. */
interface RecordedSend {
  options: ResolvedSmtpTransportOptions;
  data: SendMailOptions;
}
let recorded: RecordedSend[] = [];

/** The recording fake transport (the plan's injected fake factory). */
function registerRecordingFactory(): void {
  registerSmtpTransportFactory((options) => ({
    async sendMail(data) {
      recorded.push({ options, data });
      return {
        envelope: { from: String(data.from ?? ""), to: [] },
        messageId: String(data.messageId ?? ""),
        accepted: [],
        rejected: [],
        pending: [],
      };
    },
  }));
}

async function sentRowsFor(clientUser: string) {
  return getDb()
    .select({ id: email_messages.id, subject: email_messages.subject })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.clientUser, clientUser),
        eq(email_messages.mailbox, "Sent"),
      ),
    );
}

async function joinFileIdsFor(messageId: number) {
  const rows = await getDb()
    .select({ fileId: email_messages_to_files.fileId })
    .from(email_messages_to_files)
    .where(eq(email_messages_to_files.emailMessageId, messageId));
  return rows.map((row) => row.fileId);
}

/** The single recorded send — throws (test failure) when none was recorded. */
function firstSend(): RecordedSend {
  const send = recorded[0];
  if (!send) throw new Error("expected exactly one recorded send");
  return send;
}

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();

  // REAL fixture bytes under ./uploads/ (ensureUploadsDir — the
  // pipeline's own guarantee).
  ensureUploadsDir();
  await writeFile(path.resolve(uploadDir, PDF_NEW_NAME), PDF_BYTES);
  await writeFile(path.resolve(uploadDir, PNG_NEW_NAME), PNG_BYTES);

  await db.insert(users).values([
    { id: alice, name: "S8 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: carol, name: "S8 Carol", email: `${carol}@example.com`, role: "normal" },
  ]);

  const [aCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_USER,
      protocol: "imap",
      password: "s8-secret",
      authType: "password",
      smtpHost: "smtp.example.invalid",
      smtpPort: 465,
      smtpSecure: true,
    })
    .returning();
  if (!aCred) throw new Error("S8 seed: credential insert failed");
  aliceCredentialId = aCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
  ]);

  // The reply fixture — the root of the thread the attachment-reply
  // test answers (the seeded wycena story's shape).
  const [root] = await db
    .insert(email_messages)
    .values({
      subject: "S8 kampania — root",
      from: "Jan Kowalski <jan@example.com>",
      to: ALICE_USER,
      date: new Date("2026-12-20T09:00:00.000Z"),
      html: "<p>Root.</p>",
      text: "Root text.",
      messageId: ROOT_ID,
      mailbox: "INBOX",
      clientUser: ALICE_USER,
      threadKey: ROOT_ID,
    })
    .returning({ id: email_messages.id });
  if (!root) throw new Error("S8 seed: message insert failed");
  rootMessageId = root.id;

  // The files fixtures — the /api/upload response shape (id + token +
  // mimetype + size), minus the disk bytes for the two denial cases.
  const insertedFiles = await db
    .insert(files)
    .values([
      {
        size: PDF_BYTES.length,
        filepath: `./uploads/${PDF_NEW_NAME}`,
        originalFilename: `wycena-${RUN}.pdf`,
        newFilename: PDF_NEW_NAME,
        filename: `wycena-${RUN}_s8.pdf`,
        mimetype: "application/pdf",
        hash: `s8${RUN.slice(-6)}p`,
        token: "", // public — the seeded quote-PDF's exact shape
      },
      {
        size: PNG_BYTES.length,
        filepath: `./uploads/${PNG_NEW_NAME}`,
        originalFilename: `pixel-${RUN}.png`,
        newFilename: PNG_NEW_NAME,
        filename: `pixel-${RUN}_s8.png`,
        mimetype: "image/png",
        hash: `s8${RUN.slice(-6)}g`,
        token: PNG_TOKEN, // gated — the capability check's subject
        width: 1, // the upload pipeline's image-size dimensions —
        height: 1, // the reading pane's preview data (getMessage).
      },
      {
        // Over the total-size cap (recorded: 25 MiB, ./attachments.ts).
        // No bytes on disk — the cap is enforced BEFORE any read.
        size: MAX_TOTAL_ATTACHMENT_SIZE + 1,
        filepath: `./uploads/s8-${RUN}-huge.pdf`,
        originalFilename: "huge.pdf",
        newFilename: `s8-${RUN}-huge.pdf`,
        filename: `huge-${RUN}_s8.pdf`,
        mimetype: "application/pdf",
        hash: `s8${RUN.slice(-6)}h`,
        token: "",
      },
      {
        // Row exists, bytes gone — the seed fixtures' shape (their
        // filepath points at nothing) and manual-deletion's shape.
        size: 10,
        filepath: `./uploads/${MISSING_NEW_NAME}`,
        originalFilename: "missing.pdf",
        newFilename: MISSING_NEW_NAME,
        filename: `missing-${RUN}_s8.pdf`,
        mimetype: "application/pdf",
        hash: `s8${RUN.slice(-6)}m`,
        token: "",
      },
    ])
    .returning({ id: files.id, originalFilename: files.originalFilename });
  for (const row of insertedFiles) {
    if (row.originalFilename === `wycena-${RUN}.pdf`) filePdfId = row.id;
    else if (row.originalFilename === `pixel-${RUN}.png`) filePngId = row.id;
    else if (row.originalFilename === "huge.pdf") fileHugeId = row.id;
    else if (row.originalFilename === "missing.pdf") fileMissingId = row.id;
  }
  if (!filePdfId || !filePngId || !fileHugeId || !fileMissingId)
    throw new Error("S8 seed: files insert failed");

  registerRecordingFactory();
});

afterAll(async () => {
  registerSmtpTransportFactory(null);
  if (!hasDatabase) return;
  const db = getDb();

  // Join rows first (they FK-reference the messages), then the files
  // rows, then the bytes from disk, then the messages/credentials/users
  // (the imap.test.ts cleanupFixture order).
  const sentRows = await db
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(eq(email_messages.clientUser, ALICE_USER));
  if (sentRows.length > 0) {
    await db
      .delete(email_messages_to_files)
      .where(
        inArray(
          email_messages_to_files.emailMessageId,
          sentRows.map((row) => row.id),
        ),
      );
  }
  await db.delete(email_messages).where(eq(email_messages.clientUser, ALICE_USER));
  const fixtureFileIds = [filePdfId, filePngId, fileHugeId, fileMissingId].filter(
    (id) => id > 0,
  );
  if (fixtureFileIds.length > 0) {
    await db.delete(files).where(inArray(files.id, fixtureFileIds));
  }
  await rm(path.resolve(uploadDir, PDF_NEW_NAME), { force: true });
  await rm(path.resolve(uploadDir, PNG_NEW_NAME), { force: true });
  await db
    .delete(email_credentials_to_users)
    .where(eq(email_credentials_to_users.emailCredentialsId, aliceCredentialId));
  await db
    .delete(email_credentials)
    .where(eq(email_credentials.id, aliceCredentialId));
  await db.delete(users).where(inArray(users.id, [alice, carol]));
});

afterEach(() => {
  recorded = [];
});

describe.skipIf(!hasDatabase)("emailRouter S8 send attachments", () => {
  const aliceCaller = () => caller(alice);

  it("sends with 2 references: both buffers on the wire, join rows created, getMessage renders them (the §7-S8 proof)", async () => {
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "S8 wycena z załącznikiem",
      html: "<p>W załączniku wycena i grafika.</p>",
      attachments: [
        { fileId: filePdfId }, // public — no token (the seeded shape)
        { fileId: filePngId, token: PNG_TOKEN }, // gated — capability supplied
      ],
    });

    // ── The wire half: the fake transport received BOTH buffers ──
    expect(recorded).toHaveLength(1);
    const { data } = firstSend();
    expect(data.attachments).toHaveLength(2);
    const [pdf, png] = data.attachments ?? [];
    expect((pdf?.content as Buffer).equals(PDF_BYTES)).toBe(true);
    expect(pdf).toMatchObject({
      filename: `wycena-${RUN}.pdf`,
      contentType: "application/pdf",
    });
    expect((png?.content as Buffer).equals(PNG_BYTES)).toBe(true);
    expect(png).toMatchObject({
      filename: `pixel-${RUN}.png`,
      contentType: "image/png",
    });

    // ── The persistence half: the Sent row references both files ──
    expect(await joinFileIdsFor(sent.id)).toEqual(
      expect.arrayContaining([filePdfId, filePngId]),
    );
    expect(await joinFileIdsFor(sent.id)).toHaveLength(2);

    // ── The read half: getMessage renders them (the seeded
    // quote-PDF's surface) — incl. the PNG's preview dimensions. ──
    const message = await emailMessageService.getMessageWithAttachments(
      sent.id,
      [ALICE_USER],
    );
    expect(message.attachments).toHaveLength(2);
    const rendered = message.attachments as Array<{
      id: number;
      originalFilename: string | null;
      mimetype: string | null;
      width: number | null;
      height: number | null;
    }>;
    expect(rendered.map((row) => row.id).sort()).toEqual(
      [filePdfId, filePngId].sort(),
    );
    const renderedPng = rendered.find((row) => row.id === filePngId);
    // Image-preview reuse (§7 row S8): the files row carries the
    // mimetype + dimensions the reading pane renders previews from —
    // no new preview machinery for sent attachments.
    expect(renderedPng?.mimetype).toBe("image/png");
    expect(renderedPng?.width).toBe(1);
    expect(renderedPng?.height).toBe(1);

    // The Sent row itself is the S6 shape (mailbox/clientUser/seen).
    expect(sent.mailbox).toBe("Sent");
    expect(sent.clientUser).toBe(ALICE_USER);
    expect(sent.seen).toBe(true);
  });

  it("hides file references: wrong token and unknown id are the same NOT_FOUND, nothing sent", async () => {
    // Before/after deltas (the S6 note: earlier tests in this file have
    // already sent — an absolute count would be wrong).
    const before = await sentRowsFor(ALICE_USER);
    // Wrong token on a gated file.
    let wrongTokenError: unknown;
    try {
      await aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 forged token",
        html: "<p>x</p>",
        attachments: [{ fileId: filePngId, token: "wrong-token" }],
      });
      expect.unreachable();
    } catch (error) {
      wrongTokenError = error;
    }
    expect(wrongTokenError).toMatchObject({ code: "NOT_FOUND" });
    // Unknown id — indistinguishable from the mismatch (existence
    // hiding: same code AND same message, the S2 getMessage rule).
    let unknownError: unknown;
    try {
      await aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 unknown id",
        html: "<p>x</p>",
        attachments: [{ fileId: 999_999_999 }],
      });
      expect.unreachable();
    } catch (error) {
      unknownError = error;
    }
    expect(unknownError).toMatchObject({
      code: "NOT_FOUND",
      message: "file not found",
    });
    expect((wrongTokenError as { message: string }).message).toBe(
      (unknownError as { message: string }).message,
    );
    // Nothing sent, nothing persisted by either denial.
    expect(recorded).toHaveLength(0);
    expect(await sentRowsFor(ALICE_USER)).toHaveLength(before.length);
  });

  it("enforces the limits with typed denials: >10 refs BAD_REQUEST, over-cap total PAYLOAD_TOO_LARGE", async () => {
    const before = await sentRowsFor(ALICE_USER);
    // Count cap — the zod boundary (BAD_REQUEST, before any DB work).
    const many = Array.from({ length: 11 }, () => ({ fileId: filePdfId }));
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 too many",
        html: "<p>x</p>",
        attachments: many,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Total-size cap — the files row's recorded size, BEFORE any disk
    // read (the huge fixture has no bytes; the typed denial proves the
    // cap fires first).
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 too big",
        html: "<p>x</p>",
        attachments: [{ fileId: fileHugeId }],
      }),
    ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });

    expect(recorded).toHaveLength(0);
    expect(await sentRowsFor(ALICE_USER)).toHaveLength(before.length);
  });

  it("collapses duplicate references: one wire attachment, one join row", async () => {
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "S8 dup",
      html: "<p>x</p>",
      // Same file twice, the second with a different (wrong) token —
      // dedupe precedes the capability check (first occurrence wins,
      // recorded in ./attachments.ts).
      attachments: [{ fileId: filePdfId }, { fileId: filePdfId, token: "wrong" }],
    });
    expect(recorded).toHaveLength(1);
    expect(firstSend().data.attachments).toHaveLength(1);
    expect(await joinFileIdsFor(sent.id)).toEqual([filePdfId]);
  });

  it("fails the send when the bytes are gone (sanitized INTERNAL_SERVER_ERROR, nothing sent)", async () => {
    const before = await sentRowsFor(ALICE_USER);
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 missing bytes",
        html: "<p>x</p>",
        attachments: [{ fileId: fileMissingId }],
      }),
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    // Sanitized — no raw ENOENT / filesystem detail in the client error.
    try {
      await aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 missing bytes",
        html: "<p>x</p>",
        attachments: [{ fileId: fileMissingId }],
      });
      expect.unreachable();
    } catch (error) {
      const message = (error as { message?: string }).message ?? "";
      expect(message).not.toContain("ENOENT");
      expect(message).toContain("Email could not be sent");
    }
    // The byte read precedes the SMTP send: nothing sent, no Sent row.
    expect(recorded).toHaveLength(0);
    const after = await sentRowsFor(ALICE_USER);
    expect(after).toHaveLength(before.length);
  });

  it("composes with S7 drafts: send consumes the draft AND the Sent row carries the joins", async () => {
    const draft = await emailMessageService.saveDraft({
      currentUserId: alice,
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "S8 draft z załącznikiem",
      html: "<p>Draft body.</p>",
    });

    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "S8 draft z załącznikiem",
      html: "<p>Draft body.</p>",
      draftId: draft.id,
      attachments: [{ fileId: filePdfId }],
    });

    expect(recorded).toHaveLength(1);
    expect(firstSend().data.attachments).toHaveLength(1);
    expect(await joinFileIdsFor(sent.id)).toEqual([filePdfId]);
    expect(sent.mailbox).toBe("Sent");
    // The draft is consumed (S7) — a late autosave on its id 404s.
    await expect(
      emailMessageService.saveDraft({
        currentUserId: alice,
        credentialId: aliceCredentialId,
        id: draft.id,
        html: "<p>late autosave</p>",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("composes with replies: the sent reply carries the attachment (the seeded wycena shape)", async () => {
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S8 kampania — root",
      html: "<p>W załączniku wycena.</p>",
      replyToMessageId: rootMessageId,
      attachments: [{ fileId: filePdfId }],
    });

    // Threading headers per the S5 rule + the attachment on the wire.
    expect(firstSend().data.inReplyTo).toBe(ROOT_ID);
    expect(firstSend().data.references).toEqual([ROOT_ID]);
    expect(firstSend().data.attachments).toHaveLength(1);
    expect(await joinFileIdsFor(sent.id)).toEqual([filePdfId]);
    // The thread now contains the attachment-carrying reply.
    const members = await emailMessageService.getThread(ROOT_ID, [ALICE_USER]);
    expect(members.map((m) => m.id)).toContain(sent.id);
  });

  it("denies the normal role before any attachment work (FORBIDDEN)", async () => {
    await expect(
      caller(carol, "normal").send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "S8 forged",
        html: "<p>x</p>",
        attachments: [{ fileId: filePdfId }],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(recorded).toHaveLength(0);
  });
});