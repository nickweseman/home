import { describe, expect, it } from "vitest";
import { listAssets } from "../functions/_lib/repo";
import type { AssetListItem } from "../shared/types";
import { ZONE_IDS, defaultHouseConfig, findMass, parseHouseConfig } from "../src/house3d/config";
import type { HouseConfig } from "../src/house3d/config";
import {
  buildWalls, getSpace, matchRoom, nudgeRoomWall, resolveCollision, spaceAt, stairProgress, wallBlockers, wallPanels,
} from "../src/house3d/layout";
import { OBJECT_SPECS, placementFromDrop, resolvePlacements } from "../src/house3d/placement";
import {
  STATUS_COLORS, UNKNOWN_COLOR, ageVisual, attentionItems, blindsOpenness, dayOfYear, formatHour, heatScore, lowSunHour, matchesQuery, statusVisual, sunDirection,
} from "../src/house3d/visuals";
import { createTestDb } from "./helpers/mockD1";

const clone = (): HouseConfig => structuredClone(defaultHouseConfig());
const TODAY = "2027-01-01";

function asset(id: string, over: Partial<AssetListItem> = {}): AssetListItem {
  return {
    id, name: id, category: "appliance", room: null, manufacturer: null, model: null, serial: null, install_date: null,
    manufacture_date: null, expected_life_years: null, warranty_until: null, warranty_notes: null, manual_url: null, notes: null,
    model_object_name: id, archived: false, created_at: "", updated_at: "", status: "unknown", show_status_badge: true,
    open_watch_count: 0, next_due: null, ...over,
  };
}
async function seeded(): Promise<AssetListItem[]> {
  const h = createTestDb({ seed: true });
  try { return await listAssets(h.db, {}); } finally { h.close(); }
}

describe("house config parsing", () => {
  it("accepts the shipped config with no warnings", () => {
    const r = parseHouseConfig(clone());
    expect(r.ok && r.warnings).toEqual([]);
  });
  it("tiles each house block completely on every floor", () => {
    const cfg = clone();
    for (const m of cfg.masses) for (let level = 1; level <= m.levels; level++) {
      const area = cfg.rooms.filter((r) => r.level === level && findMass(cfg, r) === m).reduce((s, r) => s + r.w * r.d, 0);
      expect(area, `${m.id} floor ${level}`).toBeCloseTo(m.w * m.d, 3);
    }
  });
  it("reports readable errors instead of throwing", () => {
    for (const bad of [null, [], "x", {}, { version: 1 }]) expect(parseHouseConfig(bad).ok).toBe(false);
    const c = clone();
    c.rooms[0].w = -4;
    c.rooms[1].floor = "red";
    c.placements.washer.room = "nowhere";
    const r = parseHouseConfig(c);
    expect(r.ok).toBe(false);
    const text = r.ok ? "" : r.errors.join("\n");
    expect(text).toContain('room "living".w');
    expect(text).toContain('room "kitchen".floor');
    expect(text).toContain('placement "washer" refers to unknown room "nowhere"');
  });
  it("warns about overlapping rooms but still loads", () => {
    const c = clone();
    c.rooms.find((r) => r.id === "study")!.w = 14;
    const r = parseHouseConfig(c);
    expect(r.ok && r.warnings).toContain('Rooms "Study" and "Entry" overlap');
  });
});

