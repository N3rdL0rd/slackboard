import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "./db";
import type { KilterClimb } from "./kilterApi";
import { convertFrames, hashId, intId, localStamp, mapClimbs, mapLogs, mapReference, serverStamp, type KilterTables } from "./kilterMap";
import { CLIMB_PAGE, STREAM_IDLE_MS, TAIL_OVERLAP, syncKilter } from "./kilterSync";
import { openNodeDb } from "./nodeDb";
import { ensureSchema } from "./schema";

// Made-up data in the shapes the service sends. No real accounts or climbs.
const tables = (): KilterTables => ({
  products: [{ id: "Kilter Board Original", product_name: "Kilter Board Original", password: null, min_count_in_climb_frame: 2, max_count_in_climb_frame: 35, default_min_angle: 0, default_max_angle: 10, default_angle_increments: 5 }],
  product_layouts: [
    { id: "10", product_layout_uuid: "10", product_name: "Kilter Board Original", edge_left: 0, edge_right: 144, edge_bottom: 0, edge_top: 156, description: "with Kickboard", image_path: "product_layouts/product_layout_10.png", is_listed: 1, created_at: "2025-11-24 20:00:47.082104Z" },
    { id: "aaaa-bbbb", product_layout_uuid: "aaaa-bbbb", product_name: "Odd Board", edge_left: 0, edge_right: 8, edge_bottom: 0, edge_top: 8, description: "", image_path: "x.png", is_listed: 0, created_at: "2026-01-01 00:00:00Z" },
  ],
  // x 4 and 140 mirror each other about 72; x 72 mirrors itself (so has no partner); x 50 has no partner.
  mounting_holes: [
    { id: "1", mounting_hole_uuid: "1", product_name: "Kilter Board Original", x: 4, y: 8 },
    { id: "2", mounting_hole_uuid: "2", product_name: "Kilter Board Original", x: 140, y: 8 },
    { id: "3", mounting_hole_uuid: "3", product_name: "Kilter Board Original", x: 72, y: 8 },
    { id: "4", mounting_hole_uuid: "4", product_name: "Kilter Board Original", x: 50, y: 20 },
  ],
  holds: [{ hold_id: 1033, hold_set_name: "MAINLINE" }, { hold_id: 1034, hold_set_name: "AUXILIARY" }],
  hold_sets: [{ hold_set_name: "MAINLINE", hold_set_value: 1 }, { hold_set_name: "AUXILIARY", hold_set_value: 2 }],
  hold_placements: [
    { hold_placement_id: 3406, product_layout_uuid: "10", mounting_hole_uuid: "1", hold_id: 1033, default_placement_type: "middle", led_position: 0 },
    { hold_placement_id: 3407, product_layout_uuid: "10", mounting_hole_uuid: "2", hold_id: 1033, default_placement_type: "start", led_position: 1 },
    { hold_placement_id: 3408, product_layout_uuid: "10", mounting_hole_uuid: "3", hold_id: 1034, default_placement_type: "foot", led_position: 2 },
  ],
  placement_types: [
    { placement_type: "start", short_ref: 12, name: "Start", led_color: "00FF00", screen_color: "00DD00" },
    { placement_type: "middle", short_ref: 13, name: "Middle", led_color: "00FFFF", screen_color: "00FFFF" },
    { placement_type: "blue", short_ref: 41, name: "Blue", led_color: "0000FF", screen_color: "0000FF" },
  ],
  climb_beta_links: [{ climb_uuid: "ABC", link: "https://example.com/b", foreign_username: "x", angle: 30, thumbnail: null, created_at: "2023-02-04T19:18:16.175469Z" }],
});

const climb = (n: number, over: Partial<KilterClimb> = {}): KilterClimb => ({
  climbUuid: `c${String(n).padStart(4, "0")}`, climbConcat: "h3406p13h3407p12", name: `Climb ${n}`, description: "", edgeLeft: 4, edgeRight: 140, edgeBottom: 8, edgeTop: 20, frameCount: 1, framesPace: 0,
  userUuid: "279329", username: "setter", productName: "Kilter Board Original", productLayoutUuid: "10", allowMatch: true, isDraft: false, isListed: true, accumulatedHoldSetValue: 3,
  createdAt: "2023-05-23T17:42:45.445592Z", updatedAt: "2023-05-23T17:42:45.445592Z", ...over,
});

