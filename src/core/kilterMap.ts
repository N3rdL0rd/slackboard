/**
 * Maps the Kilter service's data onto the tables Slackboard already reads (the Aurora layout, see schema.ts), so every screen
 * works on a Kilter database unchanged. The functions here are pure; kilterSync.ts moves the data.
 *
 * The new service names things with strings where Aurora used integers. Strings that are numbers stay numbers (layout "10" is 10,
 * a mounting hole "1133" is 1133, a placement's role is its short_ref); the few that are not are mapped to a stable integer by
 * hashing, so the same string is the same id on every device and on every sync.
 *
 * Kilter's placement roles and holes are shared by all its boards, so the whole service is one Aurora "product" (id 1) and each of
 * the service's products (Original, Homewall, JUUL, ...) is a layout name.
 */
import { serverTime } from "./api";
import type { KilterClimb, KilterLog, KilterStat } from "./kilterApi";
import type { SyncResponse } from "./sync";

export const KILTER_PRODUCT_ID = 1;
export const KILTER_PRODUCT_NAME = "Kilter Board";
/** The local id of the signed-in user. The account's real id is a UUID and the database is already one file per account. */
export const KILTER_LOCAL_USER = 1;

type Row = Record<string, unknown>;
/** Rows of the service's tables as they arrive, by table name. */
export type KilterTables = Record<string, Row[]>;

/** FNV-1a, 31 bits: a stable positive integer for a string id. */
export function hashId(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h & 0x7fffffff;
}

/** An id that is already a whole number stays one; anything else is hashed. */
export const intId = (s: unknown): number => (typeof s === "number" ? s : /^\d+$/.test(String(s)) ? Number(s) : hashId(String(s)));

/** `2026-07-22T20:40:21.391856Z` and `2026-07-22 20:40:21.391856Z` to the `2026-07-22 20:40:21.391856` the rest of the app stores. */
export const serverStamp = (v: unknown): string => String(v ?? "").replace("T", " ").replace(/Z$/, "");

/** layout id -> hold id -> the layout's placement id. The service's climb frames name the physical hold, not where it sits. */
export type HoldPlacements = Map<number, Map<number, number>>;

/**
 * `h1338p12h1302p13` to `p<placement>r12p<placement>r13`: the same holds and roles in the form the app's frame codec reads.
 * Without a layout map the hold id is kept, which is what older Kilter databases and the tests use.
 */
export function convertFrames(concat: string, layoutId?: number, holdPlacements?: HoldPlacements): string {
  const map = layoutId != null ? holdPlacements?.get(layoutId) : undefined;
  return concat.replace(/h(\d+)p(\d+)/g, (_m, h, role) => {
    const placement = map?.get(Number(h));
    return `p${placement ?? h}r${role}`;
  });
}

const ROLE_ORDER: Record<string, number> = { start: 1, middle: 2, finish: 3, foot: 4 };

const rows = (t: KilterTables, name: string): Row[] => t[name] ?? [];
const bool = (v: unknown): boolean => v === true || v === 1 || v === "1";
const angles = (min: number, max: number, step: number): number[] => {
  if (!(step > 0)) return min === max ? [min] : [];
  const out: number[] = [];
  for (let a = min; a <= max; a += step) out.push(a);
  return out;
};

