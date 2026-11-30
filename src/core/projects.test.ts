import { describe, expect, it } from "vitest";
import { newProject, parseProject, projectKey } from "./projects";

describe("projects", () => {
  it("keeps a board climb's identity so adding it twice is one project", () => {
    const p = newProject({ kind: "board", provider: "tension", climbId: "ABC", name: "  Masquerade  ", gradeLabel: "V4", gradeValue: 4, angle: 40, venue: "Home" });
    expect(p).toMatchObject({ name: "Masquerade", provider: "tension", climbId: "ABC", angle: 40, doneAt: null });
    expect(projectKey(p)).toBe("board:tension:ABC");
  });

  it("round-trips a local project with an empty place and note", () => {
    const p = newProject({ id: "p1", createdAt: "2026-11-01 10:00:00", kind: "roped", climbId: "p1", name: "Project", gradeLabel: "5.12a", gradeValue: 19, gradeSystem: "yds", angle: null, venue: "", note: "" });
    expect(parseProject(p)).toEqual(p);
  });

  it("rejects a damaged record", () => {
    expect(parseProject({ ...newProject({ kind: "boulder", name: "x", gradeLabel: "V3", gradeValue: 3 }), gradeValue: "3" })).toBeNull();
    expect(parseProject({ ...newProject({ kind: "boulder", name: "x", gradeLabel: "V3", gradeValue: 3 }), createdAt: "yesterday" })).toBeNull();
  });
});
