/**
 * House config: types, validation and the built-in default.
 *
 * All distances are FEET. Coordinates read like a floor plan held with the
 * street at the bottom: x grows to the right, z grows toward the street, and
 * (0,0) is the back-left corner of the main house.
 */
import rawDefault from "./house.config.json";

export type Side = "back" | "front" | "left" | "right";
export const SIDES: readonly Side[] = ["back", "front", "left", "right"];

export const ROOM_KINDS = [
  "living", "kitchen", "dining", "office", "entry", "stairs", "hall", "powder", "closet", "utility",
  "laundry", "mudroom", "garage", "bedroom", "bath", "loft",
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export interface LevelConfig { id: string; name: string; wallHeight: number }
export interface RoofConfig { style: "hip" | "gable" | "flat"; ridge: "x" | "z"; pitch: number; overhang: number }
export interface MassConfig {
  id: string; name: string; x: number; z: number; w: number; d: number; levels: number; roof: RoofConfig;
}
export interface RoomConfig {
  id: string; name: string; level: number; x: number; z: number; w: number; d: number;
  kind: RoomKind; floor: string; aliases?: string[];
}
export interface InteriorDoorConfig { between: [string, string]; open?: boolean; at?: number; width?: number }
export interface ExteriorDoorConfig {
  id: string; room: string; side: Side; at: number; width: number; height: number;
  kind: "front" | "glass" | "garage"; color?: string;
}
export interface WindowConfig {
  room: string; side: Side; at: number; width: number; sill: number; height: number; blinds?: boolean;
}
export type StructureKind = "roof" | "gutters" | "garage-door" | "blinds";
export interface InstancePlacement {
  /** Which 3D object to draw; defaults to the placement key. */
  kind?: string;
  room?: string;
  /** Stand against this wall, `at` feet from its left/back end, facing into the room. */
  wall?: Side;
  at?: number;
  /** Or: free position in feet from the room's back-left corner. Omit both for the room centre. */
  x?: number;
  z?: number;
  /** Height above the room floor in feet. */
  y?: number;
  /** Rotation in degrees (free positions only). 0 faces the street. */
  rot?: number;
  /** Or: attach to an exterior door, `dx` feet right of its centre seen from outside. */
  door?: string;
  dx?: number;
}
export interface PlacementConfig extends InstancePlacement {
  structure?: StructureKind;
  extras?: InstancePlacement[];
}
export interface TreeConfig { x: number; z: number; size: number; kind: "oak" | "round" | "pine" | "crepe" }
export interface SprinklerZoneConfig { id: string; name: string; x: number; z: number; w: number; d: number }
export interface BookmarkConfig {
  id: string; label: string; target: string; view: string; azimuth: number; elevation: number; distance: number;
}
export const COLOR_KEYS = [
  "brick", "siding", "trim", "interiorWall", "roof", "roofAlt", "gutter", "grass", "grassAlt", "concrete",
  "fence", "leaf", "leafAlt", "trunk", "glass",
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export interface HouseConfig {
  version: 1;
  name: string;
  /** false = the layout is invented. Set true once it matches the real house to drop the notice. */
  verified: boolean;
  site: { latitude: number; frontFaces: number };
  lot: { x: number; z: number; w: number; d: number };
  foundation: number;
  slab: number;
  levels: LevelConfig[];
  masses: MassConfig[];
  rooms: RoomConfig[];
  doors: InteriorDoorConfig[];
  exteriorDoors: ExteriorDoorConfig[];
  windows: WindowConfig[];
  colors: Record<ColorKey, string>;
  yard: {
    street: boolean; car: boolean; mailbox: boolean; fenceHeight: number;
    patio: { w: number; d: number; at: number } | null;
    trees: TreeConfig[];
    sprinklerZones: SprinklerZoneConfig[];
  };
  blindsSchedule: { open: number; close: number };
  wifiRadius: number;
  bookmarks: BookmarkConfig[];
  placements: Record<string, PlacementConfig>;
}

/** Outdoor areas and the attic are computed from the lot and footprint; they can be used like rooms in placements. */
export const ZONE_IDS = ["front-yard", "back-yard", "left-yard", "right-yard", "attic"] as const;
export type ZoneId = (typeof ZONE_IDS)[number];
export const MIN_ROOM_FT = 3;
const EPS = 0.01;

export type ParseResult =
  | { ok: true; config: HouseConfig; warnings: string[] }
  | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Validates untrusted JSON (the config file, a pasted config, or a saved device layout). Never throws. */
export function parseHouseConfig(input: unknown): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (m: string) => void errors.push(m);

  const num = (o: Obj, key: string, where: string, min = -1000, max = 1000, optional = false) => {
    const v = o[key];
    if (v === undefined && optional) return;
    if (typeof v !== "number" || !Number.isFinite(v)) err(`${where}.${key} must be a number`);
    else if (v < min || v > max) err(`${where}.${key} must be between ${min} and ${max} (got ${v})`);
  };
  const str = (o: Obj, key: string, where: string, optional = false) => {
    const v = o[key];
    if (v === undefined && optional) return;
    if (typeof v !== "string" || v.trim() === "") err(`${where}.${key} must be text`);
  };
  const oneOf = (o: Obj, key: string, where: string, allowed: readonly unknown[], optional = false) => {
    if (o[key] === undefined && optional) return;
    if (!allowed.includes(o[key])) err(`${where}.${key} must be one of: ${allowed.join(", ")}`);
  };
  const color = (o: Obj, key: string, where: string, optional = false) => {
    if (o[key] === undefined && optional) return;
    if (typeof o[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(o[key] as string)) err(`${where}.${key} must be a color like #aabbcc`);
  };
  const list = (o: Obj, key: string, where: string): Obj[] => {
    const v = o[key];
    if (!Array.isArray(v)) {
      err(`${where}.${key} must be a list`);
      return [];
    }
    return v.filter((item, i) => {
      if (isObj(item)) return true;
      err(`${where}.${key}[${i}] must be an object`);
      return false;
    }) as Obj[];
  };
  const section = (o: Obj, key: string): Obj => {
    if (isObj(o[key])) return o[key] as Obj;
    err(`${key} must be an object`);
    return {};
  };

  if (!isObj(input)) return { ok: false, errors: ["House config must be a JSON object"] };
  const c = input;
  if (c.version !== 1) err("version must be 1");
  str(c, "name", "config");
  if (typeof c.verified !== "boolean") err("verified must be true or false");
  num(section(c, "site"), "latitude", "site", -66, 66);
  num(section(c, "site"), "frontFaces", "site", 0, 360);
  const lot = section(c, "lot");
  num(lot, "x", "lot"); num(lot, "z", "lot"); num(lot, "w", "lot", 10, 600); num(lot, "d", "lot", 10, 600);
  num(c, "foundation", "config", 0, 6);
  num(c, "slab", "config", 0.2, 3);

  const levels = list(c, "levels", "config");
  if (levels.length < 1 || levels.length > 4) err("levels must list 1 to 4 floors");
  levels.forEach((l, i) => { str(l, "id", `levels[${i}]`); str(l, "name", `levels[${i}]`); num(l, "wallHeight", `levels[${i}]`, 7, 20); });

  const masses = list(c, "masses", "config");
  if (masses.length === 0) err("masses needs at least one block (the main house)");
  masses.forEach((m, i) => {
    const w = `masses[${i}]`;
    str(m, "id", w); str(m, "name", w); num(m, "x", w); num(m, "z", w); num(m, "w", w, MIN_ROOM_FT, 300); num(m, "d", w, MIN_ROOM_FT, 300);
    num(m, "levels", w, 1, Math.max(1, levels.length));
    if (!Number.isInteger(m.levels)) err(`${w}.levels must be a whole number`);
    const r = isObj(m.roof) ? m.roof : (err(`${w}.roof must be an object`), {});
    oneOf(r, "style", `${w}.roof`, ["hip", "gable", "flat"]);
    oneOf(r, "ridge", `${w}.roof`, ["x", "z"]);
    num(r, "pitch", `${w}.roof`, 0, 2); num(r, "overhang", `${w}.roof`, 0, 6);
  });

  const rooms = list(c, "rooms", "config");
  const roomIds = new Set<string>();
  rooms.forEach((r, i) => {
    const w = typeof r.id === "string" ? `room "${r.id}"` : `rooms[${i}]`;
    str(r, "id", w); str(r, "name", w); num(r, "x", w); num(r, "z", w);
    num(r, "w", w, MIN_ROOM_FT, 300); num(r, "d", w, MIN_ROOM_FT, 300);
    num(r, "level", w, 1, Math.max(1, levels.length));
    if (!Number.isInteger(r.level)) err(`${w}.level must be a whole number`);
    oneOf(r, "kind", w, ROOM_KINDS); color(r, "floor", w);
    if (r.aliases !== undefined && !(Array.isArray(r.aliases) && r.aliases.every((a) => typeof a === "string"))) err(`${w}.aliases must be a list of names`);
    if (typeof r.id === "string") {
      if (roomIds.has(r.id)) err(`room id "${r.id}" is used twice`);
      if ((ZONE_IDS as readonly string[]).includes(r.id)) err(`room id "${r.id}" is reserved for an outdoor area or the attic`);
      roomIds.add(r.id);
    }
  });
  const placeIds = new Set<string>([...roomIds, ...ZONE_IDS]);
  const needRoom = (id: unknown, where: string, allowZones = false) => {
    if (typeof id !== "string" || !(allowZones ? placeIds : roomIds).has(id)) err(`${where} refers to unknown room "${String(id)}"`);
  };

  list(c, "doors", "config").forEach((d, i) => {
    const w = `doors[${i}]`;
    if (!Array.isArray(d.between) || d.between.length !== 2) err(`${w}.between must name two rooms`);
    else d.between.forEach((id) => needRoom(id, w));
    if (d.open !== undefined && typeof d.open !== "boolean") err(`${w}.open must be true or false`);
    num(d, "at", w, 0, 1, d.open === true); num(d, "width", w, 1, 60, d.open === true);
  });
  const doorIds = new Set<string>();
  list(c, "exteriorDoors", "config").forEach((d, i) => {
    const w = `exteriorDoors[${i}]`;
    str(d, "id", w); needRoom(d.room, w); oneOf(d, "side", w, SIDES); num(d, "at", w, 0, 1); num(d, "width", w, 1, 60);
    num(d, "height", w, 3, 20); oneOf(d, "kind", w, ["front", "glass", "garage"]); color(d, "color", w, true);
    if (typeof d.id === "string") doorIds.add(d.id);
  });
  list(c, "windows", "config").forEach((d, i) => {
    const w = `windows[${i}]`;
    needRoom(d.room, w); oneOf(d, "side", w, SIDES); num(d, "at", w, 0, 1); num(d, "width", w, 0.5, 60);
    num(d, "sill", w, 0, 20); num(d, "height", w, 0.5, 20);
    if (d.blinds !== undefined && typeof d.blinds !== "boolean") err(`${w}.blinds must be true or false`);
  });

  const colors = section(c, "colors");
  COLOR_KEYS.forEach((k) => color(colors, k, "colors"));

  const yard = section(c, "yard");
  for (const k of ["street", "car", "mailbox"]) if (typeof yard[k] !== "boolean") err(`yard.${k} must be true or false`);
  num(yard, "fenceHeight", "yard", 0, 12);
  if (yard.patio !== null) {
    const p = isObj(yard.patio) ? yard.patio : (err("yard.patio must be an object or null"), {});
    num(p, "w", "yard.patio", 1, 200); num(p, "d", "yard.patio", 1, 200); num(p, "at", "yard.patio");
  }
  list(yard, "trees", "yard").forEach((t, i) => {
    const w = `yard.trees[${i}]`;
    num(t, "x", w); num(t, "z", w); num(t, "size", w, 0.1, 5); oneOf(t, "kind", w, ["oak", "round", "pine", "crepe"]);
  });
  list(yard, "sprinklerZones", "yard").forEach((z, i) => {
    const w = `yard.sprinklerZones[${i}]`;
    str(z, "id", w); str(z, "name", w); num(z, "x", w); num(z, "z", w); num(z, "w", w, 1, 400); num(z, "d", w, 1, 400);
  });

  const blinds = section(c, "blindsSchedule");
  num(blinds, "open", "blindsSchedule", 0, 24); num(blinds, "close", "blindsSchedule", 0, 24);
  num(c, "wifiRadius", "config", 1, 300);

  const views = ["exterior", "xray", "roofless", ...levels.map((_, i) => `floor-${i + 1}`)];
  list(c, "bookmarks", "config").forEach((b, i) => {
    const w = `bookmarks[${i}]`;
    str(b, "id", w); str(b, "label", w); oneOf(b, "view", w, views);
    if (b.target !== "house") needRoom(b.target, w, true);
    num(b, "azimuth", w, -360, 360); num(b, "elevation", w, 2, 89); num(b, "distance", w, 5, 400);
  });

  const placements = section(c, "placements");
  const checkInstance = (p: Obj, w: string) => {
    if (p.room !== undefined) needRoom(p.room, w, true);
    oneOf(p, "wall", w, SIDES, true);
    for (const k of ["at", "x", "z", "y", "rot", "dx"]) num(p, k, w, -400, 400, true);
    str(p, "kind", w, true);
    if (p.door !== undefined && !(typeof p.door === "string" && doorIds.has(p.door))) err(`${w}.door refers to unknown exterior door "${String(p.door)}"`);
  };
  for (const [key, p] of Object.entries(placements)) {
    const w = `placement "${key}"`;
    if (!isObj(p)) { err(`${w} must be an object`); continue; }
    checkInstance(p, w);
    oneOf(p, "structure", w, ["roof", "gutters", "garage-door", "blinds"], true);
    if (p.structure === undefined && p.room === undefined) err(`${w}.room is required`);
    if (p.extras !== undefined) list(p, "extras", w).forEach((e, i) => {
      if (e.room === undefined) err(`${w}.extras[${i}].room is required`);
      checkInstance(e, `${w}.extras[${i}]`);
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  const config = structuredClone(input) as unknown as HouseConfig;
  // Geometry problems draw oddly but safely, so they warn rather than block.
  for (const r of config.rooms) {
    if (!findMass(config, r)) warnings.push(`Room "${r.name}" is not fully inside any house block`);
  }
  for (let i = 0; i < config.rooms.length; i++) {
    for (let j = i + 1; j < config.rooms.length; j++) {
      const a = config.rooms[i], b = config.rooms[j];
      if (a.level !== b.level) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oz = Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z);
      if (ox > EPS && oz > EPS) warnings.push(`Rooms "${a.name}" and "${b.name}" overlap`);
    }
  }
  return { ok: true, config, warnings };
}

export function findMass(cfg: Pick<HouseConfig, "masses">, r: RoomConfig): MassConfig | null {
  return cfg.masses.find((m) =>
    r.level <= m.levels && r.x >= m.x - EPS && r.z >= m.z - EPS &&
    r.x + r.w <= m.x + m.w + EPS && r.z + r.d <= m.z + m.d + EPS) ?? null;
}

let cachedDefault: HouseConfig | null = null;
/** The config shipped in house.config.json. A broken file is caught by tests before it can deploy. */
export function defaultHouseConfig(): HouseConfig {
  if (!cachedDefault) {
    const parsed = parseHouseConfig(rawDefault);
    if (!parsed.ok) throw new Error(`house.config.json is invalid: ${parsed.errors.join("; ")}`);
    cachedDefault = parsed.config;
  }
  return cachedDefault;
}
