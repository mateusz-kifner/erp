# Oracles — PC34 findings summary

> Committed record for **PC34** (TODO.oracles.md): `@tanstack/oracles` setup, the
> `oracles-explore` full-repository scan, the first real oracle
> (`svg-document-round-trip`), an `oracle-gaps` scan per task line of
> TODO.migration.md + TODO.cleanup.md, and every finding. Unattended run —
> the operator was asleep; every judgment call is recorded here and in the
> commit message. Nothing below blocks on a question.

This file is the single committed findings summary. There is deliberately
**no `oracles-feedback.md`** (no developer consent to keep one). Milestone /
progress notes fold into the sections below.

---

## 1. Scope and the unattended bar

PC34 asks for: setup `@tanstack/oracles`; download and follow the
`oracles-explore` skill to scan the whole repository; build at least one real
oracle; run an oracle-style scan per task line of TODO.migration.md and
TODO.cleanup.md; compile a summary of ALL findings (this file + the PC34
parenthetical); commit + push.

The skill's interactive gates (law approval, bug confirmation) map to this
run's established bar (TODO.oracles.md PC34):

- **A law is adopted only where a documented authority states it** —
  README / JSDoc / tests / golden values / plan-doc comments / commit messages.
  Production *output* is evidence, never authority.
- **Bug fixes only where a documented authority is violated AND a probe proves
  it** — oracle-first, smallest fix. No authority → record as a design
  question, never fix.
- **Legacy `src/` is FROZEN** — never touched.
- **Probes live outside the repo** (`/tmp/opencode/oracles-pc34.DbWp31`); the
  oracle file(s) + this summary are the only repo artifacts besides the TODO
  line.
- **The pnpm `minimumReleaseAge` floor (10080 min) is never touched** — no
  floor edit, no exclude-list edit (see §2).

**Outcome: zero production fixes.** Every probed failure class turned out to
be documented behavior, non-editor-constructible, or a design question. The
two fixes made are both **oracle-side** (the take-back contract and a NaN
grammar flaw — §3.5, §3.6), never production code.

---

## 2. Setup — versions and why

| package | version | why |
|---|---|---|
| `@tanstack/oracles` | **0.0.7** | `@latest` (0.0.11) is younger than the 7-day `minimumReleaseAge` floor (10080 min). 0.0.7 was published 2026-12-11 and satisfies the floor. 0.0.8 / 0.0.9 are also too young. Installed into `packages/svg-editor` devDependencies. |
| `fast-check` | **4.11.1** | the version `@tanstack/oracles@0.0.7` resolves against; pinned to match. |

- The floor and its `minimumReleaseAgeExclude` list were **not touched** (PC34
  rule; 6.10b). The frozen lockfile stayed green through install.
- `@tanstack/oracles` ships a `skills` build-script that wants approval; it was
  **not approved** (harmless, not needed for the oracle or `oracle-gaps`).
- `oracle-gaps` is run **from `packages/svg-editor`** with `--package .`
  (the bin is not in the repo-root `.bin`; a root-level `pnpm exec` fails with
  `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` — run1, §4.3).

---

## 3. The oracle — `svg-document-round-trip`

