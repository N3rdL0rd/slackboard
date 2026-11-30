import type { Db } from "./db";
import type { Project, ProjectGradeSystem, ProjectKind } from "./projects";

interface Row {
  id: string; kind: string; provider: string; climb_id: string; name: string; grade_label: string; grade_value: number; grade_system: string;
  angle: number | null; venue: string; note: string; created_at: string; done_at: string | null;
}

const COLUMNS = "id, kind, provider, climb_id, name, grade_label, grade_value, grade_system, angle, venue, note, created_at, done_at";

export async function loadProjects(db: Db): Promise<Project[]> {
  const rows = await db.all<Row>(`SELECT ${COLUMNS} FROM l_projects ORDER BY created_at DESC, id`);
  return rows.map((r) => ({
    id: r.id, kind: r.kind as ProjectKind, provider: r.provider, climbId: r.climb_id, name: r.name, gradeLabel: r.grade_label,
    gradeValue: r.grade_value, gradeSystem: r.grade_system as ProjectGradeSystem, angle: r.angle, venue: r.venue, note: r.note,
    createdAt: r.created_at, doneAt: r.done_at,
  }));
}

export async function saveProject(db: Db, p: Project): Promise<void> {
  await db.run(
    `INSERT OR REPLACE INTO l_projects (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [p.id, p.kind, p.provider, p.climbId, p.name, p.gradeLabel, p.gradeValue, p.gradeSystem, p.angle, p.venue, p.note, p.createdAt, p.doneAt],
  );
}

export async function deleteProject(db: Db, id: string): Promise<void> {
  await db.run("DELETE FROM l_projects WHERE id = ?", [id]);
}
