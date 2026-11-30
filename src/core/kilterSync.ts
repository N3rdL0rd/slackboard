/**
 * Keeps a Kilter database in step with the service (docs/KILTER_PROVIDER.md). Two sources feed the same tables the Aurora sync
 * fills: the PowerSync stream (reference data, circuits, beta links; kept raw in `kilter_rows` and re-mapped when it changes) and the
 * paged climb endpoint (only the climbs of layouts the user has a board for). Each call does as much as its deadline allows and
 * says whether more is left, like syncAll.
 */
import type { Db } from "./db";
import {
  kilterAccess, kilterClimbActions, kilterClimbCount, kilterClimbPage, kilterClimbStats, kilterCuratedStats, kilterLayoutStats, kilterLogs, fetchTransport, openSyncStream, readSyncStream, type KilterStat, type KilterTokens, type SyncTransport,
} from "./kilterApi";
import { KILTER_LOCAL_USER, hashId, intId, mapClimbs, mapLogs, mapReference, mapStats, serverStamp, type HoldPlacements, type KilterTables } from "./kilterMap";
import { applySync, getMeta, setMeta, SyncError, type SyncOptions, type SyncProgress } from "./sync";
import type { Session } from "./api";

export interface KilterSyncOptions extends SyncOptions {
  /** How the sync stream is read. Defaults to one over `fetch`; the phone passes one over XMLHttpRequest (state/kilterStream.ts). */
  transport?: SyncTransport;
  /** Called when the service replaced the refresh token; the caller keeps the new one in place of the session's. */
  onRotate?: (t: KilterTokens) => void;
}

/** Climbs per request: a few MB, so one request is quick and a pause between pages loses little. */
export const CLIMB_PAGE = 2500;
/** A tail pass starts this far before the last end, so a few deletions in the middle do not make it skip climbs. */
export const TAIL_OVERLAP = 500;
/** Every this many days a pass starts over from the first climb, to notice deletions and edits. */
export const FULL_PASS_DAYS = 14;

const REFERENCE_TABLES = ["products", "products_angles", "placement_roles", "holes", "sets", "layouts", "product_sizes", "product_sizes_layouts_sets", "leds", "placements", "beta_links", "circuits", "circuits_climbs"];
const BUCKETS_KEY = "kilter_cursors";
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

/** A stream that sends nothing for this long is given up on. */
export const STREAM_IDLE_MS = 45_000;
const STALLED = Symbol("stalled");

