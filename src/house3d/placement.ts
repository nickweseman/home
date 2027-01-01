/** Decides where every tracker asset goes. The tracker's room field always beats the config default. */
import type { AssetListItem } from "../../shared/types";
import type { HouseConfig, InstancePlacement, PlacementConfig, Side, StructureKind } from "./config";
import { buildWalls, getSpace, massTopY, matchRoom, rectEdge, round2 } from "./layout";
import type { Space, Wall } from "./layout";

export type Mount = "floor" | "wall" | "ceiling";
/** Object sizes in feet, used for wall snapping, clamping and keeping auto-placed objects apart. */
export const OBJECT_SPECS: Record<string, { w: number; d: number; h: number; mount: Mount; y: number }> = {
  refrigerator: { w: 3, d: 2.6, h: 5.9, mount: "floor", y: 0 },
  dishwasher: { w: 2, d: 2.1, h: 3, mount: "floor", y: 0 },
  "oven-range": { w: 2.5, d: 2.2, h: 3.1, mount: "floor", y: 0 },
  microwave: { w: 2.5, d: 1.3, h: 1.4, mount: "wall", y: 5 },
  "garbage-disposal": { w: 0.8, d: 0.8, h: 1.3, mount: "wall", y: 1.1 },
  washer: { w: 2.3, d: 2.5, h: 3.3, mount: "floor", y: 0 },
  dryer: { w: 2.3, d: 2.5, h: 3.3, mount: "floor", y: 0 },
  "water-heater": { w: 2, d: 2, h: 5.2, mount: "floor", y: 0 },
  "hvac-system": { w: 3, d: 3, h: 3.1, mount: "floor", y: 0 },
  "air-handler": { w: 2.2, d: 2.2, h: 5.6, mount: "floor", y: 0 },
  "breaker-panel": { w: 1.3, d: 0.35, h: 2.4, mount: "wall", y: 3.4 },
  "main-water-shutoff": { w: 1, d: 0.9, h: 1.3, mount: "wall", y: 1.2 },
  "eufy-lock": { w: 0.35, d: 0.25, h: 0.75, mount: "wall", y: 3.2 },
  "eufy-doorbell": { w: 0.3, d: 0.2, h: 0.8, mount: "wall", y: 3.9 },
  "rachio-sprinkler": { w: 0.9, d: 0.3, h: 0.9, mount: "wall", y: 3.8 },
  "nest-thermostat": { w: 0.6, d: 0.2, h: 0.6, mount: "wall", y: 4.6 },
  "smoke-co-detectors": { w: 0.7, d: 0.7, h: 0.25, mount: "ceiling", y: 0 },
  "deco-mesh": { w: 0.5, d: 0.5, h: 0.8, mount: "wall", y: 2.6 },
  "yolink-water-sensor": { w: 0.5, d: 0.5, h: 0.2, mount: "floor", y: 0 },
  generic: { w: 1.6, d: 1.6, h: 1.6, mount: "floor", y: 0 },
};
export const specFor = (kind: string) => OBJECT_SPECS[kind] ?? OBJECT_SPECS.generic;
const SIDE_ROT: Record<Side, number> = { back: 0, left: Math.PI / 2, front: Math.PI, right: -Math.PI / 2 };

export interface ResolvedInstance {
  kind: string; spaceId: string; level: number; outdoor: boolean;
  /** Base centre of the object in house feet; rotY in radians, 0 faces the street. */
  x: number; y: number; z: number; rotY: number;
}
export interface ResolvedAsset {
  assetId: string;
  objectName: string;
  /** db-room: the tracker's room decided it. config: the placement table did. fallback: neither knew this asset. */
  source: "db-room" | "config" | "fallback";
  spaceId: string | null;
  spaceName: string;
  /** Set when the tracker has a room this house config does not know. */
  unmatchedRoom: string | null;
  structure: StructureKind | null;
  /** First instance is the one the camera flies to and the card is about. */
  instances: ResolvedInstance[];
  anchor: { x: number; y: number; z: number; level: number; outdoor: boolean };
}