/** Reference tables (products, holes, layouts, sizes, LEDs, placements, sets, roles, angles, beta links, grades are in the app already). */
export function mapReference(t: KilterTables): SyncResponse {
  const products = rows(t, "products");
  const layouts = rows(t, "product_layouts");
  const mounting = rows(t, "mounting_holes");
  const holdSet = new Map(rows(t, "holds").map((h) => [Number(h.hold_id), String(h.hold_set_name)]));
  const roleOf = new Map(rows(t, "placement_types").map((p) => [String(p.placement_type), Number(p.short_ref)]));

  // Mirror partners: the hole at the reflected x and the same y, within the hole's own product (each is symmetric about its middle).
  const byProduct = new Map<string, Row[]>();
  for (const m of mounting) {
    const list = byProduct.get(String(m.product_name)) ?? [];
    list.push(m);
    byProduct.set(String(m.product_name), list);
  }
  const mirrorOf = new Map<number, number>();
  for (const list of byProduct.values()) {
    const xs = list.map((m) => Number(m.x));
    const sum = Math.min(...xs) + Math.max(...xs);
    const at = new Map(list.map((m) => [`${m.x},${m.y}`, Number(m.id)]));
    for (const m of list) {
      const other = at.get(`${sum - Number(m.x)},${m.y}`);
      if (other !== undefined && other !== Number(m.id)) mirrorOf.set(Number(m.id), other);
    }
  }

  const placements = rows(t, "hold_placements");
  const placedByLayout = new Map<string, Row[]>();
  for (const p of placements) {
    const list = placedByLayout.get(String(p.product_layout_uuid)) ?? [];
    list.push(p);
    placedByLayout.set(String(p.product_layout_uuid), list);
  }
  const productByName = new Map(products.map((p) => [String(p.product_name), p]));

  const sets = rows(t, "hold_sets").map((s) => ({ id: hashId(String(s.hold_set_name)), name: String(s.hold_set_name), hsm: Number(s.hold_set_value) }));

  const layoutRows: Row[] = [];
  const sizeRows: Row[] = [];
  const layoutSetRows: Row[] = [];
  const ledRows: Row[] = [];
  const placementRows: Row[] = [];
  for (const l of layouts) {
    const id = intId(l.product_layout_uuid);
    const placed = placedByLayout.get(String(l.product_layout_uuid)) ?? [];
    const usedSets = new Set<string>();
    let mirrored = 0;
    for (const p of placed) {
      const hole = Number(p.mounting_hole_uuid);
      const setName = holdSet.get(Number(p.hold_id));
      if (setName) usedSets.add(setName);
      if (mirrorOf.has(hole)) mirrored++;
      placementRows.push({ id: Number(p.hold_placement_id), layout_id: id, hole_id: hole, set_id: setName ? hashId(setName) : 0, default_placement_role_id: roleOf.get(String(p.default_placement_type)) ?? null });
      ledRows.push({ id: Number(p.hold_placement_id), product_size_id: id, hole_id: hole, position: Number(p.led_position) });
    }
    const product = productByName.get(String(l.product_name));
    layoutRows.push({
      id, product_id: KILTER_PRODUCT_ID, name: String(l.product_name), instagram_caption: "", is_mirrored: placed.length > 0 && mirrored * 2 > placed.length,
      is_listed: bool(l.is_listed), password: product?.password ?? null, created_at: serverStamp(l.created_at),
    });
    sizeRows.push({
      id, product_id: KILTER_PRODUCT_ID, edge_left: l.edge_left, edge_right: l.edge_right, edge_bottom: l.edge_bottom, edge_top: l.edge_top,
      name: String(l.description || l.product_name), description: String(l.description ?? ""), image_filename: String(l.image_path ?? ""), position: 0, is_listed: bool(l.is_listed),
    });
    for (const name of [...usedSets].sort()) {
      layoutSetRows.push({ id: hashId(`${l.product_layout_uuid}/${name}`), product_size_id: id, layout_id: id, set_id: hashId(name), image_filename: String(l.image_path ?? ""), is_listed: bool(l.is_listed) });
    }
  }

  const counts = products.filter((p) => p.min_count_in_climb_frame != null).map((p) => Number(p.min_count_in_climb_frame));
  const maxes = products.filter((p) => p.max_count_in_climb_frame != null).map((p) => Number(p.max_count_in_climb_frame));
  const angleSet = new Set<number>();
  for (const p of products) for (const a of angles(Number(p.default_min_angle ?? 0), Number(p.default_max_angle ?? 0), Number(p.default_angle_increments ?? 0))) angleSet.add(a);

  return {
    products: [{ id: KILTER_PRODUCT_ID, name: KILTER_PRODUCT_NAME, is_listed: true, min_count_in_frame: counts.length ? Math.min(...counts) : null, max_count_in_frame: maxes.length ? Math.max(...maxes) : null }],
    products_angles: [...angleSet].sort((a, b) => a - b).map((angle) => ({ product_id: KILTER_PRODUCT_ID, angle })),
    placement_roles: rows(t, "placement_types").map((p, i) => ({
      id: Number(p.short_ref), product_id: KILTER_PRODUCT_ID, position: ROLE_ORDER[String(p.placement_type)] ?? 10 + i, name: String(p.placement_type), full_name: String(p.name), led_color: String(p.led_color), screen_color: String(p.screen_color),
    })),
    holes: mounting.map((m) => ({ id: Number(m.id), product_id: KILTER_PRODUCT_ID, name: String(m.mounting_hole_uuid), x: m.x, y: m.y, mirrored_hole_id: mirrorOf.get(Number(m.id)) ?? null, mirror_group: 0 })),
    sets,
    layouts: layoutRows,
    product_sizes: sizeRows,
    product_sizes_layouts_sets: layoutSetRows,
    leds: ledRows,
    placements: placementRows,
    beta_links: rows(t, "climb_beta_links").map((b) => ({ climb_uuid: b.climb_uuid, link: b.link, foreign_username: b.foreign_username, angle: b.angle, thumbnail: b.thumbnail, is_listed: true, created_at: serverStamp(b.created_at) })),
  };
}

