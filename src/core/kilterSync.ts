/**
 * Keeps a Kilter database in step with the service (docs/KILTER_PROVIDER.md). Two sources feed the same tables the Aurora sync
 * fills: the PowerSync stream (reference data, circuits, beta links; kept raw in `kilter_ps` and re-mapped when it changes) and the
 * paged climb endpoint (only the climbs of layouts the user has a board for). Each call does as much as its deadline allows and
 * says whether more is left, like syncAll.
 */
import type { Db } from "./db";
import {
  kilterAccess, kilterClimbCount, kilterClimbPage, openSyncStream, readSyncStream, type KilterTokens,
} from "./kilterApi";
import { KILTER_LOCAL_USER, hashId, intId, mapClimbs, mapReference, serverStamp, type KilterTables } from "./kilterMap";
import { applySync, getMeta, setMeta, SyncError, type SyncOptions, type SyncProgress } from "./sync";
import type { Session } from "./api";

export interface KilterSyncOptions extends SyncOptions {
  /** A fetch that can stream a response body (expo/fetch on the phone). Defaults to `fetch`. */
  streamFetch?: typeof fetch;
  /** Called when the service replaced the refresh token; the caller keeps the new one in place of the session's. */
  onRotate?: (t: KilterTokens) => void;
}

/** Climbs per request: a few MB, so one request is quick and a pause between pages loses little. */
export const CLIMB_PAGE = 2500;
/** A tail pass starts this far before the last end, so a few deletions in the middle do not make it skip climbs. */
export const TAIL_OVERLAP = 500;
/** Every this many days a pass starts over from the first climb, to notice deletions and edits. */
export const FULL_PASS_DAYS = 14;

const REFERENCE_TABLES = ["products", "products_angles", "placement_roles", "holes", "sets", "layouts", "product_sizes", "product_sizes_layouts_sets", "leds", "placements", "beta_links"];
const BUCKETS_KEY = "kilter_buckets";
const CLIENT_KEY = "kilter_client_id";

/** Table names that change what the reference mapping produces. */
const MAPPED = new Set(["products", "product_layouts", "mounting_holes", "holds", "hold_sets", "hold_placements", "placement_types", "climb_beta_links", "circuits", "circuit_climbs"]);

