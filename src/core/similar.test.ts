import { describe, expect, it } from "vitest";
import { similarClimbs } from "./similar";
import type { AngleStat, Climb } from "./types";

const climb = (over: Partial<Climb> = {}): Climb => ({
  uuid: "A", layoutId: 1, name: "A", setter: "s", frames: "p1r1p2r2", frameCount: 1, pace: 1000, noMatch: false,
  createdAt: "2026-01-01 00:00:00", left: 0, right: 10, bottom: 0, top: 10, ...over,
});
const stat = (d: number, q = 3): AngleStat => [d, d, 10, q];

describe("similar climbs", () => {
  it("puts shared holds first, then close grades, and skips other shapes or no overlap", () => {
    const stats = new Map<string, AngleStat>([
      ["A", stat(15, 4)],
      ["B", stat(15, 3)],
      ["C", stat(20, 5)],
      ["D", stat(15, 5)],
      ["E", stat(16, 4)],
    ]);
    const target = climb();
    const list = similarClimbs(target, [
      target,
      climb({ uuid: "B", name: "B", frames: "p1r1p2r2" }),
      climb({ uuid: "C", name: "C", frames: "p3r1p4r2" }),
      climb({ uuid: "D", name: "D", frames: "p1r1p2r2", frameCount: 2 }),
      climb({ uuid: "E", name: "E", frames: "p1r1p2r2p5r1" }),
    ], stats);
    expect(list.map((x) => x.climb.uuid)).toEqual(["B", "E"]);
    expect(list[0].score).toBeGreaterThan(list[1].score);
  });

  it("still offers a graded neighbour when the target has no grade", () => {
    const stats = new Map<string, AngleStat>([["B", stat(15, 3)]]);
    const list = similarClimbs(climb(), [climb({ uuid: "B", name: "B" })], stats);
    expect(list).toHaveLength(1);
    expect(list[0].score).toBeGreaterThan(0.6);
  });
});