/** Waits for a promise, but gives up (resolving STALLED) after `ms` of nothing. */
async function orStall<T>(p: Promise<T>, ms: number): Promise<T | typeof STALLED> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<typeof STALLED>((resolve) => { timer = setTimeout(() => resolve(STALLED), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pulls whatever the stream has that is newer than what is held. Returns the tables that changed. A stream that goes quiet is given
 * up on: for a first download that is an error (nothing can be built without it); later it only means reference data is not
 * refreshed this time, and the rest of the sync goes ahead.
 */
async function pullStream(db: Db, access: string, opts: KilterSyncOptions, totals: Record<string, number>): Promise<Set<string>> {
  const saved = JSON.parse((await getMeta(db, BUCKETS_KEY)) ?? "{}") as Record<string, string>;
  const next = { ...saved };
  const changed = new Set<string>();
  // The service may not answer at all (seen on a phone): give up on the request, with the same rule as for a stream gone quiet.
  const hangUp = new AbortController();
  const opening = openSyncStream(access, saved, await clientId(db), opts.transport ?? fetchTransport(opts.fetch ?? fetch), hangUp.signal);
  const opened = await orStall(opening, STREAM_IDLE_MS);
  if (opened === STALLED) {
    hangUp.abort();
    opening.catch(() => undefined);
    if (!Object.keys(saved).length) throw new SyncError("The sync service stopped answering");
    totals.stalled = 1;
    return changed;
  }
  const res = opened;
  const messages = readSyncStream(res.chunks);
  try {
    for (;;) {
      const step = await orStall(messages.next(), STREAM_IDLE_MS);
      if (step === STALLED) {
        if (!Object.keys(saved).length) throw new SyncError("The sync service stopped answering");
        totals.stalled = 1;
        return changed;
      }
      if (step.done) break;
      const m = step.value;
      if (opts.signal?.aborted) throw new SyncError("Sync cancelled");
      if (m.kind !== "data") continue;
      await db.transaction(async () => {
        const put: [string, string, string, string][] = [];
        for (const op of m.ops) {
          // CLEAR empties the bucket it arrives in, not the whole database.
          if (op.op === "CLEAR") {
            await db.run("DELETE FROM kilter_rows WHERE bucket = ?", [m.bucket]);
            continue;
          }
          if (!op.object_type || op.object_id == null) continue;
          if (op.op === "REMOVE") await db.run("DELETE FROM kilter_rows WHERE bucket = ? AND object_type = ? AND object_id = ?", [m.bucket, op.object_type, op.object_id]);
          else if (op.op === "PUT") put.push([m.bucket, op.object_type, op.object_id, JSON.stringify(op.data ?? {})]);
          else continue;
          changed.add(op.object_type);
          totals[op.object_type] = (totals[op.object_type] ?? 0) + 1;
        }
        if (put.length) await db.batch("INSERT OR REPLACE INTO kilter_rows (bucket, object_type, object_id, data) VALUES (?, ?, ?, ?)", put);
      });
      if (m.nextAfter) next[m.bucket] = m.nextAfter;
    }
  } finally {
    res.close();
  }
  await setMeta(db, BUCKETS_KEY, JSON.stringify(next));
  return changed;
}

async function loadTables(db: Db): Promise<KilterTables> {
  const out: KilterTables = {};
  // An object can arrive in more than one bucket; it is one row.
  for (const r of await db.all<{ object_type: string; data: string }>("SELECT object_type, data FROM kilter_rows GROUP BY object_type, object_id")) (out[r.object_type] ??= []).push(JSON.parse(r.data));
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
     FROM walls w JOIN layouts l ON l.id = w.layout_id JOIN product_sizes s ON s.id = w.product_size_id`,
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

/** The service's climb frames name the physical hold. Map each layout's holds to its placement ids so the board can draw them. */
async function holdPlacementMap(db: Db): Promise<HoldPlacements> {
  const raw = await db.all<{ data: string }>("SELECT data FROM kilter_rows WHERE object_type = 'hold_placements'");
  const out: HoldPlacements = new Map();
  for (const r of raw) {
    let d: Record<string, unknown>;
    try { d = JSON.parse(r.data) as Record<string, unknown>; } catch { continue; }
    const layout = intId(d.product_layout_uuid);
    const hold = Number(d.hold_id);
    const placement = Number(d.hold_placement_id);
    if (!Number.isFinite(hold) || !Number.isFinite(placement)) continue;
    const byHold = out.get(layout) ?? new Map<number, number>();
    byHold.set(hold, placement);
    out.set(layout, byHold);
  }
  return out;
}

/** Older Kilter databases stored the physical hold id in each frame; rewrite those frames once to placement ids. */
async function remapClimbFrames(db: Db, holdMap: HoldPlacements): Promise<void> {
  if (await getMeta(db, "kilter_frames_v2")) return;
  const placed = new Map<number, Set<number>>();
  for (const p of await db.all<{ layout_id: number; id: number }>("SELECT layout_id, id FROM placements")) {
    const set = placed.get(Number(p.layout_id)) ?? new Set<number>();
    set.add(Number(p.id));
    placed.set(Number(p.layout_id), set);
  }
  const updates: [string, string][] = [];
  for (const c of await db.all<{ uuid: string; layout_id: number; frames: string }>("SELECT uuid, layout_id, frames FROM climbs")) {
    const byHold = holdMap.get(Number(c.layout_id));
    if (!byHold) continue;
    const known = placed.get(Number(c.layout_id));
    const next = c.frames.replace(/p(\d+)r(\d+)/g, (m, p, role) => {
      const id = Number(p);
      if (known?.has(id)) return m;
      const placement = byHold.get(id);
      return placement == null ? m : `p${placement}r${role}`;
    });
    if (next !== c.frames) updates.push([next, c.uuid]);
  }
  if (updates.length) await db.batch("UPDATE climbs SET frames = ? WHERE uuid = ?", updates);
  await setMeta(db, "kilter_frames_v2", "1");
}

/** Pulls one target's climbs. Returns true when the target is finished (nothing left for this call to do). */
async function pullClimbs(db: Db, access: string, t: Target, holdMap: HoldPlacements, opts: KilterSyncOptions, deadline: number | null, totals: Record<string, number>, onPage: () => void): Promise<boolean> {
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
    const mine = mapClimbs(page, holdMap).filter((c) => wanted.has(Number(c.layout_id)));
    await db.transaction(async () => {
      if (mine.length) await applySync(db, { climbs: mine });
      const spelled = mine.filter((c) => String(c.uuid) !== String(c.uuid).toUpperCase()).map((c) => [String(c.uuid).toUpperCase(), String(c.uuid)]);
      if (spelled.length) await db.batch("INSERT OR REPLACE INTO kilter_climb_ids (uuid, raw) VALUES (?, ?)", spelled);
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

const STAT_COLS = "climb_uuid, angle, display_difficulty, benchmark_difficulty, ascensionist_count, difficulty_average, quality_average, fa_username, fa_at";

/** A layout's whole stat table can be 100k rows, so writes go in chunks rather than one statement. */
const STAT_BATCH = 5000;

async function storeStats(db: Db, list: KilterStat[]): Promise<void> {
  const rows = mapStats(list);
  for (let i = 0; i < rows.length; i += STAT_BATCH) {
    const chunk = rows.slice(i, i + STAT_BATCH);
    await db.batch(`INSERT OR REPLACE INTO climb_stats (${STAT_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, chunk.map((r) => [r.climb_uuid, r.angle, r.display_difficulty, r.benchmark_difficulty, r.ascensionist_count, r.difficulty_average, r.quality_average, r.fa_username, r.fa_at]));
  }
}

/** The service's raw layout ids by the numeric id the app stores, from the reference rows the stream already kept. */
async function layoutRawIds(db: Db): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (const r of await db.all<{ data: string }>("SELECT data FROM kilter_rows WHERE object_type = 'product_layouts' GROUP BY object_id")) {
    const row = JSON.parse(r.data) as Record<string, unknown>;
    const raw = String(row.product_layout_uuid ?? "");
    if (raw) out.set(intId(raw), raw);
  }
  return out;
}

/** Every layout's stats are fetched again after this long: a climb's grade changes slowly, and the response is large. */
export const LAYOUT_STATS_EVERY_MS = 7 * 86_400_000;

/**
 * Fills `climb_stats` for a whole layout in one request. Without this, only the curated, logged and opened climbs have a grade,
 * so the rest of a Kilter board looks like ungraded projects in the lists, filters and suggestions.
 */
async function pullLayoutStats(db: Db, access: string, layoutId: string, f: typeof fetch, totals: Record<string, number>, now = Date.now()): Promise<void> {
  const key = `kilter_layout_stats_at:${layoutId}`;
  if (now - (Number(await getMeta(db, key)) || 0) < LAYOUT_STATS_EVERY_MS) return;
  const stats = await kilterLayoutStats(access, layoutId, f);
  await storeStats(db, stats);
  totals.climb_stats = (totals.climb_stats ?? 0) + stats.length;
  await setMeta(db, key, String(now));
}

/** The user's own logs replace the local ones, so a log deleted elsewhere is gone here too. */
async function pullLogs(db: Db, access: string, f: typeof fetch, totals: Record<string, number>): Promise<void> {
  const logs = await kilterLogs(access, f);
  const { ascents, bids } = mapLogs(logs);
  await db.transaction(async () => {
    await db.run("DELETE FROM ascents WHERE user_id = ?", [KILTER_LOCAL_USER]);
    await db.run("DELETE FROM bids WHERE user_id = ?", [KILTER_LOCAL_USER]);
    await applySync(db, { ascents, bids });
  });
  totals.logs = logs.length;
  // A logged climb's grade is shown in the logbook, so its stats are fetched even when no list has asked for them.
  const need = await db.all<{ climb_uuid: string }>(
    `SELECT DISTINCT l.climb_uuid FROM (SELECT climb_uuid FROM ascents UNION SELECT climb_uuid FROM bids) l
     WHERE NOT EXISTS (SELECT 1 FROM climb_stats s WHERE s.climb_uuid = l.climb_uuid)`);
  await fetchStats(db, access, need.map((r) => r.climb_uuid), f);
}

/** How many stat requests run at once. */
const STAT_PARALLEL = 4;

/**
 * Fetches and stores the stats of these climbs (all their angles). The service's ids are case-sensitive: the spelling the climb
 * arrived with is tried first, then lower case, then upper.
 */
export async function fetchStats(db: Db, access: string, uuids: string[], f: typeof fetch = fetch): Promise<number> {
  let stored = 0;
  const queue = [...uuids];
  const raws = new Map((await db.all<{ uuid: string; raw: string }>("SELECT uuid, raw FROM kilter_climb_ids")).map((r) => [r.uuid, r.raw]));
  const one = async (id: string) => {
    for (const spelling of new Set([raws.get(id) ?? id.toLowerCase(), id.toLowerCase(), id])) {
      const list = await kilterClimbStats(access, spelling, f);
      if (list.length) {
        await storeStats(db, list);
        stored += list.length;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(STAT_PARALLEL, queue.length) }, async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) await one(id);
  }));
  return stored;
}