interface Box { x0: number; x1: number; z0: number; z1: number; mount: Mount; level: number }
function footprint(i: ResolvedInstance): Box {
  const s = specFor(i.kind);
  const turned = Math.abs(Math.sin(i.rotY)) > 0.7;
  const w = (turned ? s.d : s.w) / 2, d = (turned ? s.w : s.d) / 2;
  return { x0: i.x - w, x1: i.x + w, z0: i.z - d, z1: i.z + d, mount: s.mount, level: i.level };
}
const hits = (a: Box, b: Box, pad = 0.15) =>
  a.level === b.level && a.mount === b.mount && a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

function againstWall(space: Space, kind: string, wall: Side, at: number, y?: number): ResolvedInstance {
  const s = specFor(kind);
  const e = rectEdge(space, wall);
  const along = clamp(e.a + at, e.a + s.w / 2 + 0.1, e.b - s.w / 2 - 0.1);
  const off = s.d / 2 + 0.34;
  const inward = wall === "back" || wall === "left" ? off : -off;
  return {
    kind, spaceId: space.id, level: space.level, outdoor: space.outdoor,
    x: e.axis === "x" ? along : e.line + inward, z: e.axis === "x" ? e.line + inward : along,
    y: heightIn(space, kind, y), rotY: SIDE_ROT[wall],
  };
}
function heightIn(space: Space, kind: string, y?: number) {
  const s = specFor(kind);
  return space.y + (s.mount === "ceiling" ? space.height - s.h - (y ?? 0) : y ?? s.y);
}
function freeIn(space: Space, kind: string, x: number, z: number, y?: number, rotDeg = 0): ResolvedInstance {
  const s = specFor(kind);
  const turned = Math.abs(Math.sin((rotDeg * Math.PI) / 180)) > 0.7;
  const w = (turned ? s.d : s.w) / 2 + 0.3, d = (turned ? s.w : s.d) / 2 + 0.3;
  return {
    kind, spaceId: space.id, level: space.level, outdoor: space.outdoor,
    x: clamp(space.x + x, space.x + w, space.x + space.w - w), z: clamp(space.z + z, space.z + d, space.z + space.d - d),
    y: heightIn(space, kind, y), rotY: (rotDeg * Math.PI) / 180,
  };
}

/** Turns one config entry into a position, or null when the room or door no longer exists. */
export function resolveInstance(cfg: HouseConfig, p: InstancePlacement, kind: string): ResolvedInstance | null {
  if (p.door) {
    const door = cfg.exteriorDoors.find((d) => d.id === p.door);
    const room = door && getSpace(cfg, door.room);
    if (!door || !room) return null;
    const e = rectEdge(room, door.side);
    const sign = door.side === "front" || door.side === "left" ? 1 : -1;
    const along = e.a + door.at * (e.b - e.a) + (p.dx ?? 0) * sign;
    const out = (door.side === "front" || door.side === "right" ? 1 : -1) * (specFor(kind).d / 2 + 0.34);
    return {
      kind, spaceId: room.id, level: room.level, outdoor: true,
      x: e.axis === "x" ? along : e.line + out, z: e.axis === "x" ? e.line + out : along,
      y: room.y + (p.y ?? specFor(kind).y), rotY: SIDE_ROT[door.side] + Math.PI,
    };
  }
  const space = p.room ? getSpace(cfg, p.room) : null;
  if (!space) return null;
  if (p.wall) return againstWall(space, kind, p.wall, p.at ?? (p.wall === "back" || p.wall === "front" ? space.w : space.d) / 2, p.y);
  return freeIn(space, kind, p.x ?? space.w / 2, p.z ?? space.d / 2, p.y, p.rot ?? 0);
}

