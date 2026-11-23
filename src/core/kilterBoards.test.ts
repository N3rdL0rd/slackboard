import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./db";
import { deleteKilterWall, kilterGymProfile, kilterGyms, saveKilterWall } from "./kilterBoards";
import { hashId, mapReference } from "./kilterMap";
import { openNodeDb } from "./nodeDb";
import { ensureSchema } from "./schema";
import { applySync } from "./sync";

let db: Db;
beforeEach(async () => {
  db = openNodeDb();
  await ensureSchema(db);
  await applySync(db, mapReference({
    products: [{ product_name: "Kilter Board Original", default_min_angle: 0, default_max_angle: 70, default_angle_increments: 5 }],
    product_layouts: [{ product_layout_uuid: "10", product_name: "Kilter Board Original", edge_left: 0, edge_right: 144, edge_bottom: 0, edge_top: 156, description: "", image_path: "p.png", is_listed: 1, created_at: "2025-01-01 00:00:00Z" }],
    mounting_holes: [{ id: "1", mounting_hole_uuid: "1", product_name: "Kilter Board Original", x: 4, y: 8 }, { id: "2", mounting_hole_uuid: "2", product_name: "Kilter Board Original", x: 8, y: 8 }],
    holds: [{ hold_id: 1, hold_set_name: "MAINLINE" }, { hold_id: 2, hold_set_name: "AUXILIARY" }],
    hold_sets: [{ hold_set_name: "MAINLINE", hold_set_value: 1 }, { hold_set_name: "AUXILIARY", hold_set_value: 2 }],
    hold_placements: [
      { hold_placement_id: 11, product_layout_uuid: "10", mounting_hole_uuid: "1", hold_id: 1, default_placement_type: "middle", led_position: 0 },
      { hold_placement_id: 12, product_layout_uuid: "10", mounting_hole_uuid: "2", hold_id: 2, default_placement_type: "middle", led_position: 1 },
    ],
    placement_types: [],
  }));
  const put = (type: string, id: string, row: Record<string, unknown>) => db.run("INSERT INTO kilter_rows (bucket, object_type, object_id, data) VALUES ('global_gyms[]', ?, ?, ?)", [type, id, JSON.stringify(row)]);
  await put("gyms", "g1", { gym_uuid: "g1", name: "Boulder Barn", latitude: 51.5, longitude: -0.1, is_listed: 1, city: "London", address: "1 Road" });
  await put("gyms", "g2", { gym_uuid: "g2", name: "No Boards Gym", latitude: 1, longitude: 2, is_listed: 1 });
  await put("walls", "w1", { wall_uuid: "w1", name: "OG", gym_uuid: "g1", product_layout_uuid: "10", is_adjustable: 1, angle: 45, serial_number: "752001", accumulated_hold_set_value: 3, is_listed: 1 });
  await put("walls", "w2", { wall_uuid: "w2", name: "Gone", gym_uuid: "g1", product_layout_uuid: "10", is_adjustable: 1, angle: 45, is_listed: 0 });
  await put("walls", "w3", { wall_uuid: "w3", name: "Unknown layout", gym_uuid: "g1", product_layout_uuid: "999", is_adjustable: 0, angle: 20, is_listed: 1 });
});

describe("kilter boards", () => {
  it("saves a board with the mask of its sets, edits it in place and deletes it", async () => {
    const sets = (await db.all<{ id: number }>("SELECT id FROM sets ORDER BY id")).map((s) => s.id);
    const uuid = await saveKilterWall(db, { name: "Home", isAdjustable: true, angle: 40, layoutId: 10, productSizeId: 10, setIds: sets });
    expect(await db.all("SELECT name, user_id, product_id, layout_id, hsm, angle FROM walls")).toEqual([{ name: "Home", user_id: 1, product_id: 1, layout_id: 10, hsm: 3, angle: 40 }]);
    expect(await db.all("SELECT COUNT(*) AS n FROM walls_sets")).toEqual([{ n: 2 }]);
    const made = (await db.all<{ created_at: string }>("SELECT created_at FROM walls"))[0].created_at;
    await saveKilterWall(db, { uuid, name: "Garage", isAdjustable: false, angle: 35, layoutId: 10, productSizeId: 10, setIds: [hashId("MAINLINE")], serial: "9" });
    expect(await db.all("SELECT name, hsm, angle, is_adjustable, serial_number, created_at FROM walls")).toEqual([{ name: "Garage", hsm: 1, angle: 35, is_adjustable: 0, serial_number: "9", created_at: made }]);
    expect(await db.all("SELECT COUNT(*) AS n FROM walls_sets")).toEqual([{ n: 1 }]);
    await deleteKilterWall(db, uuid);
    expect(await db.all("SELECT uuid FROM walls")).toEqual([]);
    expect(await db.all("SELECT wall_uuid FROM walls_sets")).toEqual([]);
  });

  it("lists gyms that have a board, and a gym's boards that this database can draw", async () => {
    const gyms = await kilterGyms(db);
    expect(gyms.map((g) => g.name)).toEqual(["Boulder Barn"]);
    const profile = (await kilterGymProfile(db, gyms[0]))!;
    expect(profile).toMatchObject({ name: "Boulder Barn", city: "London", address: "1 Road" });
    expect(profile.walls).toEqual([{ uuid: "w1", name: "OG", productId: 1, isAdjustable: true, angle: 45, layoutId: 10, productSizeId: 10, hsm: 3, serial: "752001", setIds: [hashId("MAINLINE"), hashId("AUXILIARY")].sort((a, b) => a - b) }]);
  });
});