describe("floor plan geometry", () => {
  it("places every configured door and window in a wall", () => {
    const cfg = clone();
    const openings = buildWalls(cfg).flatMap((w) => w.openings);
    expect(openings).toHaveLength(cfg.doors.length + cfg.exteriorDoors.length + cfg.windows.length);
  });
  it("gives the shared garage wall to the main house only", () => {
    const shared = buildWalls(clone()).filter((w) => w.axis === "x" && w.line === 34 && w.level === 1);
    expect(shared.map((w) => w.mass)).toEqual(["main"]);
  });
  it("cuts openings out of wall panels", () => {
    const panels = wallPanels({ a: 0, b: 10, openings: [{ id: "w", a: 4, b: 6, sill: 2, head: 7, kind: "window" }] }, 9);
    const area = panels.reduce((s, p) => s + (p.b - p.a) * (p.y1 - p.y0), 0);
    expect(area).toBe(90 - 2 * 5);
  });
  it("moves a shared wall for every room that touches it and keeps the plan gap-free", () => {
    const before = clone();
    const r = nudgeRoomWall(before, "study", "right", 1);
    if (!r.ok) throw new Error(r.reason);
    expect(r.config.rooms.find((x) => x.id === "study")!.w).toBe(13);
    expect(r.config.rooms.find((x) => x.id === "entry")).toMatchObject({ x: 13, w: 9 });
    const parsed = parseHouseConfig(r.config);
    expect(parsed.ok && parsed.warnings).toEqual([]);
    expect(before.rooms.find((x) => x.id === "study")!.w).toBe(12);
  });
  it("resizes the house and slides the garage when an outside wall moves", () => {
    const r = nudgeRoomWall(clone(), "entry", "front", 2);
    if (!r.ok) throw new Error(r.reason);
    expect(r.config.masses[0].d).toBe(36);
    expect(r.config.masses[1].z).toBe(36);
    expect(r.config.rooms.find((x) => x.id === "garage")!.z).toBe(36);
    expect(r.config.rooms.find((x) => x.id === "game-room")!.d).toBe(16);
    const parsed = parseHouseConfig(r.config);
    expect(parsed.ok && parsed.warnings).toEqual([]);
  });
  it("keeps the stairs and the stairwell above them aligned", () => {
    const r = nudgeRoomWall(clone(), "stairs", "right", 1);
    if (!r.ok) throw new Error(r.reason);
    expect(r.config.rooms.find((x) => x.id === "stairs")!.w).toBe(5);
    expect(r.config.rooms.find((x) => x.id === "stairwell")!.w).toBe(5);
  });
  it("refuses edits that would make a room too small", () => {
    expect(nudgeRoomWall(clone(), "pantry", "left", -2)).toMatchObject({ ok: false });
    expect(nudgeRoomWall(clone(), "garage", "back", 1)).toMatchObject({ ok: false });
  });
  it("lets a walker through doorways but not through walls", () => {
    const cfg = clone();
    const blockers = wallBlockers(buildWalls(cfg), 1);
    expect(resolveCollision(17, 34, 0.9, blockers)).toEqual({ x: 17, z: 34 });
    expect(Math.abs(resolveCollision(5, 34.2, 0.9, blockers).z - 34)).toBeGreaterThan(1.1);
    const stairs = getSpace(cfg, "stairs")!;
    expect(stairProgress(stairs, 34)).toBe(0);
    expect(stairProgress(stairs, 20)).toBe(1);
  });
  it("matches free-text tracker rooms", () => {
    const cfg = clone();
    // Edit mode writes these names to the tracker, so each must resolve back to itself.
    for (const id of [...cfg.rooms.map((r) => r.id), ...ZONE_IDS]) expect(matchRoom(cfg, getSpace(cfg, id)!.name), id).toBe(id);
    expect(matchRoom(cfg, " Laundry ")).toBe("laundry");
    expect(matchRoom(cfg, "MASTER BEDROOM")).toBe("primary-bedroom");
    expect(matchRoom(cfg, "Attic")).toBe("attic");
    expect(matchRoom(cfg, "backyard")).toBe("back-yard");
    expect(matchRoom(cfg, "Observatory")).toBeNull();
    expect(matchRoom(cfg, "")).toBeNull();
    expect(matchRoom(cfg, null)).toBeNull();
  });
});