/** Finds a free spot for an object in a room the config has no exact position for. */
export function autoPlace(cfg: HouseConfig, space: Space, kind: string, taken: ResolvedInstance[], walls: Wall[]): ResolvedInstance {
  const s = specFor(kind);
  const boxes = taken.map(footprint);
  const centre = freeIn(space, kind, space.w / 2, space.d / 2);
  if (s.mount === "ceiling") return centre;
  const blockedByHouse = (i: ResolvedInstance) => space.outdoor && cfg.masses.some((m) => i.x > m.x - 1 && i.x < m.x + m.w + 1 && i.z > m.z - 1 && i.z < m.z + m.d + 1);
  for (const side of ["back", "right", "left", "front"] as Side[]) {
    const e = rectEdge(space, side);
    const openings = walls
      .filter((w) => w.level === space.level && w.axis === e.axis && Math.abs(w.line - e.line) < 0.01)
      .flatMap((w) => w.openings)
      .filter((o) => o.kind !== "window" || o.sill < (s.mount === "wall" ? s.y + s.h : s.h));
    for (let at = s.w / 2 + 0.4; at <= e.b - e.a - s.w / 2 - 0.3; at += 0.5) {
      const c = e.a + at;
      if (openings.some((o) => c + s.w / 2 > o.a - 0.3 && c - s.w / 2 < o.b + 0.3)) continue;
      const spot = againstWall(space, kind, side, at);
      if (!blockedByHouse(spot) && !boxes.some((b) => hits(footprint(spot), b))) return spot;
    }
  }
  return centre;
}

const FALLBACK_SPACE: Record<string, string[]> = {
  appliance: ["kitchen", "laundry"], system: ["garage", "utility"], smart: ["hallway", "living"], location: ["garage", "utility"],
};

type PlaceableAsset = Pick<AssetListItem, "id" | "category" | "room" | "model_object_name">;

/**
 * Order of precedence: tracker room, then placement table, then a guess by category.
 * When the tracker room and the table agree, the table's exact spot is used.
 */
export function resolvePlacements(cfg: HouseConfig, assets: readonly PlaceableAsset[]): Map<string, ResolvedAsset> {
  const walls = buildWalls(cfg);
  const out = new Map<string, ResolvedAsset>();
  const taken: ResolvedInstance[] = [];
  const pending: Array<{ r: ResolvedAsset; space: Space; kind: string; extras: ResolvedInstance[] }> = [];

  for (const asset of [...assets].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = asset.model_object_name;
    const entry: PlacementConfig | undefined = Object.hasOwn(cfg.placements, key) ? cfg.placements[key] : undefined;
    const kind = entry?.kind ?? (Object.hasOwn(OBJECT_SPECS, key) ? key : "generic");
    const dbSpaceId = matchRoom(cfg, asset.room);
    const r: ResolvedAsset = {
      assetId: asset.id, objectName: key, source: dbSpaceId ? "db-room" : entry ? "config" : "fallback",
      spaceId: dbSpaceId ?? entry?.room ?? null, spaceName: "", unmatchedRoom: asset.room?.trim() && !dbSpaceId ? asset.room.trim() : null,
      structure: entry?.structure ?? null, instances: [], anchor: { x: 0, y: 0, z: 0, level: 1, outdoor: false },
    };
    out.set(asset.id, r);

    if (r.structure) {
      r.anchor = structureAnchor(cfg, r.structure, r.spaceId, walls);
      r.spaceName = r.structure === "blinds" || r.structure === "garage-door" ? getSpace(cfg, r.spaceId ?? "")?.name ?? "" : "Exterior";
      continue;
    }
    const extras = (entry?.extras ?? [])
      .map((e) => resolveInstance(cfg, e, e.kind ?? kind))
      .filter((i): i is ResolvedInstance => i !== null);

    const tableSpot = entry && (!dbSpaceId || dbSpaceId === entry.room) ? resolveInstance(cfg, entry, kind) : null;
    // A tracker room that matches one of the extra copies promotes that copy.
    const promoted = !tableSpot && dbSpaceId ? extras.findIndex((e) => e.spaceId === dbSpaceId && e.kind === kind) : -1;
    if (tableSpot) r.instances = [tableSpot, ...extras];
    else if (promoted >= 0) r.instances = [extras[promoted], ...extras.filter((_, i) => i !== promoted)];
    else {
      const space = [dbSpaceId, entry?.room, ...(FALLBACK_SPACE[asset.category] ?? []), cfg.rooms[0]?.id]
        .map((id) => (id ? getSpace(cfg, id) : null)).find((s) => s !== null);
      if (space) {
        r.spaceId = space.id;
        taken.push(...extras);
        pending.push({ r, space, kind, extras });
      }
      continue;
    }
    taken.push(...r.instances);
  }
  for (const { r, space, kind, extras } of pending) {
    const spot = autoPlace(cfg, space, kind, taken, walls);
    taken.push(spot);
    r.instances = [spot, ...extras];
  }
  for (const r of out.values()) {
    const first = r.instances[0];
    if (!first) continue;
    r.spaceId = first.spaceId;
    r.spaceName = getSpace(cfg, first.spaceId)?.name ?? "";
    r.anchor = { x: first.x, y: first.y + specFor(first.kind).h / 2, z: first.z, level: first.level, outdoor: first.outdoor };
  }
  return out;
}

