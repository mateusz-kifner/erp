// Draft persistence — the versioned localStorage envelope (step 6.8, stage
// S10; design: docs/svg-editor-plan.md §2.1.4, adjudication §10 entry 16(b)).
//
// PURE core module: zero React, zero DOM, zero SVG.js — the envelope
// encode/decode/migration chain is plain data in / plain data out, so the
// whole schema-evolution burden is unit-testable offline (node env). The
// browser-API side (localStorage access, the debounced writer, the
// client-only restore effect) lives in the UI layer
// (src/ui/draft-persistence.ts — PC33 moved it in from apps/web) — the core
// keeps its zero-DOM purity (§2.1.4: "the core package keeps its
// zero-DOM purity; only the pure encode/decode/migrate live in the core").
//
// WHAT IS STORED (adjudicated): the MODEL JSON (JSON.stringify(document)),
// NOT SVG text — lossless (session ids, Matrix6 arrays, path `d` verbatim),
// no re-parse on restore, and the parser's skip-list can never eat a draft.
//
// SCHEMA EVOLUTION (§2.1.4 + risk §8.12):
//   - single storage key; the schema version lives INSIDE the envelope so
//     migrations are code, not re-keying — the key never re-versiones.
//   - envelope: { schema: number; doc: EditorDocument; savedAt: number }.
//   - MIGRATIONS is a chain keyed by the schema a stored envelope was
//     written AT (each entry migrates schema N → N+1); decode applies each
//     migration until schema === DRAFT_SCHEMA. The chain is EMPTY at
//     DRAFT_SCHEMA = 1 (the first version — nothing older exists); the
//     mechanism + its tests land now so a future schema bump is a migration
//     entry, never a re-key.
//   - FAIL-SAFE, recorded rule: unknown or NEWER schema → discard (null) —
//     a draft from a future app version must never crash or corrupt the
//     current one. Corrupt JSON → discard silently. A migration that throws
//     → discard (same fail-safe). A post-migration document that fails the
//     light structural check → discard (garbage must never reach
//     commands.reset()). Every discard path returns null; NOTHING here
//     throws at the app.

import type { EditorDocument, Shape } from "./model";
import { normalizeCanvasBackground } from "./model";

// ---------------------------------------------------------------------------
// The envelope contract (§2.1.4 — plan literals)
// ---------------------------------------------------------------------------

/** The single storage key — §2.1.4 plan-literal; never re-versioned. */
export const DRAFT_STORAGE_KEY = "bluevoid.svg-editor:draft:v1";

/** The schema version envelopes are written at — DRAFT_SCHEMA = 1 at P2. */
export const DRAFT_SCHEMA = 1;