describe("kilter mapping", () => {
  it("maps logs: a topped log is a send at the rated grade, an untopped one is attempts", () => {
    const base = { climbUuid: "c1", angle: 40, attempts: 3, createdAt: "2026-04-01T17:42:10.123456Z", currentDifficultyId: 17 };
    const { ascents, bids } = mapLogs([
      { ...base, logUuid: "a", topped: true, climbRating: { difficultyGradeId: 18, rating: 3, comment: "nice" } },
      { ...base, logUuid: "b", topped: true },
      { ...base, logUuid: "c", topped: false, attempts: 0 },
    ]);
    expect(ascents.map((a) => [a.uuid, a.difficulty, a.quality, a.comment, a.bid_count, a.user_id])).toEqual([["a", 18, 3, "nice", 3, 1], ["b", 17, 0, "", 3, 1]]);
    expect(bids.map((b) => [b.uuid, b.bid_count])).toEqual([["c", 1]]);
    expect(ascents[0].climbed_at).toBe(localStamp("2026-04-01T17:42:10.123456Z"));
  });

  it("keeps numeric ids, hashes the rest the same way every time, and converts frames and stamps", () => {
    expect(intId("10")).toBe(10);
    expect(intId("aaaa-bbbb")).toBe(hashId("aaaa-bbbb"));
    expect(hashId("MAINLINE")).toBe(hashId("MAINLINE"));
    expect(hashId("MAINLINE")).toBeGreaterThan(0);
    expect(convertFrames("h1338p12h1302p13")).toBe("p1338r12p1302r13");
    expect(convertFrames("h1338p12h1302p13", 10, new Map([[10, new Map([[1338, 3406], [1302, 3407]])]]))).toBe("p3406r12p3407r13");
    expect(serverStamp("2023-05-23T17:42:45.445592Z")).toBe("2023-05-23 17:42:45.445592");
  });

  it("maps a layout onto the Aurora tables: roles, leds, mirrors, sets and angles", () => {
    const r = mapReference(tables()) as Record<string, Record<string, unknown>[]>;
    expect(r.placement_roles.map((p) => [p.id, p.position, p.name])).toEqual([[12, 1, "start"], [13, 2, "middle"], [41, 12, "blue"]]);
    expect(r.leds.map((l) => [l.id, l.position])).toEqual([[3406, 0], [3407, 1], [3408, 2]]);
    expect(r.placements.find((p) => p.id === 3408)).toMatchObject({ layout_id: 10, hole_id: 3, set_id: hashId("AUXILIARY"), default_placement_role_id: null });
    expect(r.placements.find((p) => p.id === 3407)).toMatchObject({ set_id: hashId("MAINLINE"), default_placement_role_id: 12 });
    expect(r.holes.map((h) => [h.id, h.mirrored_hole_id])).toEqual([[1, 2], [2, 1], [3, null], [4, null]]);
    expect(r.sets.map((s) => [s.name, s.hsm])).toEqual([["MAINLINE", 1], ["AUXILIARY", 2]]);
    expect(r.products_angles.map((a) => a.angle)).toEqual([0, 5, 10]);
    expect(r.layouts.map((l) => [l.id, l.name, l.is_mirrored, l.is_listed])).toEqual([[10, "Kilter Board Original", true, true], [hashId("aaaa-bbbb"), "Odd Board", false, false]]);
    expect(r.product_sizes[0]).toMatchObject({ id: 10, edge_right: 144, name: "with Kickboard", image_filename: "product_layouts/product_layout_10.png" });
    expect(r.product_sizes_layouts_sets).toHaveLength(2);
    expect(r.beta_links[0]).toMatchObject({ climb_uuid: "ABC", created_at: "2023-02-04 19:18:16.175469" });
  });

  it("maps a climb: layout, setter, no-match flag and frames", () => {
    expect(mapClimbs([climb(1, { allowMatch: false, userUuid: "0a389929-f173-409f-803d-27d9cc7304e6" })])[0]).toMatchObject({
      uuid: "c0001", layout_id: 10, frames: "p3406r13p3407r12", is_nomatch: true, hsm: 3, created_at: "2023-05-23 17:42:45.445592", setter_id: hashId("0a389929-f173-409f-803d-27d9cc7304e6"),
    });
    const placed = mapClimbs([climb(1)], new Map([[10, new Map([[3406, 999], [3407, 1000]])]]))[0];
    expect(placed.frames).toBe("p999r13p1000r12");
  });
});

