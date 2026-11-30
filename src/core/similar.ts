import { difficultyOf } from "./filters";
import { parseFrames } from "./frames";
import type { AngleStat, Climb } from "./types";

export interface SimilarClimb {
  climb: Climb;
  /** Higher is closer: shared holds first, then grade, then quality. */
  score: number;
}

/** Every placement a climb uses, across its frames. */
function holdsOf(c: Climb): Set<number> {
  const out = new Set<number>();
  for (const frame of parseFrames(c.frames)) for (const p of frame.keys()) out.add(p);
  return out;
}

function overlap(a: Set<number>, b: Set<number>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const p of a) if (b.has(p)) shared++;
  return shared / (a.size + b.size - shared);
}

/**
 * Climbs on the same board that share holds with the target, have the same boulder/route shape, and sit near its grade.
 * Pure and synchronous; the caller passes the stats it already has at the open angle.
 */
export function similarClimbs(target: Climb, candidates: Climb[], stats: Map<string, AngleStat>, limit = 6): SimilarClimb[] {
  const targetHolds = holdsOf(target);
  const targetGrade = difficultyOf(stats.get(target.uuid));
  const out: SimilarClimb[] = [];
  for (const c of candidates) {
    if (c.uuid === target.uuid || c.frameCount !== target.frameCount) continue;
    const grade = difficultyOf(stats.get(c.uuid));
    // A grade four V numbers away is not a useful neighbour, and skipping it avoids decoding every climb on a big board.
    if (targetGrade != null && grade != null && Math.abs(targetGrade - grade) > 4) continue;
    const shared = overlap(targetHolds, holdsOf(c));
    if (shared < 0.1) continue;
    const gradeScore = targetGrade != null && grade != null ? Math.max(0, 1 - Math.abs(targetGrade - grade) / 4) : 0.5;
    const quality = Math.min(1, Math.max(0, (stats.get(c.uuid)?.[3] ?? 0) / 5));
    out.push({ climb: c, score: shared * 0.6 + gradeScore * 0.3 + quality * 0.1 });
  }
  return out.sort((a, b) => b.score - a.score || a.climb.name.localeCompare(b.climb.name)).slice(0, limit);
}