/** A climb's stats are asked for again after this long. */
export const STAT_RECHECK_MS = 24 * 3_600_000;

/**
 * Fetches one climb's stats when they have not been asked for lately (the climb screen calls this). Returns true when it stored any,
 * so the caller reloads.
 */
export async function refreshClimbStats(db: Db, access: string, uuid: string, f: typeof fetch = fetch, now = Date.now()): Promise<boolean> {
  const id = uuid.toUpperCase();
  const last = (await db.all<{ checked_at: number }>("SELECT checked_at FROM kilter_stat_checks WHERE uuid = ?", [id]))[0]?.checked_at;
  if (last !== undefined && now - last < STAT_RECHECK_MS) return false;
  const stored = await fetchStats(db, access, [id], f);
  await db.run("INSERT OR REPLACE INTO kilter_stat_checks (uuid, checked_at) VALUES (?, ?)", [id, now]);
  return stored > 0;
}

/** How often the list of deleted climbs is fetched again. */
export const ACTIONS_EVERY_MS = 6 * 3_600_000;

/** Applies the service's list of deleted climbs and climbs taken back to draft, so they leave the lists without a full pass. */
async function pullActions(db: Db, access: string, f: typeof fetch, totals: Record<string, number>, now = Date.now()): Promise<void> {
  if (now - (Number(await getMeta(db, "kilter_actions_at")) || 0) < ACTIONS_EVERY_MS) return;
  const actions = await kilterClimbActions(access, f);
  const ids = (a: string) => actions.filter((x) => x.action === a).map((x) => [x.climbUuid.toUpperCase()]);
  const deleted = ids("DELETED");
  await db.transaction(async () => {
    if (deleted.length) {
      await db.batch("DELETE FROM climbs WHERE uuid = ?", deleted);
      await db.batch("DELETE FROM climb_stats WHERE climb_uuid = ?", deleted);
    }
    const drafts = ids("CHANGED_TO_DRAFT");
    if (drafts.length) await db.batch("UPDATE climbs SET is_draft = 1 WHERE uuid = ?", drafts);
    await setMeta(db, "kilter_actions_at", String(now));
  });
  totals.removed = deleted.length;
}