/** Climb rows for the climbs table. A climb the service lists for several layouts appears once per layout. */
export function mapClimbs(list: KilterClimb[], holdPlacements?: HoldPlacements): Row[] {
  return list.map((c) => {
    const layoutId = intId(c.productLayoutUuid);
    return {
      uuid: c.climbUuid, layout_id: layoutId, setter_id: intId(c.userUuid), setter_username: c.username ?? "", name: c.name ?? "", description: c.description ?? "",
      hsm: c.accumulatedHoldSetValue, edge_left: c.edgeLeft, edge_right: c.edgeRight, edge_bottom: c.edgeBottom, edge_top: c.edgeTop, angle: null,
      frames_count: c.frameCount, frames_pace: c.framesPace, frames: convertFrames(c.climbConcat, layoutId, holdPlacements), is_draft: c.isDraft, is_listed: c.isListed, created_at: serverStamp(c.createdAt), is_nomatch: !c.allowMatch,
    };
  });
}

/** The service stamps in UTC; the logbook here keeps the device's local time, as the Aurora service's does. */
export const localStamp = (iso: string): string => serverTime(new Date(iso));

/**
 * A topped log is a send; one that was not topped is an attempts record. A send's grade is the one the user rated it at, else the
 * climb's grade at the time; its quality is the star rating (0 when not rated).
 */
export function mapLogs(logs: KilterLog[]): { ascents: Row[]; bids: Row[] } {
  const ascents: Row[] = [];
  const bids: Row[] = [];
  for (const l of logs) {
    const base = { uuid: l.logUuid, climb_uuid: l.climbUuid, angle: l.angle, is_mirror: false, user_id: KILTER_LOCAL_USER, bid_count: Math.max(1, l.attempts ?? 1), comment: l.climbRating?.comment ?? "", climbed_at: localStamp(l.createdAt), created_at: serverStamp(l.createdAt) };
    if (l.topped) {
      ascents.push({ ...base, attempt_id: 0, quality: l.climbRating?.rating ?? 0, difficulty: l.climbRating?.difficultyGradeId ?? l.currentDifficultyId ?? 0, is_benchmark: false });
    } else {
      bids.push(base);
    }
  }
  return { ascents, bids };
}

/** A climb's stats at one angle: the displayed grade is the service's `currentDifficultyId`; the official (benchmark) grade is kept apart. */
export interface StatRow {
  climb_uuid: string;
  angle: number;
  display_difficulty: number;
  benchmark_difficulty: number | null;
  ascensionist_count: number;
  difficulty_average: number;
  quality_average: number;
  fa_username: string;
  fa_at: string;
}

export const mapStats = (list: KilterStat[]): StatRow[] =>
  list.filter((s) => s.currentDifficultyId != null).map((s) => ({
    climb_uuid: s.climbUuid.toUpperCase(), angle: s.angle, display_difficulty: s.currentDifficultyId, benchmark_difficulty: s.officialKilterDifficulty ?? null,
    ascensionist_count: s.ascentCount ?? 0, difficulty_average: s.difficultyAverage ?? s.currentDifficultyId, quality_average: s.qualityAverage ?? 0, fa_username: s.faUsername ?? "", fa_at: serverStamp(s.faAt),
  }));