/** A fake service: the identity server, the portal's climb paging and the sync stream. */
function service(opts: { all: () => KilterClimb[]; ps?: () => { bucket: string; next: string; ops: unknown[] }[]; logs?: () => unknown[]; stats?: Record<string, unknown[]>; layoutStats?: Record<string, unknown[]>; curated?: unknown[]; actions?: unknown[] }) {
  const log: { url: string; body?: Record<string, unknown> }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (url.includes("openid-connect") ? Object.fromEntries(new URLSearchParams(String(init.body))) : JSON.parse(String(init.body))) : undefined;
    log.push({ url, body });
    if (url.includes("openid-connect")) {
      const payload = Buffer.from(JSON.stringify({ sub: "user-1", preferred_username: "me" })).toString("base64url");
      return Response.json({ access_token: `h.${payload}.s`, refresh_token: "r1", expires_in: 14400 });
    }
    if (url.endsWith("/api/logs")) return Response.json(opts.logs?.() ?? []);
    if (url.endsWith("/climbs/customactions")) return Response.json(opts.actions ?? []);
    if (url.endsWith("/climbs/curated")) return Response.json({ climbs: [], climbStats: opts.curated ?? [] });
    if (url.includes("/climb-stat/all/")) return Response.json(opts.layoutStats?.[decodeURIComponent(url.split("/climb-stat/all/")[1])] ?? []);
    if (url.includes("/climb-stat/")) return Response.json(opts.stats?.[decodeURIComponent(url.split("/climb-stat/")[1])] ?? []);
    if (url.endsWith("/count")) return Response.json(opts.all().length);
    if (url.includes("/climbdetails/")) return Response.json(opts.all().slice(Number(body.offset), Number(body.offset) + Number(body.limit)));
    if (url.endsWith("/sync/stream")) {
      const lines = [{ checkpoint: { last_op_id: "9", buckets: [{ bucket: "global[]", count: 1 }] } }];
      for (const m of opts.ps?.() ?? []) lines.push({ data: { bucket: m.bucket, data: m.ops, next_after: m.next } } as never);
      lines.push({ checkpoint_complete: { last_op_id: "9" } } as never);
      // Like the real service the connection stays open after the checkpoint.
      return new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(new TextEncoder().encode(`${JSON.stringify(l)}\n`)); } }));
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { f, log };
}

const put = (type: string, row: Record<string, unknown>, id = String(row.id ?? row.hold_placement_id ?? row.hold_id ?? row.hold_set_name ?? row.placement_type ?? row.product_layout_uuid)) => ({ op: "PUT", object_type: type, object_id: id, data: row });
const streamOps = (t: KilterTables) => [{ bucket: "global[]", next: "100", ops: Object.entries(t).flatMap(([type, list]) => list.map((row) => put(type, row))) }];

let db: Db;
beforeEach(async () => {
  db = openNodeDb();
  await ensureSchema(db);
  await db.run("INSERT INTO walls (uuid, user_id, name, product_id, is_adjustable, angle, layout_id, product_size_id, hsm, serial_number, created_at) VALUES ('w', 1, 'Home', 1, 1, 40, 10, 10, 3, NULL, NULL)");
});
afterEach(() => vi.useRealTimers());
const session = { token: "refresh-1", userId: 1, provider: "kilter" };
const climbIds = async () => (await db.all<{ uuid: string }>("SELECT uuid FROM climbs ORDER BY uuid")).map((r) => r.uuid);

