import { describe, expect, it } from "vitest";
import { sequenceFor, setSequence } from "./sequence";

describe("climb detail sequences", () => {
  it("keeps both neighbors when a send removes the open climb from Not sent", () => {
    const visibleClimbs = ["A", "B", "C"];
    const token = setSequence(visibleClimbs);
    const openPage = sequenceFor(token);

    visibleClimbs.splice(1, 1);
    const current = openPage.ids!.indexOf("B");
    expect(openPage.ids![current - 1]).toBe("A");
    expect(openPage.ids![current + 1]).toBe("C");
    expect(visibleClimbs).toEqual(["A", "C"]);
  });

  it("isolates an open sequence from later searches and standalone climbs", () => {
    const first = setSequence(["A", "B"]);
    const opened = sequenceFor(first);
    const next = setSequence([{ id: "C", provider: "decoy" }], "Search results");

    expect(opened.ids).toEqual(["A", "B"]);
    expect(sequenceFor(first).ids).toBeNull();
    expect(sequenceFor(undefined).ids).toBeNull();
    expect(sequenceFor(next)).toMatchObject({ ids: ["C"], providers: { C: "decoy" }, label: "Search results" });
  });
});