async function clientId(db: Db): Promise<string> {
  let id = await getMeta(db, CLIENT_KEY);
  if (!id) {
    id = `slackboard-${hashId(String(Math.random()) + String(Date.now())).toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
    await setMeta(db, CLIENT_KEY, id);
  }
  return id;
}

/** Pulls whatever the stream has that is newer than what is held. Returns the tables that changed. */
async function pullStream(db: Db, access: string, opts: KilterSyncOptions, totals: Record<string, number>): Promise<Set<string>> {
  const saved = JSON.parse((await getMeta(db, BUCKETS_KEY)) ?? "{}") as Record<string, string>;
  const next = { ...saved };
  const changed = new Set<string>();
  const res = await openSyncStream(access, saved, await clientId(db), undefined, opts.streamFetch ?? opts.fetch ?? fetch);
  for await (const m of readSyncStream(res)) {
    if (opts.signal?.aborted) throw new SyncError("Sync cancelled");
    if (m.kind !== "data") continue;
    await db.transaction(async () => {
      const put: [string, string, string][] = [];
      for (const op of m.ops) {
        if (op.op === "CLEAR") {
          await db.run("DELETE FROM kilter_ps");
          continue;
        }
        if (!op.object_type || op.object_id == null) continue;
        if (op.op === "REMOVE") await db.run("DELETE FROM kilter_ps WHERE object_type = ? AND object_id = ?", [op.object_type, op.object_id]);
        else if (op.op === "PUT") put.push([op.object_type, op.object_id, JSON.stringify(op.data ?? {})]);
        else continue;
        changed.add(op.object_type);
        totals[op.object_type] = (totals[op.object_type] ?? 0) + 1;
      }
      if (put.length) await db.batch("INSERT OR REPLACE INTO kilter_ps (object_type, object_id, data) VALUES (?, ?, ?)", put);
    });
    if (m.nextAfter) next[m.bucket] = m.nextAfter;
  }
  await setMeta(db, BUCKETS_KEY, JSON.stringify(next));
  return changed;
}

async function loadTables(db: Db): Promise<KilterTables> {
  const out: KilterTables = {};
  for (const r of await db.all<{ object_type: string; data: string }>("SELECT object_type, data FROM kilter_ps")) (out[r.object_type] ??= []).push(JSON.parse(r.data));
  return out;
}

/** Circuits the user can see: their own and public ones. Climb order is the service's `sort_order`. */
function mapCircuits(t: KilterTables, sub: string) {
  const climbs = new Map<string, { uuid: unknown; position: number }[]>();
  for (const c of t.circuit_climbs ?? []) {
    const list = climbs.get(String(c.circuit_uuid)) ?? [];
    list.push({ uuid: c.climb_uuid, position: Number(c.sort_order) });
    climbs.set(String(c.circuit_uuid), list);
  }
  return (t.circuits ?? []).filter((c) => !c.is_draft || c.user_uuid === sub).map((c) => ({
    uuid: c.circuit_uuid, name: c.name, description: c.description ?? "", color: String(c.color ?? "808080").slice(-6),
    user_id: c.user_uuid === sub ? KILTER_LOCAL_USER : intId(c.user_uuid), is_public: c.is_public, created_at: serverStamp(c.created_at), updated_at: serverStamp(c.updated_at),
    climbs: (climbs.get(String(c.circuit_uuid)) ?? []).sort((a, b) => a.position - b.position),
  }));
}

/** Rebuilds the mapped tables from the raw rows. Stale rows from an earlier mapping are removed in the same transaction. */
async function remap(db: Db, sub: string): Promise<void> {
  const t = await loadTables(db);
  await db.transaction(async () => {
    for (const table of REFERENCE_TABLES) await db.exec(`DELETE FROM ${table}`);
    await applySync(db, { ...mapReference(t), circuits: mapCircuits(t, sub) });
  });
}

interface Target {
  productName: string;
  edges: { edgeLeft: number; edgeRight: number; edgeBottom: number; edgeTop: number };
  layouts: number[];
}

/** One request shape per board family, covering every layout the user has a board for. */
async function targets(db: Db): Promise<Target[]> {
  const rows = await db.all<{ layout_id: number; name: string; edge_left: number; edge_right: number; edge_bottom: number; edge_top: number }>(
    `SELECT DISTINCT w.layout_id, l.name, s.edge_left, s.edge_right, s.edge_bottom, s.edge_top
     FROM walls w JOIN layouts l ON l.id = w.layout_id JOIN product_sizes s ON s.id = w.layout_id`,
  );
  const by = new Map<string, Target>();
  for (const r of rows) {
    const key = `${r.name}|${r.edge_left}|${r.edge_right}|${r.edge_bottom}|${r.edge_top}`;
    const t = by.get(key) ?? { productName: r.name, edges: { edgeLeft: r.edge_left, edgeRight: r.edge_right, edgeBottom: r.edge_bottom, edgeTop: r.edge_top }, layouts: [] };
    t.layouts.push(r.layout_id);
    by.set(key, t);
  }
  return [...by.values()];
}

interface ClimbState {
  /** Where the next request starts. */
  offset: number;
  /** The service's count when this pass began. */
  total: number;
  /** A pass from the first climb: it ends by removing climbs it did not see. */
  full: boolean;
  /** When the last full pass finished (ms), 0 when none has. */
  fullAt: number;
  /** The count when the last pass finished; a tail pass starts near it. */
  doneTotal: number;
  /** A pass is under way (it was paused). */
  running: boolean;
}

const stateKey = (t: Target) => `kilter_climbs:${t.productName}:${t.edges.edgeLeft},${t.edges.edgeRight},${t.edges.edgeBottom},${t.edges.edgeTop}`;
const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** Pulls one target's climbs. Returns true when the target is finished (nothing left for this call to do). */
async function pullClimbs(db: Db, access: string, t: Target, opts: KilterSyncOptions, deadline: number | null, totals: Record<string, number>, onPage: () => void): Promise<boolean> {
  const f = opts.fetch ?? fetch;
  const key = stateKey(t);
  const s: ClimbState = { offset: 0, total: 0, full: true, fullAt: 0, doneTotal: 0, running: false, ...(JSON.parse((await getMeta(db, key)) ?? "{}") as Partial<ClimbState>) };
  const q = { productName: t.productName, ...t.edges };
  if (!s.running) {
    s.total = await kilterClimbCount(access, q, f);
    s.full = s.fullAt === 0 || Date.now() - s.fullAt > FULL_PASS_DAYS * 86_400_000 || s.total < s.doneTotal;
    s.offset = s.full ? 0 : Math.max(0, s.doneTotal - TAIL_OVERLAP);
    s.running = true;
    if (s.full) await db.exec("DELETE FROM kilter_seen");
    await setMeta(db, key, JSON.stringify(s));
  }
  const wanted = new Set(t.layouts);
  while (s.offset < s.total) {
    if (opts.signal?.aborted) throw new SyncError("Sync cancelled");
    if (deadline != null && Date.now() >= deadline) return false;
    const page = await kilterClimbPage(access, q, CLIMB_PAGE, s.offset, f);
    if (!page.length) break;
    const mine = mapClimbs(page).filter((c) => wanted.has(Number(c.layout_id)));
    await db.transaction(async () => {
      if (mine.length) await applySync(db, { climbs: mine });
      if (s.full && mine.length) await db.batch("INSERT OR IGNORE INTO kilter_seen (layout_id, uuid) VALUES (?, ?)", mine.map((c) => [Number(c.layout_id), String(c.uuid).toUpperCase()]));
      s.offset += page.length;
      await setMeta(db, key, JSON.stringify(s));
    });
    totals.climbs = (totals.climbs ?? 0) + mine.length;
    onPage();
  }
  await db.transaction(async () => {
    if (s.full) {
      // A climb the whole pass never met is gone from the service.
      await db.run(`DELETE FROM climbs WHERE layout_id IN (${marks(t.layouts.length)}) AND uuid NOT IN (SELECT uuid FROM kilter_seen WHERE kilter_seen.layout_id = climbs.layout_id)`, t.layouts);
      await db.exec("DELETE FROM kilter_seen");
      s.fullAt = Date.now();
    }
    s.running = false;
    s.doneTotal = s.total;
    await setMeta(db, key, JSON.stringify(s));
  });
  return true;
}

/** Brings a Kilter database up to date as far as the deadline allows. `session.token` is the refresh token. */
export async function syncKilter(db: Db, session: Session, opts: KilterSyncOptions = {}): Promise<SyncProgress> {
  const deadline = opts.deadlineMs == null ? null : Date.now() + Math.max(0, opts.deadlineMs);
  const totals: Record<string, number> = {};
  let page = 0;
  const report = (more: boolean) => opts.onProgress?.({ page, totals: { ...totals }, more });
  const tokens = await kilterAccess(session.token, opts.fetch ?? fetch, opts.onRotate);
  try {
    const changed = await pullStream(db, tokens.access, opts, totals);
    if ([...changed].some((c) => MAPPED.has(c)) || !(await getMeta(db, "kilter_mapped"))) {
      await remap(db, tokens.sub);
      await setMeta(db, "kilter_mapped", "1");
    }
    page++;
    report(true);
    for (const t of await targets(db)) {
      if (!(await pullClimbs(db, tokens.access, t, opts, deadline, totals, () => { page++; report(true); }))) return { page, totals, more: true };
    }
  } catch (e) {
    if (opts.signal?.aborted) return { page, totals, more: true };
    throw e;
  }
  report(false);
  return { page, totals, more: false };
}
