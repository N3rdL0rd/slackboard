/**
 * A personal project: a climb the user is working on. A board project points at a synced climb; a local project is a name, grade and
 * place for a boulder or roped route that has no climb record. Projects are kept on the phone only.
 */
export type ProjectKind = "board" | "boulder" | "roped";
export type ProjectGradeSystem = "v" | "font" | "yds" | "french";

export const PROJECT_KINDS: readonly ProjectKind[] = ["board", "boulder", "roped"];
export const PROJECT_SYSTEMS: readonly ProjectGradeSystem[] = ["v", "font", "yds", "french"];

export interface Project {
  id: string;
  kind: ProjectKind;
  /** The board's service for a board project; empty for a local project. */
  provider: string;
  /** The board climb's uuid, or the project's own id for a local project. */
  climbId: string;
  name: string;
  gradeLabel: string;
  /** The grade on its own scale: a V number for boulders, an IRCRA number for roped climbs. */
  gradeValue: number;
  gradeSystem: ProjectGradeSystem;
  /** The board angle for a board project or a boulder; null for a roped project. */
  angle: number | null;
  venue: string;
  note: string;
  createdAt: string;
  doneAt: string | null;
}

/** The identity that stops the same board climb being added twice. */
export const projectKey = (p: Pick<Project, "kind" | "provider" | "climbId">): string => `${p.kind}:${p.provider}:${p.climbId}`;

const id = (): string => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** A new project, with sensible empty fields. */
export function newProject(over: Partial<Project> & Pick<Project, "kind" | "name">): Project {
  return {
    id: id(), kind: over.kind, provider: over.provider ?? "", climbId: over.climbId ?? "", name: over.name.trim(),
    gradeLabel: over.gradeLabel ?? "", gradeValue: over.gradeValue ?? 0, gradeSystem: over.gradeSystem ?? (over.kind === "roped" ? "yds" : "v"),
    angle: over.angle ?? null, venue: over.venue?.trim() ?? "", note: over.note?.trim() ?? "", createdAt: over.createdAt ?? new Date().toISOString().slice(0, 19).replace("T", " "),
    doneAt: over.doneAt ?? null,
  };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 500): string | null => (typeof v === "string" && v.length <= max ? v : null);
const STAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/;

/** One project from a backup file, or null when the record is damaged. */
export function parseProject(v: unknown): Project | null {
  if (!isObj(v)) return null;
  const id = text(v.id, 100), name = text(v.name, 200), provider = text(v.provider, 50), climbId = text(v.climbId, 200);
  const gradeLabel = text(v.gradeLabel, 30), venue = text(v.venue, 200), note = text(v.note, 5000), createdAt = text(v.createdAt, 40);
  const kind = PROJECT_KINDS.find((k) => k === v.kind);
  const gradeSystem = PROJECT_SYSTEMS.find((s) => s === v.gradeSystem);
  const gradeValue = typeof v.gradeValue === "number" && Number.isFinite(v.gradeValue) ? v.gradeValue : null;
  const angle = v.angle === null || v.angle === undefined ? null : typeof v.angle === "number" && Number.isFinite(v.angle) ? v.angle : undefined;
  const doneAt = v.doneAt === null || v.doneAt === undefined ? null : text(v.doneAt, 40);
  if (!id || !name || provider == null || climbId == null || !gradeLabel || !createdAt || !kind || !gradeSystem || gradeValue == null || angle === undefined) return null;
  if (!STAMP.test(createdAt) || (doneAt !== null && !STAMP.test(doneAt))) return null;
  return { id, kind, provider, climbId, name, gradeLabel, gradeValue, gradeSystem, angle, venue: venue ?? "", note: note ?? "", createdAt, doneAt };
}