describe("placement resolution", () => {
  it("gives all 22 seeded assets a table placement and a real position", async () => {
    const assets = await seeded();
    expect(assets).toHaveLength(22);
    const cfg = clone();
    const placed = resolvePlacements(cfg, assets);
    for (const a of assets) {
      const r = placed.get(a.id)!;
      expect(r.source, a.id).toBe("config");
      expect(r.structure !== null || r.instances.length > 0, a.id).toBe(true);
      expect(Number.isFinite(r.anchor.x + r.anchor.y + r.anchor.z), a.id).toBe(true);
      for (const i of r.instances) expect(OBJECT_SPECS[i.kind], i.kind).toBeDefined();
    }
  });
  it("keeps indoor objects inside their room and off each other", async () => {
    const cfg = clone();
    const all = [...resolvePlacements(cfg, await seeded()).values()].flatMap((r) => r.instances);
    for (const i of all.filter((x) => !x.outdoor)) {
      const s = getSpace(cfg, i.spaceId)!;
      expect(i.x > s.x && i.x < s.x + s.w && i.z > s.z && i.z < s.z + s.d, i.kind).toBe(true);
    }
    const floor = all.filter((i) => OBJECT_SPECS[i.kind].mount === "floor");
    for (const a of floor) for (const b of floor) {
      if (a !== b && a.level === b.level) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.kind}/${b.kind}`).toBeGreaterThan(1);
    }
  });
  it("lets the tracker room beat the config default", () => {
    const cfg = clone();
    const r = resolvePlacements(cfg, [asset("water-heater", { room: "Attic" })]).get("water-heater")!;
    expect(r).toMatchObject({ source: "db-room", spaceId: "attic", unmatchedRoom: null });
    expect(r.instances[0].y).toBeGreaterThan(18);
  });
  it("uses the exact table spot when the tracker room agrees with it", () => {
    const cfg = clone();
    const byDefault = resolvePlacements(cfg, [asset("washer")]).get("washer")!;
    const byRoom = resolvePlacements(cfg, [asset("washer", { room: "laundry room" })]).get("washer")!;
    expect(byRoom.source).toBe("db-room");
    expect(byRoom.instances).toEqual(byDefault.instances);
  });
  it("falls back to the default and reports a tracker room the config does not know", () => {
    const r = resolvePlacements(clone(), [asset("washer", { room: "Observatory" })]).get("washer")!;
    expect(r).toMatchObject({ source: "config", spaceId: "laundry", unmatchedRoom: "Observatory" });
  });
  it("separates two assets moved to the same room", () => {
    const placed = resolvePlacements(clone(), [asset("washer", { room: "Utility room" }), asset("dryer", { room: "Utility room" })]);
    const [a, b] = ["washer", "dryer"].map((id) => placed.get(id)!.instances[0]);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2);
  });
  it("still places assets added later that the table has never heard of", () => {
    const r = resolvePlacements(clone(), [asset("pool-pump", { category: "system", room: "Backyard" }), asset("constructor")]);
    expect(r.get("pool-pump")).toMatchObject({ source: "db-room", spaceId: "back-yard" });
    expect(r.get("constructor")).toMatchObject({ source: "fallback" });
    expect(r.get("constructor")!.instances[0].kind).toBe("generic");
  });
  it("promotes the copy in the tracker room for assets with several copies", () => {
    const r = resolvePlacements(clone(), [asset("smoke-co-detectors", { room: "Game room" })]).get("smoke-co-detectors")!;
    expect(r.instances[0].spaceId).toBe("game-room");
    expect(r.instances).toHaveLength(7);
  });
  it("round-trips a dropped object through the config", () => {
    const cfg = clone();
    const space = getSpace(cfg, "laundry")!;
    const entry = placementFromDrop(space, "washer", space.x + 1.7, space.z + 6, undefined, 0);
    expect(entry).toMatchObject({ room: "laundry", wall: "left", at: 6 });
    cfg.placements.washer = entry;
    expect(parseHouseConfig(cfg).ok).toBe(true);
    expect(resolvePlacements(cfg, [asset("washer")]).get("washer")!.instances[0].z).toBeCloseTo(space.z + 6);
    expect(spaceAt(cfg, space.x + 1, space.z + 1, 1)!.id).toBe("laundry");
  });
});

describe("status, heat and age colors", () => {
  it("maps each status to its fixed color and only pulses overdue", () => {
    for (const status of ["overdue", "due_soon", "ok", "unknown"] as const) {
      expect(statusVisual({ status, show_status_badge: true })).toMatchObject({ key: status, color: STATUS_COLORS[status], pulse: status === "overdue" });
    }
    expect(statusVisual({ status: null, show_status_badge: true }).color).toBe(UNKNOWN_COLOR);
    expect(statusVisual({ status: "ok", show_status_badge: false })).toMatchObject({ key: "none", color: null });
  });
  it("never scores unknown data and ranks by urgency", () => {
    expect(heatScore(asset("a"), TODAY)).toBeNull();
    const late = heatScore(asset("a", { status: "overdue", next_due: "2026-07-01" }), TODAY)!;
    const soon = heatScore(asset("a", { status: "due_soon", next_due: "2027-01-10" }), TODAY)!;
    const fine = heatScore(asset("a", { status: "ok", next_due: "2027-11-01" }), TODAY)!;
    expect(late).toBeGreaterThan(soon);
    expect(soon).toBeGreaterThan(fine);
  });
  it("keeps undated assets gray in age mode", () => {
    expect(ageVisual(asset("a", { expected_life_years: 10 }), TODAY)).toEqual({ state: "unknown", color: UNKNOWN_COLOR });
    expect(ageVisual(asset("a", { install_date: "2020-01-01" }), TODAY)).toMatchObject({ state: "no-life", years: 7 });
    expect(ageVisual(asset("a", { install_date: "2022-01-01", expected_life_years: 10 }), TODAY)).toMatchObject({ state: "known", fraction: 0.5 });
    expect(ageVisual(asset("a", { install_date: "2022-01-01", expected_life_years: 10 }), "2021-01-01").state).toBe("not-yet");
  });
  it("lists work first and keeps missing baselines separate", () => {
    const { act, needBaseline } = attentionItems([
      asset("fine", { status: "ok", next_due: "2027-12-01" }), asset("soon", { status: "due_soon", next_due: "2027-01-20" }),
      asset("late", { status: "overdue", next_due: "2026-10-01" }), asset("mystery"), asset("watched", { open_watch_count: 1 }),
      asset("panel", { category: "location", status: "ok", show_status_badge: false }),
    ], TODAY);
    expect(act.map((a) => a.id)).toEqual(["late", "soon", "watched"]);
    expect(needBaseline.map((a) => a.id)).toEqual(["mystery"]);
  });
});

describe("sun and blinds", () => {
  it("puts the noon sun in front of a south-facing house and sunrise to the right", () => {
    const noon = sunDirection(12, dayOfYear("2027-01-01"), 30, 180);
    expect(noon.y).toBeGreaterThan(0.5);
    expect(noon.z).toBeGreaterThan(0.5);
    expect(sunDirection(7.5, 80, 30, 180).x).toBeGreaterThan(0.8);
    expect(sunDirection(0, 80, 30, 180).y).toBeLessThan(0);
    expect(sunDirection(12, 1, 30, 0).z).toBeLessThan(-0.5);
  });
  it("moves sunrise and sunset with the season", () => {
    const [winter, summer] = [1, 172].map((d) => [lowSunHour(d, 30, false), lowSunHour(d, 30, true)]);
    expect(winter[0]).toBeGreaterThan(summer[0]);
    expect(winter[1]).toBeLessThan(summer[1]);
  });
  it("opens and closes blinds on schedule", () => {
    const s = { open: 7, close: 19.5 };
    expect([3, 12, 23].map((h) => blindsOpenness(h, s))).toEqual([0, 1, 0]);
    expect(blindsOpenness(7, s)).toBeCloseTo(0.5);
    expect([formatHour(0), formatHour(13.5), formatHour(24)]).toEqual(["12:00 AM", "1:30 PM", "12:00 AM"]);
  });
});

describe("search", () => {
  it("finds assets by name, place and everyday words", () => {
    const fridge = asset("refrigerator", { name: "Refrigerator" });
    for (const q of ["Refrig", " fridge ", "kitchen", ""]) expect(matchesQuery(fridge, "Kitchen", q)).toBe(true);
    expect(matchesQuery(fridge, "Kitchen", "dryer")).toBe(false);
  });
});