describe("syncKilter", () => {
  it("fills the reference tables from the stream and the climbs of the user's layouts only", async () => {
    const all = [climb(1), climb(2), climb(3, { productLayoutUuid: "8" })];
    const s = service({ all: () => all, ps: () => streamOps(tables()) });
    const res = await syncKilter(db, { ...session, token: "refresh-sync-1" }, { fetch: s.f });
    expect(res.more).toBe(false);
    expect(await climbIds()).toEqual(["C0001", "C0002"]);
    expect(await db.all("SELECT id, name FROM layouts WHERE id = 10")).toEqual([{ id: 10, name: "Kilter Board Original" }]);
    expect(await db.all("SELECT COUNT(*) AS n FROM placements")).toEqual([{ n: 3 }]);
    expect(await db.all("SELECT frames FROM climbs WHERE uuid = 'C0001'")).toEqual([{ frames: "p3406r13p3407r12" }]);
    const first = s.log.find((l) => l.url.endsWith("/sync/stream"))!;
    expect(first.body).toMatchObject({ buckets: [], raw_data: false });
    expect(s.log.find((l) => l.url.endsWith("/edges/count"))!.body).toMatchObject({ productName: "Kilter Board Original", edgeLeft: 0, edgeRight: 144, edgeBottom: 0, edgeTop: 156 });
  });

  it("asks the stream only for what is newer, and a second pass fetches just the tail of the climbs", async () => {
    const all = Array.from({ length: CLIMB_PAGE + 10 }, (_, i) => climb(i));
    const s = service({ all: () => all, ps: () => streamOps(tables()) });
    await syncKilter(db, { ...session, token: "refresh-sync-2" }, { fetch: s.f });
    expect((await climbIds()).length).toBe(all.length);
    s.log.length = 0;
    all.push(climb(5000), climb(5001));
    await syncKilter(db, { ...session, token: "refresh-sync-2" }, { fetch: s.f });
    const pages = s.log.filter((l) => l.url.endsWith("/edges"));
    expect(pages).toHaveLength(1);
    expect(pages[0].body!.offset).toBe(all.length - 2 - TAIL_OVERLAP);
    expect(s.log.find((l) => l.url.endsWith("/sync/stream"))!.body!.buckets).toEqual([{ name: "global[]", after: "100" }]);
    expect(await climbIds()).toContain("C5001");
  });

  it("stops at the deadline with more to do and carries on from where it stopped", async () => {
    const all = Array.from({ length: CLIMB_PAGE * 2 + 1 }, (_, i) => climb(i));
    const s = service({ all: () => all, ps: () => streamOps(tables()) });
    // The first page "takes" longer than the deadline: the clock is moved on when it is asked for.
    vi.useFakeTimers({ toFake: ["Date"] });
    let pages = 0;
    const slow = (async (...a: Parameters<typeof fetch>) => {
      if (String(a[0]).endsWith("/edges") && ++pages === 1) vi.setSystemTime(Date.now() + 1000);
      return s.f(...a);
    }) as typeof fetch;
    const part = await syncKilter(db, { ...session, token: "refresh-sync-3" }, { fetch: slow, deadlineMs: 500 });
    vi.useRealTimers();
    expect(part.more).toBe(true);
    const have = (await climbIds()).length;
    expect(have).toBeGreaterThan(0);
    expect(have).toBeLessThan(all.length);
    const done = await syncKilter(db, { ...session, token: "refresh-sync-3" }, { fetch: s.f });
    expect(done.more).toBe(false);
    expect((await climbIds()).length).toBe(all.length);
  });

  it("removes a climb the service no longer has once a full pass has gone through", async () => {
    const all = [climb(1), climb(2), climb(3)];
    const s = service({ all: () => all, ps: () => streamOps(tables()) });
    await syncKilter(db, { ...session, token: "refresh-sync-4" }, { fetch: s.f });
    all.splice(1, 1);
    // The next pass is a full one when the count went down.
    await syncKilter(db, { ...session, token: "refresh-sync-4" }, { fetch: s.f });
    expect(await climbIds()).toEqual(["C0001", "C0003"]);
  });

  it("replaces the user's logs, and fetches the stats of logged climbs trying the spelling the service uses", async () => {
    const all = [climb(1, { climbUuid: "ABCDEF0123456789ABCDEF0123456789" }), climb(2)];
    const log = (id: string, uuid: string, topped: boolean) => ({ logUuid: id, climbUuid: uuid, angle: 40, attempts: 2, topped, currentDifficultyId: 17, createdAt: "2026-04-01T17:42:10.123456Z" });
    const stat = (uuid: string) => ({ climbUuid: uuid, angle: 40, ascentCount: 4, currentDifficultyId: 17, difficultyAverage: 16.5, qualityAverage: 2.5, officialKilterDifficulty: 18, faUsername: "fa", faAt: "2020-01-02T03:04:05Z" });
    let logs = [log("l1", "ABCDEF0123456789ABCDEF0123456789", true), log("l2", "c0002", false)];
    // The service knows the first climb by its upper-case spelling and the second by lower case.
    const s = service({ all: () => all, ps: () => streamOps(tables()), logs: () => logs, stats: { ABCDEF0123456789ABCDEF0123456789: [stat("ABCDEF0123456789ABCDEF0123456789")], c0002: [stat("c0002")] } });
    await syncKilter(db, { ...session, token: "refresh-sync-6" }, { fetch: s.f });
    expect(await db.all("SELECT uuid FROM ascents")).toEqual([{ uuid: "l1" }]);
    expect(await db.all("SELECT uuid FROM bids")).toEqual([{ uuid: "l2" }]);
    expect(await db.all("SELECT climb_uuid, display_difficulty, benchmark_difficulty, fa_username FROM climb_stats ORDER BY climb_uuid")).toEqual([
      { climb_uuid: "ABCDEF0123456789ABCDEF0123456789", display_difficulty: 17, benchmark_difficulty: 18, fa_username: "fa" },
      { climb_uuid: "C0002", display_difficulty: 17, benchmark_difficulty: 18, fa_username: "fa" },
    ]);
    expect(await db.all("SELECT uuid, raw FROM kilter_climb_ids")).toEqual([{ uuid: "C0002", raw: "c0002" }]);
    logs = [log("l1", "ABCDEF0123456789ABCDEF0123456789", true)];
    await syncKilter(db, { ...session, token: "refresh-sync-6" }, { fetch: s.f });
    expect(await db.all("SELECT uuid FROM bids")).toHaveLength(0);
  });

  it("fetches a whole layout's stats once a week so every Kilter climb has a grade", async () => {
    const all = [climb(1), climb(2)];
    const stat = (uuid: string) => ({ climbUuid: uuid, angle: 40, ascentCount: 4, currentDifficultyId: 17, difficultyAverage: 16.5, qualityAverage: 2.5, officialKilterDifficulty: 18, faUsername: "fa", faAt: "2020-01-02T03:04:05Z" });
    const s = service({ all: () => all, ps: () => streamOps(tables()), layoutStats: { "10": [stat("c0001"), stat("c0002")] } });
    await syncKilter(db, { ...session, token: "refresh-sync-8" }, { fetch: s.f });
    expect(await db.all("SELECT COUNT(*) AS n FROM climb_stats")).toEqual([{ n: 2 }]);
    expect(s.log.some((l) => l.url.endsWith("/climb-stat/all/10"))).toBe(true);
    s.log.length = 0;
    await syncKilter(db, { ...session, token: "refresh-sync-8" }, { fetch: s.f });
    expect(s.log.some((l) => l.url.includes("/climb-stat/all/"))).toBe(false);
  });

  it("removes climbs the service says were deleted and hides ones taken back to draft", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const all = [climb(1), climb(2), climb(3)];
    const actions: unknown[] = [];
    const s = service({ all: () => all, ps: () => streamOps(tables()), actions });
    await syncKilter(db, { ...session, token: "refresh-sync-7" }, { fetch: s.f });
    expect(await climbIds()).toEqual(["C0001", "C0002", "C0003"]);
    // Same count, so the next pass is only a tail pass and would never notice: the list does.
    all[0] = climb(4);
    actions.push({ climbUuid: "c0001", action: "DELETED", createdAt: "2026-06-02T08:27:57Z" }, { climbUuid: "c0003", action: "CHANGED_TO_DRAFT", createdAt: "2026-06-03T08:27:57Z" });
    vi.setSystemTime(Date.now() + 7 * 3_600_000);
    const res = await syncKilter(db, { ...session, token: "refresh-sync-7" }, { fetch: s.f });
    expect(res.totals.removed).toBe(1);
    expect(await db.all("SELECT uuid, is_draft FROM climbs ORDER BY uuid")).toEqual([{ uuid: "C0002", is_draft: 0 }, { uuid: "C0003", is_draft: 1 }, { uuid: "C0004", is_draft: 0 }]);
  });

  it("empties only the bucket a CLEAR arrives in", async () => {
    const circuit = (id: string) => put("circuits", { circuit_uuid: id, name: id, is_public: 1, user_uuid: "u", created_at: "2026-01-01 00:00:00Z", updated_at: "2026-01-01 00:00:00Z" }, id);
    const first = service({ all: () => [], ps: () => [
      ...streamOps(tables()),
      { bucket: 'highlighted_circuits["a"]', next: "5", ops: [circuit("a")] },
      { bucket: 'highlighted_circuits["b"]', next: "6", ops: [circuit("b")] },
    ] });
    await syncKilter(db, { ...session, token: "refresh-sync-8" }, { fetch: first.f });
    expect(await db.all("SELECT uuid FROM circuits ORDER BY uuid")).toEqual([{ uuid: "a" }, { uuid: "b" }]);
    const clear = service({ all: () => [], ps: () => [{ bucket: 'highlighted_circuits["b"]', next: "7", ops: [{ op: "CLEAR" }, circuit("c")] }] });
    await syncKilter(db, { ...session, token: "refresh-sync-8" }, { fetch: clear.f });
    expect(await db.all("SELECT uuid FROM circuits ORDER BY uuid")).toEqual([{ uuid: "a" }, { uuid: "c" }]);
    expect(await db.all("SELECT id FROM placements WHERE id = 3408")).toHaveLength(1);
  });

  it("carries on without fresh reference data when the stream goes quiet, but fails a first download that does", async () => {
    const all = [climb(1)];
    const s = service({ all: () => all, ps: () => streamOps(tables()) });
    await syncKilter(db, { ...session, token: "refresh-sync-9" }, { fetch: s.f });
    // A service that never answers the request, and one that answers and then says nothing.
    const deaf = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input).endsWith("/sync/stream") ? new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))) : s.f(input, init))) as typeof fetch;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const unanswered = syncKilter(db, { ...session, token: "refresh-sync-9" }, { fetch: deaf });
    await vi.advanceTimersByTimeAsync(STREAM_IDLE_MS + 1);
    expect((await unanswered).totals.stalled).toBe(1);
    vi.useRealTimers();
    const quiet = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input).endsWith("/sync/stream") ? new Response(new ReadableStream({ start() {} })) : s.f(input, init))) as typeof fetch;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const later = syncKilter(db, { ...session, token: "refresh-sync-9" }, { fetch: quiet });
    await vi.advanceTimersByTimeAsync(STREAM_IDLE_MS + 1);
    const res = await later;
    vi.useRealTimers();
    expect(res.more).toBe(false);
    expect(res.totals.stalled).toBe(1);
    expect(await climbIds()).toEqual(["C0001"]);

    // With nothing downloaded yet there is nothing to carry on with.
    const fresh = openNodeDb();
    await ensureSchema(fresh);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const first = syncKilter(fresh, { ...session, token: "refresh-sync-10" }, { fetch: quiet });
    const failed = expect(first).rejects.toThrow("stopped answering");
    await vi.advanceTimersByTimeAsync(STREAM_IDLE_MS + 1);
    await failed;
  });

  it("applies removals from the stream", async () => {
    const t = tables();
    const s = service({ all: () => [], ps: () => streamOps(t) });
    await syncKilter(db, { ...session, token: "refresh-sync-5" }, { fetch: s.f });
    expect(await db.all("SELECT id FROM placements WHERE id = 3408")).toHaveLength(1);
    const gone = service({ all: () => [], ps: () => [{ bucket: "global[]", next: "101", ops: [{ op: "REMOVE", object_type: "hold_placements", object_id: "3408" }] }] });
    await syncKilter(db, { ...session, token: "refresh-sync-5" }, { fetch: gone.f });
    expect(await db.all("SELECT id FROM placements WHERE id = 3408")).toHaveLength(0);
    expect(await db.all("SELECT id FROM placements WHERE id = 3407")).toHaveLength(1);
  });
});