function structureAnchor(cfg: HouseConfig, s: StructureKind, spaceId: string | null, walls: Wall[]): ResolvedAsset["anchor"] {
  const main = cfg.masses[0];
  const top = massTopY(cfg, main);
  if (s === "roof") return { x: main.x + main.w / 2, y: top + (main.d / 4) * main.roof.pitch, z: main.z + main.d * 0.78, level: cfg.levels.length + 1, outdoor: true };
  if (s === "gutters") return { x: main.x + main.w * 0.2, y: top, z: main.z + main.d + main.roof.overhang, level: cfg.levels.length + 1, outdoor: true };
  const room = spaceId ? getSpace(cfg, spaceId) : null;
  const found = walls.flatMap((w) => w.openings.map((o) => ({ w, o })))
    .filter(({ o }) => (s === "garage-door" ? o.kind === "garage" : o.window?.blinds === true));
  const hit = found.find(({ o }) => (o.window?.room ?? o.door?.room) === spaceId) ?? found[0];
  if (!hit) return { x: main.x + main.w / 2, y: (room?.y ?? 0) + 4, z: main.z + main.d / 2, level: room?.level ?? 1, outdoor: false };
  const mid = (hit.o.a + hit.o.b) / 2;
  const base = getSpace(cfg, hit.o.window?.room ?? hit.o.door?.room ?? "")?.y ?? 0;
  return {
    x: hit.w.axis === "x" ? mid : hit.w.line, z: hit.w.axis === "x" ? hit.w.line : mid,
    y: base + (hit.o.sill + hit.o.head) / 2, level: hit.w.level, outdoor: s === "garage-door",
  };
}

/** Converts a dropped object back into a config entry: snapped to a wall when close, otherwise a free position. */
export function placementFromDrop(space: Space, kind: string, x: number, z: number, y: number | undefined, rotY: number): InstancePlacement {
  const s = specFor(kind);
  const gaps: Array<[Side, number]> = [
    ["back", z - space.z], ["front", space.z + space.d - z], ["left", x - space.x], ["right", space.x + space.w - x],
  ];
  const [wall, gap] = gaps.reduce((a, b) => (b[1] < a[1] ? b : a));
  const height = y === undefined ? {} : { y: round2(y) };
  if (s.mount === "wall" || (s.mount === "floor" && gap < s.d / 2 + 1.5 && s.w > 0.6)) {
    return { room: space.id, wall, at: round2(wall === "back" || wall === "front" ? x - space.x : z - space.z), ...height };
  }
  const rot = Math.round((rotY * 180) / Math.PI);
  return { room: space.id, x: round2(x - space.x), z: round2(z - space.z), ...height, ...(rot ? { rot } : {}) };
}
