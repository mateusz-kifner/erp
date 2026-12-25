// persistence.ts tests — the draft envelope + migration chain + discard
// rules (step 6.8, stage S10; §2.1.4 + §7-S10 core proof: "encode/decode
// round-trip, migration chain applied in order (fixture envelopes at schema
// 0 → 1), unknown/newer schema → null, corrupt JSON → null").
//
// Pure, offline, node env — no DOM, no localStorage (the browser-API side
// lives in apps/web and is tested there with jsdom + fake timers).

import { describe, expect, it } from "vitest";
import {
  applyMigrationChain,
  DRAFT_SCHEMA,
  DRAFT_STORAGE_KEY,
  decodeDraft,
  encodeDraft,
  MIGRATIONS,
  type DraftMigration,
} from "./persistence";
import {
  createDefaultDocument,
  createDefaultStyle,
  IDENTITY_MATRIX,
  type EditorDocument,
  type Shape,
} from "./model";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function sampleDoc(): EditorDocument {
  return {
    canvas: { width: 640, height: 480 },
    shapes: [
      {
        id: "s1",
        kind: "rect",
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        style: {
          fill: "#ff0000",
          stroke: null,
          strokeWidth: 2,
          fillOpacity: 0.5,
          strokeOpacity: 1,
        },
        transform: [1, 0, 0, 1, 30, 40], // a real Matrix6 — JSON round-trips as an array
      },
      {
        id: "s2",
        kind: "path",
        d: "M 0 0 C 10 10, 20 -5 30 30 Z", // `d` VERBATIM must survive exactly (§2.1.8)
        fillRule: "evenodd",
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s3",
        kind: "polyline",
        points: [
          [0, 0],
          [10.5, 20],
        ],
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    ],
  };
}

/** Hand-build an envelope at an arbitrary schema (fixtures for migration tests). */
function envelopeAt(schema: number, doc: unknown, savedAt = 1234): string {
  return JSON.stringify({ schema, doc, savedAt });
}

// ---------------------------------------------------------------------------
// The envelope contract (§2.1.4 literals)
// ---------------------------------------------------------------------------

describe("draft envelope contract", () => {
  it("uses the plan-literal storage key and DRAFT_SCHEMA = 1", () => {
    expect(DRAFT_STORAGE_KEY).toBe("bluevoid.svg-editor:draft:v1");
    expect(DRAFT_SCHEMA).toBe(1);
    // The shipped chain is EMPTY at the first version — nothing older exists.
    expect(MIGRATIONS).toEqual({});
  });

  it("encodeDraft writes { schema, doc, savedAt } with the current schema", () => {
    const doc = sampleDoc();
    const raw = encodeDraft(doc, 1700000000000);
    const parsed = JSON.parse(raw);
    expect(parsed.schema).toBe(DRAFT_SCHEMA);
    expect(parsed.doc).toEqual(doc);
    expect(parsed.savedAt).toBe(1700000000000);
  });

  it("savedAt defaults to Date.now() when not injected", () => {
    const before = Date.now();
    const parsed = JSON.parse(encodeDraft(createDefaultDocument()));
    expect(typeof parsed.savedAt).toBe("number");
    expect(parsed.savedAt).toBeGreaterThanOrEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Round-trip (losslessness is the whole reason for model JSON, §2.1.4)
// ---------------------------------------------------------------------------

describe("encode/decode round-trip", () => {
  it("decodes back to a deep-equal document (ids, Matrix6, `d` verbatim, opacity)", () => {
    const doc = sampleDoc();
    const decoded = decodeDraft(encodeDraft(doc));
    expect(decoded).not.toBeNull();
    expect(decoded?.doc).toEqual(doc);
    // The verbatim `d` survives byte-identically (§2.1.8 losslessness).
    const path = decoded?.doc.shapes[1] as Extract<Shape, { kind: "path" }>;
    expect(path.d).toBe("M 0 0 C 10 10, 20 -5 30 30 Z");
  });

  it("round-trips the empty default document too", () => {
    const decoded = decodeDraft(encodeDraft(createDefaultDocument()));
    expect(decoded?.doc).toEqual(createDefaultDocument());
  });
});

// ---------------------------------------------------------------------------
// Canvas background normalization (TODO 6.14f boundary seam)
// ---------------------------------------------------------------------------

describe("decodeDraft — canvas background normalization (TODO 6.14f)", () => {
  /** A valid document whose `canvas.background` is set to `background`. */
  function docWith(background: unknown): EditorDocument {
    const base = sampleDoc();
    return {
      ...base,
      canvas: { ...base.canvas, background } as EditorDocument["canvas"],
    };
  }

  it("lifts a ≤6.14a plain color string to the color variant", () => {
    const decoded = decodeDraft(envelopeAt(DRAFT_SCHEMA, docWith("#aabbcc")));
    expect(decoded?.doc.canvas.background).toEqual({
      kind: "color",
      color: "#aabbcc",
    });
  });

  it("keeps a legacy alpha-aware string verbatim (S5 discipline)", () => {
    const decoded = decodeDraft(envelopeAt(DRAFT_SCHEMA, docWith("#ff000080")));
    expect(decoded?.doc.canvas.background).toEqual({
      kind: "color",
      color: "#ff000080",
    });
  });

  it("a stored null stays null (key present, no-fill)", () => {
    const decoded = decodeDraft(envelopeAt(DRAFT_SCHEMA, docWith(null)));
    expect(decoded?.doc.canvas.background).toBe(null);
  });

  it("a document WITHOUT the key gains no key (absent ≡ no-fill, never invented)", () => {
    const decoded = decodeDraft(envelopeAt(DRAFT_SCHEMA, sampleDoc()));
    expect(
      Object.hasOwn(decoded?.doc.canvas ?? {}, "background"),
    ).toBe(false);
  });

  it("round-trips a 6.14f gradient/image union losslessly", () => {
    const dGradient = decodeDraft(
      envelopeAt(
        DRAFT_SCHEMA,
        docWith({ kind: "gradient", angle: 90, from: "#ff0000", to: "#0000ff" }),
      ),
    );
    expect(dGradient?.doc.canvas.background).toEqual({
      kind: "gradient",
      angle: 90,
      from: "#ff0000",
      to: "#0000ff",
    });
    const dImage = decodeDraft(
      envelopeAt(
        DRAFT_SCHEMA,
        docWith({ kind: "image", src: "data:image/png;base64,AAAA", fit: "contain" }),
      ),
    );
    expect(dImage?.doc.canvas.background).toEqual({
      kind: "image",
      src: "data:image/png;base64,AAAA",
      fit: "contain",
    });
  });

  it("normalizes a stored gradient angle into [0, 360)", () => {
    const decoded = decodeDraft(
      envelopeAt(DRAFT_SCHEMA, docWith({ kind: "gradient", angle: 400, from: "#a", to: "#b" })),
    );
    expect(decoded?.doc.canvas.background).toEqual({
      kind: "gradient",
      angle: 40,
      from: "#a",
      to: "#b",
    });
  });

  it("discards a garbage background to no-fill (null), never throws", () => {
    expect(() =>
      decodeDraft(envelopeAt(DRAFT_SCHEMA, docWith({ kind: "bogus" }))),
    ).not.toThrow();
    const decoded = decodeDraft(
      envelopeAt(DRAFT_SCHEMA, docWith({ kind: "bogus" })),
    );
    expect(decoded?.doc.canvas.background).toBe(null);
    // An empty string is no-fill, not an empty color.
    expect(
      decodeDraft(envelopeAt(DRAFT_SCHEMA, docWith("")))?.doc.canvas.background,
    ).toBe(null);
  });
});

// ---------------------------------------------------------------------------
// Discard rules — every path returns null, nothing throws (§2.1.4 fail-safe)
// ---------------------------------------------------------------------------

describe("decodeDraft discard rules", () => {
  it("null input (nothing stored) → null", () => {
    expect(decodeDraft(null)).toBeNull();
  });

  it("corrupt JSON → null (silently — no throw)", () => {
    for (const raw of [
      "",
      "not json",
      "{",
      '{"schema": 1, "doc":',
      "\u0000",
      undefined as unknown as string, // defensive: the signature allows only string | null
    ]) {
      expect(() => decodeDraft(raw)).not.toThrow();
      expect(decodeDraft(raw)).toBeNull();
    }
  });

  it("valid JSON that is not an envelope → null", () => {
    for (const raw of ["42", '"str"', "null", "true", "[]"]) {
      // [] IS an object at runtime — but carries no schema → corrupt envelope.
      expect(decodeDraft(raw)).toBeNull();
    }
  });

  it("envelope without schema / with a non-integer / negative schema → null", () => {
    const doc = sampleDoc();
    expect(decodeDraft(JSON.stringify({ doc, savedAt: 1 }))).toBeNull();
    expect(decodeDraft(envelopeAt(1.5, doc))).toBeNull();
    expect(decodeDraft(envelopeAt(-1, doc))).toBeNull();
    expect(decodeDraft(JSON.stringify({ schema: "1", doc }))).toBeNull();
  });

  it("envelope without a doc key → null", () => {
    expect(decodeDraft(JSON.stringify({ schema: DRAFT_SCHEMA, savedAt: 1 }))).toBeNull();
  });

  it("NEWER schema → null (a future draft must never crash the current app)", () => {
    expect(decodeDraft(envelopeAt(DRAFT_SCHEMA + 1, sampleDoc()))).toBeNull();
    expect(decodeDraft(envelopeAt(999, sampleDoc()))).toBeNull();
  });

  it("structurally valid envelope with a garbage doc → null (fail-safe guard)", () => {
    const goodCanvas = { width: 800, height: 600 };
    expect(decodeDraft(envelopeAt(DRAFT_SCHEMA, 42))).toBeNull();
    expect(decodeDraft(envelopeAt(DRAFT_SCHEMA, { canvas: goodCanvas }))).toBeNull(); // no shapes
    expect(
      decodeDraft(envelopeAt(DRAFT_SCHEMA, { canvas: {}, shapes: [] }))
    ).toBeNull(); // canvas missing dimensions
    expect(
      decodeDraft(
        envelopeAt(DRAFT_SCHEMA, {
          canvas: { width: Number.POSITIVE_INFINITY, height: 600 },
          shapes: [],
        })
      )
    ).toBeNull(); // non-finite canvas dimension
    expect(
      decodeDraft(
        envelopeAt(DRAFT_SCHEMA, { canvas: goodCanvas, shapes: [42] })
      )
    ).toBeNull(); // shape is not an object
    expect(
      decodeDraft(
        envelopeAt(DRAFT_SCHEMA, {
          canvas: goodCanvas,
          shapes: [{ id: "s1" }], // no kind
        })
      )
    ).toBeNull();
    expect(
      decodeDraft(
        envelopeAt(DRAFT_SCHEMA, {
          canvas: goodCanvas,
          shapes: [{ id: 7, kind: "rect" }], // non-string id
        })
      )
    ).toBeNull();
    expect(
      decodeDraft(
        envelopeAt(DRAFT_SCHEMA, {
          canvas: goodCanvas,
          shapes: [{ id: "s1", kind: "text" }], // unknown kind (v1 has six)
        })
      )
    ).toBeNull();
  });

  it("accepts every one of the six v1 shape kinds", () => {
    const shapes: Shape[] = [
      {
        id: "s1",
        kind: "rect",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s2",
        kind: "ellipse",
        cx: 0,
        cy: 0,
        rx: 1,
        ry: 1,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s3",
        kind: "line",
        x1: 0,
        y1: 0,
        x2: 1,
        y2: 1,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s4",
        kind: "path",
        d: "M 0 0",
        fillRule: "nonzero",
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s5",
        kind: "polyline",
        points: [[0, 0]],
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
      {
        id: "s6",
        kind: "polygon",
        points: [[0, 0]],
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    ];
    const decoded = decodeDraft(
      encodeDraft({ canvas: { width: 800, height: 600 }, shapes })
    );
    expect(decoded?.doc.shapes).toHaveLength(6);
  });
});

// ---------------------------------------------------------------------------
// The migration chain (§7-S10: "migration chain applied in order — fixture
// envelopes at schema 0 → 1"; unknown/newer discarded; all fail-safe)
// ---------------------------------------------------------------------------

describe("migration chain", () => {
  it("a fixture envelope at schema 0 migrates forward to the current schema", () => {
    // The shipped MIGRATIONS is empty at DRAFT_SCHEMA = 1 — a stored schema-0
    // draft with the SHIPPED chain has no link → discarded (correct: nothing
    // older than v1 exists yet). The fixture chain below proves the mechanism.
    const legacy = { canvas: { width: 1, height: 2 }, shapes: [] };
    expect(decodeDraft(envelopeAt(0, legacy))).toBeNull(); // no link → discard

    const migrations: Record<number, DraftMigration> = {
      // Fixture "schema 0 → 1" link: doubles the canvas width (a visible,
      // assertable transformation — the chain link actually RAN).
      0: (doc) => {
        const legacyDoc = doc as EditorDocument;
        return {
          ...legacyDoc,
          canvas: { width: legacyDoc.canvas.width * 2, height: legacyDoc.canvas.height },
        };
      },
    };
    const decoded = decodeDraft(envelopeAt(0, legacy), migrations);
    expect(decoded).not.toBeNull();
    expect(decoded?.doc).toEqual({ canvas: { width: 2, height: 2 }, shapes: [] });
  });

  it("the chain is applied IN ORDER across multiple steps (fixture target schema 2)", () => {
    const order: number[] = [];
    const migrations: Record<number, DraftMigration> = {
      0: (doc) => {
        order.push(0);
        return { ...(doc as EditorDocument), step: "a" } as unknown as EditorDocument;
      },
      1: (doc) => {
        order.push(1);
        return { ...(doc as EditorDocument), step: "b" } as unknown as EditorDocument;
      },
    };
    const result = applyMigrationChain(
      0,
      { canvas: { width: 800, height: 600 }, shapes: [] },
      migrations,
      2
    );
    expect(order).toEqual([0, 1]); // each link fires exactly once, in sequence
    expect(result).toMatchObject({ step: "b" });
  });

  it("a chain GAP (missing link) → null (discard, never throw)", () => {
    const migrations: Record<number, DraftMigration> = {
      1: (doc) => doc as EditorDocument, // link 0 is MISSING
    };
    expect(
      applyMigrationChain(0, { canvas: { width: 1, height: 1 }, shapes: [] }, migrations, 2)
    ).toBeNull();
    // …and through decodeDraft (schema 0, shipped empty chain):
    expect(decodeDraft(envelopeAt(0, { canvas: { width: 1, height: 1 }, shapes: [] }))).toBeNull();
  });

  it("a THROWING migration → null (fail-safe — nothing throws at the app)", () => {
    const migrations: Record<number, DraftMigration> = {
      0: () => {
        throw new Error("migration exploded");
      },
    };
    expect(() =>
      applyMigrationChain(0, {}, migrations, 1)
    ).not.toThrow();
    expect(applyMigrationChain(0, {}, migrations, 1)).toBeNull();
    expect(() => decodeDraft(envelopeAt(0, {}), migrations)).not.toThrow();
    expect(decodeDraft(envelopeAt(0, {}), migrations)).toBeNull();
  });

  it("a migration whose OUTPUT is garbage → decode discards it (structural check runs after the chain)", () => {
    const migrations: Record<number, DraftMigration> = {
      0: () => ({ canvas: "oops" }) as unknown as EditorDocument,
    };
    expect(decodeDraft(envelopeAt(0, sampleDoc()), migrations)).toBeNull();
  });

  it("schema already AT the target → no migration applied, doc passes through", () => {
    let called = false;
    const migrations: Record<number, DraftMigration> = {
      0: (doc) => {
        called = true;
        return doc as EditorDocument;
      },
    };
    const result = applyMigrationChain(
      1,
      { canvas: { width: 5, height: 5 }, shapes: [] },
      migrations,
      1
    );
    expect(called).toBe(false);
    expect(result).toEqual({ canvas: { width: 5, height: 5 }, shapes: [] });
  });
});
