// Offline unit tests for the step 6.4 S8 attachment resolution's PURE
// parts (docs/step6-email-modernization-plan.md §7 row S8 — "unit test:
// send with 2 file ids attaches both buffers; join rows created" — the
// DB/disk half is proven by the gated suite, ./router.send-
// attachments.integration.test.ts). No DB, no disk, no network: the
// dedupe, the total-size cap and the descriptor mapping are pure
// functions; the resolver's orchestration (files rows + token gate +
// byte reads) needs the database and is covered there.
import { describe, expect, it } from "vitest";

import {
  attachmentDescriptor,
  checkTotalAttachmentSize,
  dedupeAttachmentRefs,
  MAX_TOTAL_ATTACHMENT_SIZE,
  type FileRow,
} from "./attachments";

/** A files-row fixture (only the columns these helpers read matter). */
function fileRow(overrides: Partial<FileRow> = {}): FileRow {
  return {
    id: 1,
    size: 1024,
    filepath: "./uploads/x.png",
    originalFilename: "x.png",
    newFilename: "new-x.png",
    filename: "x_abc123.png",
    mimetype: "image/png",
    hash: "abc123",
    token: "",
    width: null,
    height: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    createdById: null,
    updatedById: null,
    ...overrides,
  } as FileRow;
}

describe("dedupeAttachmentRefs", () => {
  it("collapses duplicate fileIds, first occurrence wins, order kept", () => {
    const refs = [
      { fileId: 3, token: "t3" },
      { fileId: 1 },
      { fileId: 3 }, // duplicate — dropped (first occurrence wins)
      { fileId: 2, token: "other" },
      { fileId: 1, token: "wrong" }, // duplicate — dropped even with a different token
    ];
    expect(dedupeAttachmentRefs(refs)).toEqual([
      { fileId: 3, token: "t3" },
      { fileId: 1 },
      { fileId: 2, token: "other" },
    ]);
  });

  it("passes an empty list through", () => {
    expect(dedupeAttachmentRefs([])).toEqual([]);
  });
});

describe("checkTotalAttachmentSize — the 25 MiB cap (recorded)", () => {
  it("accepts a total at exactly the cap", () => {
    expect(() =>
      checkTotalAttachmentSize([
        fileRow({ size: MAX_TOTAL_ATTACHMENT_SIZE }),
      ]),
    ).not.toThrow();
  });

  it("sums multiple rows (the 2-file case: both buffers fit)", () => {
    expect(() =>
      checkTotalAttachmentSize([
        fileRow({ id: 1, size: 132_096 }), // the seed's quote-PDF size
        fileRow({ id: 2, size: 245_760 }), // the seed's mockup size
      ]),
    ).not.toThrow();
  });

  it("rejects a total over the cap with the typed PAYLOAD_TOO_LARGE denial", () => {
    const rows = [
      fileRow({ id: 1, size: MAX_TOTAL_ATTACHMENT_SIZE }),
      fileRow({ id: 2, size: 1 }), // one byte over
    ];
    expect(() => checkTotalAttachmentSize(rows)).toThrowError(
      expect.objectContaining({ code: "PAYLOAD_TOO_LARGE" }),
    );
  });

  it("counts negative sizes (the seed's edge fixture) as zero", () => {
    // A negative size can never discount the total: two half-cap rows
    // plus a negative one still exceed when summed honestly.
    const half = Math.ceil(MAX_TOTAL_ATTACHMENT_SIZE / 2);
    expect(() =>
      checkTotalAttachmentSize([
        fileRow({ id: 1, size: half }),
        fileRow({ id: 2, size: half }),
        fileRow({ id: 3, size: -1 }),
      ]),
    ).not.toThrow(); // half+half = cap exactly — the negative adds nothing
    expect(() =>
      checkTotalAttachmentSize([
        fileRow({ id: 1, size: half + 1 }),
        fileRow({ id: 2, size: half }),
        fileRow({ id: 3, size: -9_999_999 }), // would "discount" if summed raw
      ]),
    ).toThrowError(expect.objectContaining({ code: "PAYLOAD_TOO_LARGE" }));
  });
});

describe("attachmentDescriptor — the wire descriptor mapping", () => {
  it("maps a full row (originalFilename + mimetype)", () => {
    const content = Buffer.from("pdf-bytes");
    expect(
      attachmentDescriptor(
        fileRow({
          originalFilename: "wycena-kampania-wiosna.pdf",
          mimetype: "application/pdf",
        }),
        content,
      ),
    ).toEqual({
      filename: "wycena-kampania-wiosna.pdf",
      content,
      contentType: "application/pdf",
    });
  });

  it("falls back: originalFilename => filename => generic; mimetype => octet-stream", () => {
    const content = Buffer.from("bytes");
    expect(
      attachmentDescriptor(fileRow({ originalFilename: null }), content).filename,
    ).toBe("x_abc123.png");
    expect(
      attachmentDescriptor(
        fileRow({ originalFilename: null, filename: null }),
        content,
      ).filename,
    ).toBe("attachment");
    expect(
      attachmentDescriptor(fileRow({ mimetype: null }), content).contentType,
    ).toBe("application/octet-stream");
  });

  it("passes the content buffer through untouched (the S8 'both buffers' half)", () => {
    const content = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    expect(attachmentDescriptor(fileRow(), content).content).toBe(content);
  });
});