/** The curated climbs' stats come in one response; fetched on the first sync and then weekly. */
async function pullCurated(db: Db, access: string, f: typeof fetch, totals: Record<string, number>): Promise<void> {
  const at = Number(await getMeta(db, "kilter_curated_at")) || 0;
  if (Date.now() - at < 7 * 86_400_000) return;
  const stats = await kilterCuratedStats(access, f);
  await db.transaction(async () => { await storeStats(db, stats); });
  totals.climb_stats = (totals.climb_stats ?? 0) + stats.length;
  await setMeta(db, "kilter_curated_at", String(Date.now()));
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
    await pullLogs(db, tokens.access, opts.fetch ?? fetch, totals);
    await pullCurated(db, tokens.access, opts.fetch ?? fetch, totals);
    const rawLayouts = await layoutRawIds(db);
    const holdMap = await holdPlacementMap(db);
    await remapClimbFrames(db, holdMap);
    for (const t of await targets(db)) {
      if (!(await pullClimbs(db, tokens.access, t, holdMap, opts, deadline, totals, () => { page++; report(true); }))) return { page, totals, more: true };
      for (const layoutId of t.layouts) {
        const raw = rawLayouts.get(layoutId);
        if (raw) await pullLayoutStats(db, tokens.access, raw, opts.fetch ?? fetch, totals);
      }
    }
    // After the climbs, so a climb the list removes is not put back by a page.
    await pullActions(db, tokens.access, opts.fetch ?? fetch, totals);
  } catch (e) {
    if (opts.signal?.aborted) return { page, totals, more: true };
    throw e;
  }
  report(false);
  return { page, totals, more: false };
}