/** The stored envelope shape (§2.1.4: `{ schema, doc, savedAt }`). */
export interface DraftEnvelope {
  schema: number;
  doc: EditorDocument;
  /** Epoch ms at write time — informational; decode returns `{ doc }` per the plan's signature. */
  savedAt: number;
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/**
 * Serialize a document into the versioned draft envelope string.
 * `savedAt` is injectable for deterministic tests (default: Date.now()).
 */
export function encodeDraft(
  doc: EditorDocument,
  savedAt: number = Date.now()
): string {
  const envelope: DraftEnvelope = { schema: DRAFT_SCHEMA, doc, savedAt };
  return JSON.stringify(envelope);
}

// ---------------------------------------------------------------------------
// The migration chain (§2.1.4 — keyed by the STORED schema, N → N+1)
// ---------------------------------------------------------------------------

/** One chain link: upgrades a stored document of schema N to schema N+1. */
export type DraftMigration = (doc: unknown) => EditorDocument;

/**
 * The migration chain. EMPTY at DRAFT_SCHEMA = 1 — the first shipped
 * version has nothing older to migrate FROM. When the model changes, this
 * gains `{ [n]: migrateFromNToN1 }` entries; the key never changes.
 */
export const MIGRATIONS: Readonly<Record<number, DraftMigration>> = {};

/**
 * Apply the migration chain step by step from `schema` up to `targetSchema`.
 * Returns null (discard) when a link is MISSING (a gap in the chain — an
 * unknown older schema) or when a migration THROWS (fail-safe, §2.1.4:
 * nothing throws at the app). Exported as a pure function so the chain's
 * ORDER is testable with fixture migrations beyond the shipped constants
 * (§7-S10 core tests: "migration chain applied in order").
 */
export function applyMigrationChain(
  schema: number,
  doc: unknown,
  migrations: Readonly<Record<number, DraftMigration>>,
  targetSchema: number
): EditorDocument | null {
  let current = doc;
  let s = schema;
  while (s < targetSchema) {
    const migrate = migrations[s];
    if (migrate === undefined) return null; // chain gap → discard
    try {
      current = migrate(current);
    } catch {
      return null; // a throwing migration is a corrupt draft → discard
    }
    s += 1;
  }
  return current as EditorDocument;
}

// ---------------------------------------------------------------------------
// Decoding (fail-safe: every rejection path returns null, never throws)
// ---------------------------------------------------------------------------

/** The six v1 shape kinds (§3.3) — the draft validator's kind whitelist. */
const KNOWN_SHAPE_KINDS: ReadonlySet<string> = new Set([
  "rect",
  "ellipse",
  "line",
  "path",
  "polyline",
  "polygon",
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * LIGHT structural check (recorded S10 judgment — the plan names corrupt
 * JSON + unknown/newer schema as the discard triggers; this guard is the
 * fail-safe's other half: a structurally valid envelope carrying garbage
 * `doc` must never reach commands.reset()). Scope is deliberately light —
 * canvas dimensions + shape id/kind shape — not a full model validator.
 */
function isEditorDocument(value: unknown): value is EditorDocument {
  if (typeof value !== "object" || value === null) return false;
  const doc = value as Partial<EditorDocument>;
  if (typeof doc.canvas !== "object" || doc.canvas === null) return false;
  if (
    !isFiniteNumber(doc.canvas.width) ||
    !isFiniteNumber(doc.canvas.height)
  ) {
    return false;
  }
  if (!Array.isArray(doc.shapes)) return false;
  for (const shape of doc.shapes as readonly unknown[]) {
    if (typeof shape !== "object" || shape === null) return false;
    const candidate = shape as Partial<Shape>;
    if (typeof candidate.id !== "string") return false;
    if (
      typeof candidate.kind !== "string" ||
      !KNOWN_SHAPE_KINDS.has(candidate.kind)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Normalize a decoded document's canvas background to the 6.14f union. This
 * is the ≤6.14a backward-compat seam: those drafts stored a PLAIN COLOR
 * STRING, which `normalizeCanvasBackground` lifts to `{ kind: "color" }`
 * (garbage → null). A document without the key is returned untouched (absent
 * ≡ null ≡ no-fill; we never invent the key), and an already-null background
 * keeps its reference. Runs once per restore, so the reconstruction cost is
 * irrelevant.
 */
function normalizeDocumentBackground(doc: EditorDocument): EditorDocument {
  if (!("background" in doc.canvas)) return doc;
  const normalized = normalizeCanvasBackground(doc.canvas.background);
  if (normalized === null && doc.canvas.background === null) return doc;
  return { ...doc, canvas: { ...doc.canvas, background: normalized } };
}

/**
 * Decode a stored draft string (§2.1.4 signature: `{ doc } | null`).
 *
 * `raw === null` (nothing stored), corrupt JSON, a non-envelope value, a
 * NEWER or UNKNOWN schema, a missing/throwing migration link, or a
 * post-migration document that fails the structural check ALL discard to
 * null — the caller simply starts from the default document.
 *
 * `migrations` is injectable (default: the shipped MIGRATIONS chain) so the
 * chain mechanism is testable with fixture envelopes at older schemas
 * (§7-S10: "fixture envelopes at schema 0 → 1").
 */
export function decodeDraft(
  raw: string | null,
  migrations: Readonly<Record<number, DraftMigration>> = MIGRATIONS
): { doc: EditorDocument } | null {
  if (raw === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // corrupt JSON → discard silently (§2.1.4)
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const { schema, doc } = parsed as Partial<DraftEnvelope>;
  if (typeof schema !== "number" || !Number.isInteger(schema) || schema < 0) {
    return null; // corrupt envelope
  }
  if (!("doc" in parsed)) return null; // corrupt envelope

  if (schema > DRAFT_SCHEMA) return null; // NEWER schema → discard (recorded rule)

  const migrated = applyMigrationChain(
    schema,
    doc,
    migrations,
    DRAFT_SCHEMA
  );
  if (migrated === null) return null; // chain gap / throwing migration → discard
  if (!isEditorDocument(migrated)) return null; // garbage doc → discard

  // 6.14f boundary seam: lift a ≤6.14a plain-string background to the union
  // (and discard garbage) so no legacy shape reaches the renderer/serializer.
  return { doc: normalizeDocumentBackground(migrated) };
}
