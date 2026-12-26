// snapping.ts tests — edge/center + canvas snapping math (stage S2).
// Pure, offline. Proof areas per §7-S2 / §2.1.2:
//   - start/center/end anchor alignment against shape targets
//   - canvas edge + canvas center-line snapping (no targets needed)
//   - tolerance INCLUSIVE at the boundary; caller-converted screen-constant
//     tolerance (SNAP_TOLERANCE_PX / zoom) demonstrated
//   - smallest-offset wins; axis independence (2 guides); zero-delta-with-
//     guide (already aligned); multi-select snapping via the UNION box
//   - the self-snap hazard (caller must exclude the candidate's own box)

import { describe, expect, it } from "vitest";
import { snapDelta, SNAP_TOLERANCE_PX, type Guide } from "./snapping";
import { selectionWorldBox } from "./geometry";
import {
  createDefaultStyle,
  IDENTITY_MATRIX,
  type RectShape,
} from "./model";

const CANVAS = { width: 800, height: 600 };
const TOL = SNAP_TOLERANCE_PX; // zoom 1 → user units == screen px

function rect(id: string, x: number, y: number, w: number, h: number): RectShape {
  return {
    id,
    kind: "rect",
    x,
    y,
    width: w,
    height: h,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

describe("SNAP_TOLERANCE_PX", () => {
  it("is 6 (§2.1.2 — screen-constant; caller divides by zoom)", () => {
    expect(SNAP_TOLERANCE_PX).toBe(6);
  });
});

describe("snapDelta — shape targets", () => {
  it("start-start: dx aligns the candidate's left edge to the target's", () => {
    // candidate x: 100..200; target x: 103..303 → dx = 103 − 100 = 3.
    const r = snapDelta(
      { x: 100, y: 100, width: 100, height: 20 },
      [{ id: "t1", box: { x: 103, y: 300, width: 200, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", pos: 103, targetId: "t1" }]);
  });

  it("center-center: already aligned → ZERO delta WITH a guide", () => {
    // candidate center x = 110; target center x = 110 → dx = 0, guide shown.
    const r = snapDelta(
      { x: 100, y: 100, width: 20, height: 20 },
      [{ id: "t1", box: { x: 105, y: 300, width: 10, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", pos: 110, targetId: "t1" }]);
  });

  it("end-end: dx aligns the candidate's right edge to the target's", () => {
    // candidate x end = 120; target x end = 44 + 80 = 124 → dx = 4.
    const r = snapDelta(
      { x: 100, y: 100, width: 20, height: 20 },
      [{ id: "t1", box: { x: 44, y: 300, width: 80, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(4);
    expect(r.guides).toEqual([{ axis: "x", pos: 124, targetId: "t1" }]);
  });

  it("smallest |offset| wins among several targets", () => {
    // t1 start 103 (offset 3) vs t2 start 101.5 (offset 1.5) → t2 wins.
    const r = snapDelta(
      { x: 100, y: 100, width: 100, height: 20 },
      [
        { id: "t1", box: { x: 103, y: 300, width: 200, height: 10 } },
        { id: "t2", box: { x: 101.5, y: 450, width: 200, height: 10 } },
      ],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(1.5);
    expect(r.guides).toEqual([{ axis: "x", pos: 101.5, targetId: "t2" }]);
  });

  it("axes are independent: an x snap does not suppress a y snap", () => {
    // x: t1 start 103 → dx 3. y: t2 start 103 → dy 3. Two guides.
    const r = snapDelta(
      { x: 100, y: 100, width: 100, height: 100 },
      [
        { id: "t1", box: { x: 103, y: 500, width: 200, height: 10 } },
        { id: "t2", box: { x: 500, y: 103, width: 10, height: 200 } },
      ],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(3);
    expect(r.guides).toHaveLength(2);
    expect(r.guides.find((g: Guide) => g.axis === "x")).toEqual({
      axis: "x",
      pos: 103,
      targetId: "t1",
    });
    expect(r.guides.find((g: Guide) => g.axis === "y")).toEqual({
      axis: "y",
      pos: 103,
      targetId: "t2",
    });
  });

  it("a zero-size candidate still snaps (all three anchors coincide)", () => {
    const r = snapDelta(
      { x: 100, y: 100, width: 0, height: 0 },
      [{ id: "t1", box: { x: 104, y: 300, width: 10, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(4);
    expect(r.guides).toEqual([{ axis: "x", pos: 104, targetId: "t1" }]);
  });

  it("no target within tolerance → no delta, no guides", () => {
    const r = snapDelta(
      { x: 100, y: 100, width: 20, height: 20 },
      [{ id: "t1", box: { x: 500, y: 500, width: 50, height: 50 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(0);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([]);
  });

  it("the SELF-SNAP hazard: including the candidate's own box always wins at 0 (S3 must exclude it)", () => {
    // Pinned so the documented caller contract has teeth: pass the own box
    // and every anchor aligns with itself → dx/dy = 0 with self-guides.
    const own = { x: 100, y: 100, width: 20, height: 20 };
    const r = snapDelta(own, [{ id: "self", box: own }], CANVAS, TOL);
    expect(r.dx).toBe(0);
    expect(r.dy).toBe(0);
    expect(r.guides).toHaveLength(2);
    expect(r.guides.every((g) => g.targetId === "self")).toBe(true);
  });
});

describe("snapDelta — canvas anchors", () => {
  it("canvas left edge (no targets)", () => {
    // candidate start x = 2 → dx = 0 − 2 = −2, guide at the canvas edge.
    const r = snapDelta(
      { x: 2, y: 100, width: 20, height: 20 },
      [],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(-2);
    expect(r.guides).toEqual([{ axis: "x", pos: 0, targetId: "canvas" }]);
  });

  it("canvas center line (no targets), even when already aligned", () => {
    // candidate center x = 400 = canvas.width/2 → dx 0 + guide.
    const r = snapDelta(
      { x: 395, y: 100, width: 10, height: 10 },
      [],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", pos: 400, targetId: "canvas" }]);
  });
});

describe("snapDelta — tolerance semantics", () => {
  const candidate = { x: 100, y: 100, width: 100, height: 20 };

  it("|offset| == tolerance snaps (INCLUSIVE boundary)", () => {
    const r = snapDelta(
      candidate,
      [{ id: "t1", box: { x: 106, y: 300, width: 200, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(6); // exactly at the limit
    expect(r.guides).toHaveLength(1);
  });

  it("|offset| just past tolerance → no snap", () => {
    const tight = snapDelta(
      candidate,
      [{ id: "t1", box: { x: 106, y: 300, width: 200, height: 10 } }],
      CANVAS,
      5.999,
    );
    expect(tight.dx).toBe(0);
    expect(tight.guides).toEqual([]);

    const past = snapDelta(
      candidate,
      [{ id: "t1", box: { x: 106.0001, y: 300, width: 200, height: 10 } }],
      CANVAS,
      TOL,
    );
    expect(past.dx).toBe(0);
    expect(past.guides).toEqual([]);
  });

  it("screen-constant tolerance: zoom 2 → caller passes 3 user units", () => {
    const tolZoom2 = SNAP_TOLERANCE_PX / 2; // 3
    const far = snapDelta(
      candidate,
      [{ id: "t1", box: { x: 104, y: 300, width: 200, height: 10 } }],
      CANVAS,
      tolZoom2,
    );
    expect(far.dx).toBe(0); // 4 > 3

    const near = snapDelta(
      candidate,
      [{ id: "t1", box: { x: 102.5, y: 300, width: 200, height: 10 } }],
      CANVAS,
      tolZoom2,
    );
    expect(near.dx).toBe(2.5); // 2.5 ≤ 3
  });
});

describe("snapDelta — multi-selection via the UNION box (§2.1.3)", () => {
  it("snaps the selection's union box, not the individual members", () => {
    const a = rect("a", 100, 100, 20, 20); // x 100..120
    const b = rect("b", 140, 160, 20, 20); // x 140..160, y 160..180
    const union = selectionWorldBox([a, b]);
    expect(union).toEqual({ x: 100, y: 100, width: 60, height: 80 });
    if (!union) throw new Error("test setup: union must exist");

    // Target center x = 129: the UNION's center (130) snaps to it (dx = −1),
    // while member a (anchors 100/110/120) has nothing in tolerance — the
    // union box is what snaps.
    const r = snapDelta(
      union,
      [{ id: "t1", box: { x: 127, y: 300, width: 4, height: 4 } }],
      CANVAS,
      TOL,
    );
    expect(r.dx).toBe(-1);
    expect(r.guides).toEqual([{ axis: "x", pos: 129, targetId: "t1" }]);
  });
});

describe("snapDelta — guide invariant", () => {
  it("every guide sits exactly on a target anchor and on candidate+delta", () => {
    const candidate = { x: 100, y: 100, width: 100, height: 20 };
    const targets = [{ id: "t1", box: { x: 103, y: 297, width: 200, height: 10 } }];
    const r = snapDelta(candidate, targets, CANVAS, TOL);

    // x: candidate start 100 → target start 103 (dx 3).
    // y: candidate start 100 → target start 297? no — target y anchors are
    // 297/302/307, all far from 100..120; the canvas top (0) is 100 away.
    // So only the x guide exists; its pos equals candidate.x + dx exactly.
    expect(r.guides).toHaveLength(1);
    const g = r.guides[0];
    if (!g) throw new Error("test setup: expected one guide");
    expect(g.axis).toBe("x");
    expect(g.pos).toBe(candidate.x + r.dx);
    // And that pos is one of the target's x anchors (103 / 203 / 303).
    expect([103, 203, 303]).toContain(g.pos);
  });
});