describe("refreshClimbStats", () => {
  it("fetches a climb's stats once a day, remembering a climb that has none", async () => {
    const { refreshClimbStats, STAT_RECHECK_MS } = await import("./kilterSync");
    const stat = { climbUuid: "abc", angle: 40, ascentCount: 1, currentDifficultyId: 15, difficultyAverage: 15, qualityAverage: 2 };
    const s = service({ all: () => [], stats: { abc: [stat] } });
    const asked = () => s.log.filter((l) => l.url.includes("/climb-stat/")).length;
    expect(await refreshClimbStats(db, "tok", "ABC", s.f, 1000)).toBe(true);
    expect(await db.all("SELECT display_difficulty FROM climb_stats WHERE climb_uuid = 'ABC'")).toEqual([{ display_difficulty: 15 }]);
    const first = asked();
    expect(await refreshClimbStats(db, "tok", "ABC", s.f, 2000)).toBe(false);
    expect(asked()).toBe(first);
    // A climb nobody has logged has no stats: it is asked about under every spelling once, then left alone for a day.
    expect(await refreshClimbStats(db, "tok", "NONE", s.f, 3000)).toBe(false);
    const afterNone = asked();
    expect(await refreshClimbStats(db, "tok", "NONE", s.f, 4000)).toBe(false);
    expect(asked()).toBe(afterNone);
    expect(await refreshClimbStats(db, "tok", "ABC", s.f, 1000 + STAT_RECHECK_MS + 1)).toBe(true);
  });
});
