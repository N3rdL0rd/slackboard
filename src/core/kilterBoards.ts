/**
 * Boards on a Kilter database. The service's own copy of a user's boards is not known yet (docs/KILTER_PROVIDER.md), so a board
 * is kept on the phone in the same `walls` table the Aurora sync fills, and gyms and their walls come from the sync stream's
 * rows. When the service's calls are known a saved board can be sent without changing anything that reads it.
 */
import { randomHex, serverTime, type SaveWallInput } from "./api";
import type { Db } from "./db";
import type { Gym, GymProfile, GymWall } from "./gyms";
import { KILTER_LOCAL_USER, KILTER_PRODUCT_ID, hashId, intId } from "./kilterMap";

type Row = Record<string, unknown>;

/** Creates a board, or changes the one with `uuid`. Its hold-set mask is the sets it has. */
export async function saveKilterWall(db: Db, input: SaveWallInput): Promise<string> {
  const uuid = input.uuid ?? randomHex();
  const sets = input.setIds.length
    ? await db.all<{ hsm: number }>(`SELECT hsm FROM sets WHERE id IN (${input.setIds.map(() => "?").join(",")})`, input.setIds)
    : [];
  const hsm = sets.reduce((mask, s) => mask | s.hsm, 0);
  await db.transaction(async () => {
    const before = await db.all<{ created_at: string | null }>("SELECT created_at FROM walls WHERE uuid = ?", [uuid]);
    await db.run("DELETE FROM walls_sets WHERE wall_uuid = ?", [uuid]);
    await db.run(
      "INSERT OR REPLACE INTO walls (uuid, user_id, name, product_id, is_adjustable, angle, layout_id, product_size_id, hsm, serial_number, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [uuid, KILTER_LOCAL_USER, input.name, KILTER_PRODUCT_ID, input.isAdjustable ? 1 : 0, input.angle, input.layoutId, input.productSizeId, hsm, input.serial ?? null, before[0]?.created_at ?? serverTime(new Date())],
    );
    if (input.setIds.length) await db.batch("INSERT OR REPLACE INTO walls_sets (wall_uuid, set_id) VALUES (?, ?)", input.setIds.map((s) => [uuid, s]));
  });
  return uuid;
}

export async function deleteKilterWall(db: Db, uuid: string): Promise<void> {
  await db.transaction(async () => {
    await db.run("DELETE FROM walls_sets WHERE wall_uuid = ?", [uuid]);
    await db.run("DELETE FROM walls WHERE uuid = ?", [uuid]);
  });
}

async function rows(db: Db, type: string): Promise<Row[]> {
  return (await db.all<{ data: string }>("SELECT data FROM kilter_rows WHERE object_type = ? GROUP BY object_id", [type])).map((r) => JSON.parse(r.data) as Row);
}

/** Gyms with a position, from the sync stream. The app's gym ids are numbers, so a gym's id is a hash of its uuid. */
export async function kilterGyms(db: Db): Promise<Gym[]> {
  const withWalls = new Set((await rows(db, "walls")).filter((w) => w.is_listed !== 0 && w.gym_uuid).map((w) => String(w.gym_uuid)));
  return (await rows(db, "gyms"))
    .filter((g) => g.is_listed !== 0 && typeof g.latitude === "number" && typeof g.longitude === "number" && g.name && withWalls.has(String(g.gym_uuid)))
    .map((g) => ({ id: hashId(String(g.gym_uuid)), username: String(g.gym_uuid), name: String(g.name), latitude: g.latitude as number, longitude: g.longitude as number }));
}

/** A gym's details and the boards it has. A board has every hold set its layout has. */
export async function kilterGymProfile(db: Db, gym: Gym): Promise<GymProfile | null> {
  const row = (await rows(db, "gyms")).find((g) => String(g.gym_uuid) === gym.username);
  if (!row) return null;
  const walls: GymWall[] = [];
  for (const w of (await rows(db, "walls")).filter((x) => String(x.gym_uuid) === gym.username && x.is_listed !== 0)) {
    const layoutId = intId(w.product_layout_uuid);
    const sets = await db.all<{ set_id: number }>("SELECT set_id FROM product_sizes_layouts_sets WHERE layout_id = ? ORDER BY set_id", [layoutId]);
    if (!(await db.all("SELECT 1 FROM layouts WHERE id = ?", [layoutId])).length) continue;
    walls.push({
      uuid: String(w.wall_uuid), name: String(w.name), productId: KILTER_PRODUCT_ID, isAdjustable: !!w.is_adjustable, angle: Number(w.angle ?? 40), layoutId, productSizeId: layoutId,
      hsm: Number(w.accumulated_hold_set_value ?? 0), serial: w.serial_number ? String(w.serial_number) : null, setIds: sets.map((s) => s.set_id),
    });
  }
  return { id: gym.id, name: gym.name, city: row.city ? String(row.city) : null, province: null, address: row.address ? String(row.address) : null, walls };
}