**File:** `packages/svg-editor/src/round-trip.oracle.property.test.ts`
(picked up by the package's existing vitest `include`; no config change).
**Owns:** `src/serialize.ts`, `src/parse.ts`.
**Shape:** 23 tests — generated property (40 runs, `fixedSeeds: [1]`),
7 fixed histories, 4 calibrations. jsdom `DOMParser` injected via
`createRequire` (the package deliberately ships no `@types/jsdom`).

### 3.1 The law (verbatim from the file)

> For every editor document D in the round-trip domain — 0–6 shapes of the six
> supported kinds, ids canonical or arbitrary strings, finite coordinates
> (|components| ≤ 1e300, no rounding ties), non-negative extents/radii/
> stroke-widths, opacities in [0,1], paints null or trimmed control-free
> strings, path data that is valid SVG path syntax without control whitespace,
> canvas finite ≥ 0, no background: `serializeDocument(D)` yields a
> well-formed plain-SVG string S1; `parseSvgDocument(S1)` succeeds, skipping
> nothing, and yields a document E such that (a) ids are canonical s1..sN in
> document order; (b) every serialized number equals D's rounded to 3 decimals
> (half-up; -0 normalized to 0); (c) path `d` and paints are byte-identical;
> (d) identity transforms and opacity-1 attributes (omitted per §4.1) come back
> as identity/1; (e) z-order and canvas survive; and `serializeDocument(E) ===
> S1` exactly. A shapeless document (0 shapes) is rejected with `SvgParseError`.

**Authority** (the file's `authority` field): `docs/svg-editor-plan.md` §4.1
(plain-SVG output; 3-decimal rounding as the ONLY normalization; omit-the-
default) + §4.2 (full import fidelity for the supported subset; counted skips)
+ the S12 closeout's §4.2 round-trip wording; `round-trip.test.ts`'s pinned
three-point contract (string stability, rounding-aware semantic equality, `d`
identity); the recorded headers of `serialize.ts` / `parse.ts` / `model.ts` /
`commands.ts` / `persistence.ts`; `PropertiesPanel.tsx` (clamps);
`select-tool.ts:200` + `geometry.ts:217-232` (non-negative extents).

**Limits** (the file's `limits` field — the seven stated exclusions): DQ-0
background one-way seam; DQ-1 control-whitespace char-ref smuggling; DQ-2 fmt
magnitude overflow; rounding ties (no authority states the direction); values
the editor cannot construct (governed by the parser's documented
skip/clamp/fallback rules, probed and recorded here); tampered drafts beyond
the light validator; the model predicts the imported DOCUMENT + string self-
consistency, not the serializer's byte layout (fixture pins own that); the
generated `d` branch emits only M/L/H/V/l + optional Z on a 3-decimal grid
(corner forms are grammar constants).

### 3.2 The model is independent (ORC-002)

The model imports **no production code** for its expected values: the identity
matrix (`[1,0,0,1,0,0]`) and the opacity default (1, from the Style JSDoc
"0–1, default 1") are hardcoded; `round3` is `Math.round(v*1000)/1000 + 0`
(the `+ 0` normalizes `-0` to `+0`, because production `fmt` emits
`String(-0) === "0"` and `differs()` would otherwise count `-0` against `0`).

### 3.3 The domain carries an authority per bound

Every generated bound cites a documented authority inline (e.g. canvas
`CANVAS_MIN/MAX`; non-negative extents from `geometry.ts:217-232` +
`select-tool.ts:200`; opacity `[0,1]` from the Style JSDoc + the PropertiesPanel
clamps; ids canonical-or-arbitrary from the id factory + `persistence.ts`'s
light validator which checks `typeof id === "string"` and nothing else, so any
string id — including non-ASCII — is in the domain).

### 3.4 Fixed histories + calibrations

7 fixed histories pin the deterministic corners the generated space may miss
(empty document; all six kinds in z-order; path command soup — case and commas
verbatim; near-identity transform residue; etc.). 4 calibrations prove the law
is *falsifiable* (LOSS / COMPLETENESS / STABILITY / REJECTION) — each injects a
deliberate break and asserts the oracle catches it.

### 3.5 Oracle-side fix #1 — the take-back contract (run2)

`oracle-gaps` run2 failed to **load** the oracle file:

> fixed history 1 ("all six kinds in z-order") is a history the arbitrary
> cannot take back (its `canShrinkWithoutContext` is false) …

fast-check requires every `.map` in a grammar to carry an **unmapper** so fixed
histories shrink like generated ones; a `.map` without one takes no value back.
Verified against the `fast-check@4.11.1` source and probed (`probe-takeback.ts`,
`probe-pathd.ts`), then fixed:

- every `.map` now carries an unmapper (opacity percent, `rgb`, `rgba`,
  `shapeId s${n}`, `pathCoord`, generated `pathD`);
- the 3 corner `d` strings are pinned as grammar constants
  (`PATH_D_CORNER_FORMS` via `fc.constantFrom`, which takes primitives back);
- `buildPathD` / `unmapPathD` are an exact inverse (probed: 0 round-trip
  failures over a coordinate/segment sweep);
- `shapes` array `minLength: 0` (the empty document is IN the generated
  language — the model already predicts its `SvgParseError` rejection, and a
  fixed history pins it);
- the id string branch widened to `fc.string({ unit: "grapheme" })` — the
  default is **ASCII** and rejects the `"ünïcøde"` corner (probed); the
  validator accepts any string id, so full Unicode is the faithful domain;
- paints `"blue"` and `"#00ff00"` added to the `constantFrom` enumeration
  (probed not take-back-able before).

### 3.6 Oracle-side fix #2 — the NaN grammar flaw (run3 → run4)

run3's baseline **failed** on a seed-dependent counterexample:

> `{"canvas":{"width":0,"height":0},"shapes":[{"id":"","kind":"polygon",
> "points":[[0,NaN]],…}]}` violated at checkpoint "parse-succeeded".

Root cause (probed — `probe-nan.ts`): fast-check's **constrained** `fc.double`
still emits `NaN` (~0.13 % of samples) because `NaN` is unordered and slips past
the `min`/`max` bounds, and the rounding-tie filter (`isRoundingTie(NaN)` is
`false`) lets it through. A `NaN` coordinate serializes to the literal `"NaN"`,
which `parsePointsValue` rejects — so the law "violated" on a value that is
**not in the domain** (the statement says *finite* coordinates). The standalone
vitest run passed only because its random seed differed; the flaw was
seed-dependent.

Fix: `noNaN: true` on both `fc.double` calls (`magnitudeSafe` + the opacity
branch). Probed: `noNaN: true` eliminates NaN while bounds hold (±Infinity is
never emitted, so no `noDefaultInfinity` is needed); 200 000/200 000 samples
finite and in-bounds. Every other float source (`canvasSize` → `fc.integer` +
`nonNegative`) is already NaN-free. **This is an oracle-side fix only** — it
corrects the grammar to match the stated domain; production is untouched.

---

## 4. Results

### 4.1 Vitest

| suite | result |
|---|---|
| oracle file alone | **23 / 23 passed**, exit 0 |
| full `packages/svg-editor` suite | **30 files / 786 tests passed**, exit 0 (baseline 29 / 763 + the oracle's 1 / 23) |

### 4.2 `oracle-gaps` run4 — AUTHORITATIVE

```
oracle-gaps: summary: 675 mutants, 377 killed, 298 gaps, 0 unowned (warnings).
2 source files, 1 oracle files, 29 ordinary test files, 0 authored mutants,
seed 20261226, pool threads.
oracle-gaps: baseline all 1 oracle file pass   (round-trip.oracle: 23 tests)
oracle-gaps: done completed, 298 gaps
```

- **377 / 675 mutants killed (55.9 %)**, **298 gaps (44.1 %)**, **0 unowned**.
- Baseline **all pass** — no blocked mutants, so every mutant is judged.
- Seed 20261226 (the seed that exposed the NaN flaw — now fixed).

### 4.3 The run progression (each run surfaced a real issue — prove-it-works)

| run | state | result |
|---|---|---|
| run1 | invoked from the repo root (bin not in root `.bin`) | `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`, 4 lines |
| run2 | oracle file **failed to load** (take-back contract, §3.5) | 0 killed / **675 gaps** (provisional, all blocked) |
| run3 | oracle loads (23/23 standalone) but **NaN counterexample** fails the baseline (§3.6) | 377 killed / 298 gaps (provisional, 7 blocked) |
| run4 | NaN fixed, baseline all pass | **377 killed / 298 gaps / 0 unowned (authoritative)** |

run3 → run4: the 7 mutants "blocked by the failing law" are now judged (all as
`unreached` gaps), so the totals are identical but **real** — the NaN fix
removed a false-violation blocker without changing coverage.

---

## 5. Gap analysis — the 298 gaps, worst-first

Gaps are **reported with reasons, not closed.** Closing a gap needs a full
`oracle-gaps` check (without `--only` / `--gaps-of`) that drives it to zero;
that is a future effort, not PC34's. Every gap cluster maps to a **recorded
limit or an out-of-scope surface**, not a production bug and not a missing
grammar dimension — so **no design-grammar card trigger fired** (see §5.5).

Split: **serialize.ts = 37 gaps**, **parse.ts = 261 gaps**.

### 5.1 DQ-0 — the background one-way seam (serialize.ts, ~22 gaps)

All of `serializeBackground` (≈20) + the `serializeDocument` background
argument (2) are `unreached` / `branch-never-taken` / `crashed`. The grammar
**intentionally excludes** the background: serialize EMITS it (the 6.14f
decision — "dropping it from the download would make the file lie") but parse
never reconstructs it (recorded in `model.ts` / `serialize.ts`). A
background-carrying document cannot satisfy the round-trip law by construction,
so the background serialization code is unreachable from the in-domain
documents. **Recorded as DQ-0** (§6.3), not a bug.

### 5.2 fmtTransform / fmtStyle — identity & opacity-1 omission (serialize.ts, ~15 gaps)

`fmtTransform` (10) and `fmtStyle` (5) gaps are `not-judged` /
`not-distinguished` / `crashed` on the identity-matrix and opacity-1 checks
(`parts[0] === "1" && …`, `fmt(style.fillOpacity) !== "1"`). The law treats
**"omit the identity transform / opacity-1"** and **"emit it explicitly"** as
equivalent outcomes (limit 6: the model predicts the imported DOCUMENT + string
self-consistency, *not* the serializer's byte layout — the fixture pins in
`round-trip.test.ts` own the byte layout). A mutant that flips an omission
check produces law-equivalent output the round-trip law cannot distinguish, by
design. Not a bug.

### 5.3 buildTransformFunction — non-matrix transforms (parse.ts, ~60 gaps)

The `translate` / `scale` / `rotate` / `skewX` / `skewY` / `matrix` argument
guards (parse.ts L290–336) are almost entirely `unreached`. **serialize emits
only `matrix(...)`** (`fmtTransform`), so these branches are *structurally
unreachable* from the round-trip domain — they handle SVGs the editor did not
write (the import surface). The oracle correctly cannot reach them; closing them
needs an import-surface oracle (§9.5), not a grammar change.

### 5.4 Defensive / null / error paths + the import surface (parse.ts, ~200 gaps)

The remainder is `parseSvgDocument` error handling, `recordSkip`, `walkChildren`
clip/mask refs, `parseInlineStyle` (`!important`, empty decls),
`parseNumberList` / `parsePointsValue` guard branches, `resolveCanvas` viewBox,
`parseSizeAttribute` negatives, and the `null`/`undefined` fallback returns —
inputs a **well-formed serialize output never contains**. These belong to the
import surface (arbitrary SVG), which is covered by `parse.test.ts` (75 tests),
not the round-trip law. Out of scope by design.

### 5.5 No design-grammar card trigger

The oracles-explore skill raises a design-grammar card when ≥3 gaps in one
function indicate the *grammar is missing a dimension* that should be added.
Here every such cluster (§5.1–5.4) maps to a **recorded limit** (DQ-0, limit 6,
the serialize output shape) or an **out-of-scope surface** (the import surface).
The grammar is complete for the round-trip law's domain; the gaps are scope
limits, not missing dimensions. No card fired.

---

## 6. Findings — design questions (worst-first)

Zero production fixes were made. Each finding below is a **design question**
recorded for the operator, with the authority analysis and the probe evidence.

### 6.1 DQ-1 — control-whitespace char-ref smuggling breaks byte-identity

**Probed (`probe-dq.ts`, `probe2-charrefs.ts`, `probe4-appflow-charrefs.ts`).**
`escapeAttr` escapes only `& < > "` — not control whitespace. A paint carrying
a literal tab/newline/CR serializes verbatim, but XML attribute-value
normalization turns it into a space on re-import:

| model paint | serialized | parsed back | byte-identical |
|---|---|---|---|
| `"a\tb"` | literal tab | `"a b"` | **false** |
| `"a\nb"` | literal newline | `"a b"` | **false** |
| `"a\rb"` | literal CR | `"a b"` | **false** |

And a hand-authored SVG carrying `fill="a&#9;b"` parses to a **literal tab** in
the model (`"a\tb"`) — a char-ref is a path by which control characters enter
the model from a crafted import, after which the value can never survive a
re-export→re-import cycle. The grammar therefore excludes control whitespace
("trimmed control-free strings").

**Why a design question, not a fix:** no documented authority states that
paints/`d` with control characters must round-trip byte-identically, nor how the
serializer should handle them (escape as `&#9;`? reject? document?). The UI
never produces control characters in paints (color pickers emit hex/named
colors). The impact is bounded (byte-identity / domain concern; `escapeAttr`
still prevents structural injection). Recorded — **operator decision: escape,
reject, or accept.**

### 6.2 DQ-2 — fmt magnitude overflow emits the literal "Infinity"

**Probed (`probe-dq.ts`).** `fmt(v) = String(Math.round(v*1000)/1000)`. For
`|v|·1000 > Number.MAX_VALUE` (≈1.8e305) the rounding overflows:

| coordinate | fmt emits "Infinity"? | parse outcome |
|---|---|---|
| `1e305` | no (emits `1e+305`) | round-trips |
| `1e306` | **yes** | `SvgParseError: no supported shapes found` |
| `1e307` | **yes** | `SvgParseError` |
| `Number.MAX_VALUE` | **yes** | `SvgParseError` |

The grammar's `magnitudeSafe` cap is **1e300** (1e300·1000 = 1e303, safely
below MAX_VALUE ≈1.8e308) — provably inside the safe region (sanity-probed:
1e300, 1.5, −2.25, 0 all round-trip). The overflow is **not
editor-constructible** (the UI clamps coordinates); it is reachable only by
importing an SVG with a pathological finite number (`NUMBER_RE` accepts
exponent form, so the parser reads `1e306`).

**Why a design question, not a fix:** no authority states how the serializer
should handle overflow (clamp? reject? emit `Infinity`?). The serializer does
exactly what §4.1 documents (round to 3 decimals). Recorded — **operator
decision: clamp, reject, or document.**

### 6.3 DQ-0 — the background one-way seam

Not a bug — a **recorded decision** (6.14f): export EMITS the canvas background
("the file would lie" without it), parse never reconstructs it. Listed for
completeness because it is the largest single gap cluster (§5.1) and because the
round-trip law excludes the background by construction. **Operator decision
(only if desired): make parse reconstruct the background to close the seam** —
a feature, not a fix.

### 6.4 Rounding ties — excluded, no authority

A rounding tie (`v×1000` exactly `.5`) has no documented tie direction (§4.1
says "rounded to 3 decimals", silent on ties). The grammar excludes tie inputs
so the law claims only documented behavior. Recorded; not a question so much as
a stated limit.

### 6.5 The NaN grammar flaw — oracle-side, FIXED

§3.6. An oracle-side discovery (the grammar emitted an out-of-domain value),
fixed with `noNaN: true`. Production untouched. Listed here so the progression
(§4.3) is auditable.

---

## 7. Probe table (all outside the repo)

| probe | proved |
|---|---|
| `probe1-roundtrip-basics.ts` | serialize→parse→serialize basics; the §4.1 normalization on real documents |
| `probe2-charrefs.ts` | char-ref control whitespace reaches the model and breaks byte-identity (DQ-1) |
| `probe3-debug-q3e.ts` | debug of a grammar-domain question (exponent-form magnitudes) |
| `probe4-appflow-charrefs.ts` | the app-flow char-ref path (DQ-1 smuggling) |
| `probe5-paint-spaces.ts` | internal/leading/trailing spaces in paints (trim semantics, parse.ts:441) |
| `probe-takeback.ts` | `fc.string` is ASCII by default; paints/`pathD`/corner take-back (the §3.5 fixes) |
| `probe-pathd.ts` | corner + generated `d` strings are all valid `parsePath` data (0 failures) |
| `probe-nan.ts` | constrained `fc.double` emits NaN (~0.13 %), `noNaN: true` fixes it (§3.6) |
| `probe-dq.ts` | DQ-1 (control-whitespace byte-identity) + DQ-2 (fmt overflow → "Infinity") re-verified fresh |

Domain soundness verified along the way: `NUMBER_RE` accepts exponent form (so
1e300 round-trips); `parseSizeAttribute` accepts `0`, rejects `< 0` (canvas 0
round-trips); all corner + generated `d` strings are valid `parsePath` data.

---

## 8. Per-task oracle scan coverage

Every line of TODO.migration.md and TODO.cleanup.md, scanned for oracle /
property-testing surface. **Status key:** `built` = oracle built this run;
`proposed` = future oracle recorded (§9); `covered` = existing tests already
own the surface; `n/a` = no pure-logic law surface (UI / config / asset / one-off
fix). The svg-editor core's 763 existing tests (now 786) and apps/web's 99 are
the `covered` baseline.

### 8.1 TODO.migration.md

| task | oracle-scan finding | status |
|---|---|---|
| Prep — rebrand; placeholder logo | manifest/asset work, no logic | n/a |
| Step 1 — workspace; scaffold; packages; root scripts; end state | config/scaffold | n/a |
| Step 2 — Better Auth; tRPC v11; Drizzle; ~37 pages; server logic; i18n; no-WS; end state | integration/port; the one pure-logic surface is `simpleSearch`'s column guard (see Step 2 note below) | covered / proposed |
| Step 3 — packages/ui; no-overwrite; acceptance; test-pages; 316 component tests; heavy deps | UI components, covered by 316 component tests | covered |
| Step 4 — WS design; replace prodServer; live text chat | **chat limiter / queue / registry** are pure logic with recorded semantics | **proposed** (§9.1–9.3) |
| Step 5 — PWA scope; manifest/icons; notification.ogg | config/asset; 4 unit tests | covered / n/a |
| 6.1 seed script | data script | n/a |
| 6.2 demo mode | env flag | n/a |
| 6.3 / 6.4 email plan + 15 stages | large; `attachmentHref` fixed in PC27; mostly integration; 1593+ tests | covered |
| 6.5 shadcn sweep | UI | n/a |
| 6.6 welcome tour | UI | n/a |
| 6.7 verification pass | QA | n/a |
| **6.8 SVG editor program** | **serialize/parse round-trip** | **built** (§3) |
| 6.8 (geometry/model/path/commands/persistence) | pure logic, 763 existing tests; future oracle proposals possible (geometry normalization, path parsing) | covered / proposed |
| 6.9 keyboard shortcuts | pure handlers, `shortcuts.test.ts` (35); a typing-guard oracle is possible | covered / proposed |
| 6.10 script ergonomics + minimumReleaseAge | config — **this run honored the 10080 floor** (§2) | n/a |
| 6.11 auth base URL (LAN) | config/env | n/a |
| 6.12 crash fix (session degrade) | integration | n/a |
| 6.13 color picker (open here, done in cleanup) | UI (hue slider) | n/a |
| 6.14 viewport revision (open here, done in cleanup) | svg-editor UI + 6.14f background (→ DQ-0); serialize side covered by the oracle | built / n/a |

> **Step 2 note — `simpleSearch` column guards (PC10/PC26):**
> `packages/trpc/src/procedures.ts` drops sort/filter keys whose column is not
> on the table (sort path L251–271, filter path L235–248, both with detailed
> PC10/PC26 comments). Verified present. A future oracle could pin "for any
> subset of sort/filter keys, only existing columns are used; no invalid SQL /
> 500" — but it needs a DB/drizzle, so it is integration-level (§9.4).

### 8.2 TODO.cleanup.md

| task | oracle-scan finding | status |
|---|---|---|
| error fixing — left-panel icon; chat new-user; demo login | UI/chat/demo one-offs, covered | covered / n/a |
| 6.13 color picker | UI | n/a |
| 6.14 + 6.14a–f viewport revision | svg-editor UI; 6.14f background → DQ-0; serialize side covered by the oracle | built / n/a |
| steal favicon/logo | asset | n/a |
| PC1–PC9 (layout, landing, signin, auth pages, dashboard, task list/detail, expense list/detail) | targeted UI/logic papercut fixes, each verified live; existing tests cover | covered |
| PC10 customer list | **`simpleSearch` sort-path guard** (fixed here) | covered / proposed (§9.4) |
| PC11–PC27 (customer/order/product/user detail, chat, barcode, settings, email) | targeted fixes (clear-semantics, toasts, CommandList, attachmentHref, …), verified live; existing tests cover | covered |
| PC26 settings dev pages | **`simpleSearch` filter-path guard** (fixed here) | covered / proposed (§9.4) |
| PC28 SVG editor papercuts | line-stroke + re-center fixes, pinned by draw-tools/SvgCanvas tests; the round-trip oracle complements | built / covered |
| PC29 carryover sweep | theme-init / a11y / overflow cluster — UI/shell | n/a |
| PC31 legacy/dead-file cleanup | `scripts/dead-files.mjs` lever (build-the-lever); no oracle surface | n/a |
| PC32 rename TODO.md | file move | n/a |
| **PC33 move svg-editor to packages/** | the package the oracle lives in; gate baselines reset here (763/99/886/0-13) | n/a |
| **PC34 (this task)** | **the oracle + this summary** | **built** |

---

## 9. Future oracle proposals (report, stop — none built this run)

Per the unattended bar, these are recorded, not built. Each has a documented
authority for its law.

### 9.1 `features/chat/src/limiter.ts` — token-bucket laws

Authority: the module JSDoc + `docs/step4-ws-design.md` §5.5 / decision #8
("a fresh bucket starts FULL → burst 10 = 10 immediate sends; refill is
continuous, 1 token per 2 s = 30/min sustained"; "`allow()` is synchronous with
an injectable clock — pure logic"). Proposed laws: after N ≤ capacity back-to-back
`allow()` at one instant all succeed and the (N+1)th fails; a failed `allow`
consumes nothing; waiting T ms refills `min(capacity, floor(T·refillPerMs))`
tokens; tokens never exceed capacity. Already unit-tested
(`limiter.test.ts`); a property oracle would cover the whole clock space.

### 9.2 `features/chat/src/queue.ts` — async push-queue laws

Authority: the module JSDoc "recorded decisions" + design §5.3 / §4. Proposed
laws: events pushed before the first `next()` are buffered and delivered FIFO;
`close()` completes a pending `next()` (done) and later `next()` calls resolve
done immediately; pushes after `close()` are dropped; single-consumer by
construction. Pure module, unit-tested (`queue.test.ts`).

### 9.3 `features/chat/src/registry.ts` — fan-out presence laws

Authority: the module JSDoc "recorded decisions" + design §5.3 / §4 / #6.
Proposed laws: a user is online while ≥1 registration exists; the FIRST
registration fires an online transition, the LAST an offline one; presence is
delivered to contacts only, **self excluded** (§5.3 privacy filter); publish is
best-effort (a throwing dependency is logged, never thrown); zero live
subscribers → no DB read (fast path). Hub logic is DI'd and unit-tested against
fakes (`registry.test.ts`).

### 9.4 `packages/trpc/src/procedures.ts` — simpleSearch column-guard law

Authority: the PC10/PC26 comments in `procedures.ts`. Proposed law: for any
subset of sort/filter keys, only columns present on the table are used; invalid
keys are dropped; an all-invalid search is inert (no WHERE), never invalid SQL /
500. Needs a DB/drizzle → integration-level.

### 9.5 SVG import surface (arbitrary SVG) oracle

The §5.3–5.4 parse.ts gaps (non-matrix transforms, viewBox, clip/mask,
`!important`, defensive paths) are the import surface — SVGs the editor did not
write. A second oracle owning `parse.ts` over a *generated arbitrary-SVG*
domain (independent of serialize's output shape) would drive those gaps; that is
a separate, larger effort than PC34's round-trip law.

---

## 10. Gates measured (PC34)

| gate | baseline (PC33) | PC34 | verdict |
|---|---|---|---|
| `apps/web` typecheck | clean | exit 0 | ✅ |
| `apps/web` tests | 99 (12 files) | 99 (12 files) | ✅ unchanged |
| `packages/svg-editor` suite | 763 (29 files) | **786 (30 files)** | ✅ +the oracle's 23/1 |
| `legacy:typecheck` (root `tsc --noEmit`) | exactly 886 `error TS` | exactly 886 | ✅ unchanged (legacy `src/` frozen) |
| `apps/web` lint | 0 errors / 13 warnings | 0 errors / 13 warnings | ✅ unchanged |
| `packages/svg-editor` biome lint | pre-existing-red: 11 errors + 14 warnings | 11 errors + 14 warnings | ✅ **0 added** (the oracle file is clean alone; it appears 0 times in the package lint) |

Notes: `legacy:typecheck` counts 886 only after stripping ANSI codes
(`sed 's/\x1b\[[0-9;]*m//g' | grep -c "error TS"`); exit 2 is expected (it spans
both trees and includes apps/web files without apps/web's path aliases —
pre-existing). The svg-editor biome red is a recorded pre-existing condition
(PC33 jurisdiction change), **not a gate**; the requirement is that the new file
adds nothing, which holds.

---

## 11. Leaf principles cited

The leaves read for this work (named as required):

- **sequence-verifiable-units** — the work was sequenced into units each proved
  before the next: install → oracle loads → baseline passes → gaps judged. Each
  `oracle-gaps` run (§4.3) verified the previous unit and exposed the next issue.
- **prove-it-works** — no claim without a measurement: every domain bound, every
  design question, and both oracle-side fixes are backed by a probe (§7). The
  NaN flaw was *found by running*, not assumed; the DQ findings were *re-probed
  fresh* (`probe-dq.ts`) before being committed here.
- **build-the-lever** — the reusable levers are the committed oracle file
  (`oracle-gaps`-drivable) and the out-of-repo probe scripts; `scripts/dead-files.mjs`
  (PC31) is the same principle. The oracle is a lever that judges 675 mutants,
  not a one-off assertion.

---

## 12. Operator double-check items

1. **DQ-1 / DQ-2** — escape / reject / document / accept decisions (§6.1, §6.2).
2. **DQ-0** — whether to close the background seam (a feature) (§6.3).
3. **The svg-editor biome pre-existing-red** (11 errors + 14 warnings) — a lint-
   alignment stage candidate (PC33 recorded it); not a PC34 gate.
4. **The oracle file runs in the normal suite** — it was added to the package's
   existing vitest `include` (no separate config), so it runs with every test
   run. Reversible if the operator prefers a gated/separate invocation.
5. **`@tanstack/oracles@0.0.7`** — pinned to the newest mature version under the
   floor; revisit when 0.0.11 matures past 7 days (§2).