/** Pure floor-plan geometry derived from the config: walls, openings, zones, edits and walk collision. */
import { MIN_ROOM_FT, findMass } from "./config";
import type { HouseConfig, MassConfig, RoomConfig, Side, WindowConfig, ExteriorDoorConfig } from "./config";

const EPS = 0.01;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
export const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Space {
  id: string; name: string; x: number; z: number; w: number; d: number;
  /** 1-based floor; levels+1 is the attic. */
  level: number;
  y: number; height: number; outdoor: boolean; kind: string;
}

export function levelY(cfg: HouseConfig, level: number): number {
  let y = cfg.foundation;
  for (let i = 1; i < level; i++) y += (cfg.levels[i - 1]?.wallHeight ?? 0) + cfg.slab;
  return y;
}
export const levelHeight = (cfg: HouseConfig, level: number) => cfg.levels[level - 1]?.wallHeight ?? 8;
export const massTopY = (cfg: HouseConfig, m: MassConfig) => levelY(cfg, m.levels) + levelHeight(cfg, m.levels);

export function houseBounds(cfg: HouseConfig) {
  const x0 = Math.min(...cfg.masses.map((m) => m.x)), z0 = Math.min(...cfg.masses.map((m) => m.z));
  const x1 = Math.max(...cfg.masses.map((m) => m.x + m.w)), z1 = Math.max(...cfg.masses.map((m) => m.z + m.d));
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}

/** Looks up a room or a computed zone (yards, attic) as one uniform rectangle. */
export function getSpace(cfg: HouseConfig, id: string): Space | null {
  const r = cfg.rooms.find((room) => room.id === id);
  if (r) return { ...r, y: levelY(cfg, r.level), height: levelHeight(cfg, r.level), outdoor: false };
  const { lot } = cfg;
  const main = cfg.masses[0];
  const b = houseBounds(cfg);
  const yard = (name: string, x: number, z: number, x1: number, z1: number): Space => ({
    id, name, x, z, w: Math.max(1, x1 - x), d: Math.max(1, z1 - z), level: 1, y: 0, height: 9, outdoor: true, kind: "yard",
  });
  switch (id) {
    case "front-yard": return yard("Front yard", lot.x, main.z + main.d, lot.x + lot.w, lot.z + lot.d);
    case "back-yard": return yard("Backyard", lot.x, lot.z, lot.x + lot.w, b.z0);
    case "left-yard": return yard("Left side yard", lot.x, main.z, main.x, main.z + main.d);
    case "right-yard": return yard("Right side yard", main.x + main.w, main.z, lot.x + lot.w, main.z + main.d);
    case "attic": return {
      id, name: "Attic", x: main.x + main.w * 0.2, z: main.z + main.d * 0.25, w: main.w * 0.6, d: main.d * 0.5,
      level: cfg.levels.length + 1, y: massTopY(cfg, main) + 0.4, height: 6, outdoor: false, kind: "attic",
    };
    default: return null;
  }
}

const ZONE_ALIASES: Record<string, string[]> = {
  "front-yard": ["front", "outside front", "front exterior", "front lawn"],
  "back-yard": ["back", "backyard", "outside back", "patio", "back exterior", "back lawn"],
  "left-yard": ["left side yard", "left side", "side yard", "outside", "exterior", "outdoors"],
  "right-yard": ["right side yard", "right side"],
  attic: ["attic space", "roof space"],
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const loose = (s: string) => norm(s).replace(/\b(the|room|area)\b/g, "").replace(/\s+/g, " ").trim();

/** Matches the tracker's free-text room to a config room or zone: exact names and aliases first, then without filler words. */
export function matchRoom(cfg: HouseConfig, text: string | null | undefined): string | null {
  if (!text || !norm(text)) return null;
  const names: Array<[string, string[]]> = [
    ...cfg.rooms.map((r): [string, string[]] => [r.id, [r.id, r.name, ...(r.aliases ?? [])]]),
    ...Object.entries(ZONE_ALIASES).map(([id, a]): [string, string[]] => [id, [id, ...a]]),
  ];
  for (const f of [norm, loose]) {
    const wanted = f(text);
    if (!wanted) continue;
    const hit = names.find(([, list]) => list.some((n) => f(n) === wanted));
    if (hit) return hit[0];
  }
  return null;
}

export interface Opening {
  id: string; a: number; b: number; sill: number; head: number;
  kind: "door" | "open" | "window" | "front" | "glass" | "garage";
  window?: WindowConfig; door?: ExteriorDoorConfig;
}
export interface Wall {
  level: number;
  /** Direction the wall runs. An "x" wall sits at z = line and spans x from a to b. */
  axis: "x" | "z";
  line: number; a: number; b: number;
  exterior: boolean; side: Side | null; mass: string | null;
  openings: Opening[];
}

interface Edge { axis: "x" | "z"; line: number; a: number; b: number }
export function rectEdge(r: { x: number; z: number; w: number; d: number }, side: Side): Edge {
  switch (side) {
    case "back": return { axis: "x", line: r.z, a: r.x, b: r.x + r.w };
    case "front": return { axis: "x", line: r.z + r.d, a: r.x, b: r.x + r.w };
    case "left": return { axis: "z", line: r.x, a: r.z, b: r.z + r.d };
    case "right": return { axis: "z", line: r.x + r.w, a: r.z, b: r.z + r.d };
  }
}
const OPPOSITE: Record<Side, Side> = { back: "front", front: "back", left: "right", right: "left" };
const ALL_SIDES: Side[] = ["back", "front", "left", "right"];

function subtract(spans: Array<[number, number]>, a: number, b: number): Array<[number, number]> {
  return spans.flatMap(([s, e]): Array<[number, number]> => {
    if (b <= s + EPS || a >= e - EPS) return [[s, e]];
    const out: Array<[number, number]> = [];
    if (a > s + EPS) out.push([s, a]);
    if (b < e - EPS) out.push([b, e]);
    return out;
  });
}

export function sharedEdge(a: RoomConfig, b: RoomConfig): Edge | null {
  if (a.level !== b.level) return null;
  for (const side of ALL_SIDES) {
    const ea = rectEdge(a, side), eb = rectEdge(b, OPPOSITE[side]);
    if (!near(ea.line, eb.line)) continue;
    const s = Math.max(ea.a, eb.a), e = Math.min(ea.b, eb.b);
    if (e - s > 0.5) return { axis: ea.axis, line: ea.line, a: s, b: e };
  }
  return null;
}

function openingSpan(e: Edge, at: number, width: number): [number, number] {
  const w = Math.min(width, Math.max(0.5, e.b - e.a - 0.6));
  const c = Math.min(Math.max(e.a + at * (e.b - e.a), e.a + w / 2 + 0.3), e.b - w / 2 - 0.3);
  return [c - w / 2, c + w / 2];
}

/** Every wall in the house with its door and window openings. Room edges shared by two rooms become one wall. */
export function buildWalls(cfg: HouseConfig): Wall[] {
  const walls: Wall[] = [];
  cfg.masses.forEach((m, mi) => {
    for (let level = 1; level <= m.levels; level++) {
      for (const side of ALL_SIDES) {
        const e = rectEdge(m, side);
        let spans: Array<[number, number]> = [[e.a, e.b]];
        // Where a later block butts onto an earlier one, the earlier block owns the shared wall.
        for (const other of cfg.masses.slice(0, mi)) {
          if (other.levels < level) continue;
          const o = rectEdge(other, OPPOSITE[side]);
          if (near(o.line, e.line)) spans = subtract(spans, o.a, o.b);
        }
        for (const [a, b] of spans) walls.push({ level, axis: e.axis, line: e.line, a, b, exterior: true, side, mass: m.id, openings: [] });
      }
    }
  });

  const inner = new Map<string, Array<[number, number]>>();
  for (const r of cfg.rooms) {
    const m = findMass(cfg, r);
    for (const side of ALL_SIDES) {
      const e = rectEdge(r, side);
      if (m && near(rectEdge(m, side).line, e.line)) continue;
      const key = `${r.level}|${e.axis}|${round2(e.line)}`;
      inner.set(key, [...(inner.get(key) ?? []), [e.a, e.b]]);
    }
  }
  for (const [key, spans] of inner) {
    const [level, axis, line] = key.split("|");
    spans.sort((p, q) => p[0] - q[0]);
    const merged: Array<[number, number]> = [];
    for (const [a, b] of spans) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    for (const [a, b] of merged) {
      walls.push({ level: Number(level), axis: axis as "x" | "z", line: Number(line), a, b, exterior: false, side: null, mass: null, openings: [] });
    }
  }

  const attach = (level: number, e: Edge, o: Opening) => {
    const w = walls.find((wall) => wall.level === level && wall.axis === e.axis && near(wall.line, e.line) && o.a >= wall.a - EPS && o.b <= wall.b + EPS);
    if (w) w.openings.push(o);
  };
  cfg.doors.forEach((d, i) => {
    const ra = cfg.rooms.find((r) => r.id === d.between[0]), rb = cfg.rooms.find((r) => r.id === d.between[1]);
    const e = ra && rb ? sharedEdge(ra, rb) : null;
    if (!ra || !e) return;
    const h = levelHeight(cfg, ra.level);
    const [a, b] = d.open ? [e.a, e.b] : openingSpan(e, d.at ?? 0.5, d.width ?? 3);
    attach(ra.level, e, { id: `door-${i}`, a, b, sill: 0, head: d.open ? h : Math.min(7, h - 0.5), kind: d.open ? "open" : "door" });
  });
  for (const d of cfg.exteriorDoors) {
    const r = cfg.rooms.find((room) => room.id === d.room);
    if (!r) continue;
    const e = rectEdge(r, d.side);
    const [a, b] = openingSpan(e, d.at, d.width);
    attach(r.level, e, { id: d.id, a, b, sill: 0, head: Math.min(d.height, levelHeight(cfg, r.level) - 0.3), kind: d.kind, door: d });
  }
  cfg.windows.forEach((win, i) => {
    const r = cfg.rooms.find((room) => room.id === win.room);
    if (!r) return;
    const e = rectEdge(r, win.side);
    const [a, b] = openingSpan(e, win.at, win.width);
    const h = levelHeight(cfg, r.level);
    attach(r.level, e, { id: `window-${i}`, a, b, sill: win.sill, head: Math.min(win.sill + win.height, h - 0.3), kind: "window", window: win });
  });
  for (const w of walls) w.openings.sort((p, q) => p.a - q.a);
  return walls;
}

/** Solid rectangles (along the wall × up) left once the openings are cut out. */
export function wallPanels(w: Pick<Wall, "a" | "b" | "openings">, height: number): Array<{ a: number; b: number; y0: number; y1: number }> {
  const out: Array<{ a: number; b: number; y0: number; y1: number }> = [];
  const push = (a: number, b: number, y0: number, y1: number) => { if (b - a > EPS && y1 - y0 > EPS) out.push({ a, b, y0, y1 }); };
  let cursor = w.a;
  for (const o of w.openings) {
    const a = Math.max(o.a, cursor);
    if (o.b <= a) continue;
    push(cursor, a, 0, height);
    push(a, o.b, 0, o.sill);
    push(a, o.b, o.head, height);
    cursor = o.b;
  }
  push(cursor, w.b, 0, height);
  return out;
}

/* ---------------------------------------------------------------- Walking */

export interface Blocker { x0: number; z0: number; x1: number; z1: number }
export function wallBlockers(walls: Wall[], level: number): Blocker[] {
  const t = 0.3;
  return walls.filter((w) => w.level === level).flatMap((w) => {
    const passable = w.openings.filter((o) => o.sill === 0 && o.kind !== "garage");
    return wallPanels({ a: w.a, b: w.b, openings: passable.map((o) => ({ ...o, head: 100 })) }, 100)
      .map((p) => w.axis === "x"
        ? { x0: p.a, x1: p.b, z0: w.line - t, z1: w.line + t }
        : { z0: p.a, z1: p.b, x0: w.line - t, x1: w.line + t });
  });
}
/** Pushes a circle out of every blocker it touches, so walkers slide along walls. */
export function resolveCollision(x: number, z: number, radius: number, blockers: Blocker[]): { x: number; z: number } {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const b of blockers) {
      const nx = Math.min(Math.max(x, b.x0), b.x1), nz = Math.min(Math.max(z, b.z0), b.z1);
      const dx = x - nx, dz = z - nz, dist = Math.hypot(dx, dz);
      if (dist >= radius - 1e-6) continue;
      moved = true;
      if (dist > 1e-6) {
        x = nx + (dx / dist) * radius;
        z = nz + (dz / dist) * radius;
      } else if (b.x1 - b.x0 < b.z1 - b.z0) {
        x = x < (b.x0 + b.x1) / 2 ? b.x0 - radius : b.x1 + radius;
      } else {
        z = z < (b.z0 + b.z1) / 2 ? b.z0 - radius : b.z1 + radius;
      }
    }
    if (!moved) break;
  }
  return { x, z };
}
/** Stairs climb from the front of the stairs room to its back. Returns 0 at the bottom, 1 at the top. */
export function stairProgress(r: { z: number; d: number }, z: number): number {
  return Math.min(1, Math.max(0, (r.z + r.d - 1.2 - z) / Math.max(1, r.d - 1.6)));
}

/* ---------------------------------------------------------------- Editing */

export type EditResult = { ok: true; config: HouseConfig } | { ok: false; reason: string };

function moveEdge(r: { x: number; z: number; w: number; d: number }, side: Side, delta: number) {
  if (side === "back") { r.z = round2(r.z + delta); r.d = round2(r.d - delta); }
  else if (side === "front") r.d = round2(r.d + delta);
  else if (side === "left") { r.x = round2(r.x + delta); r.w = round2(r.w - delta); }
  else r.w = round2(r.w + delta);
}

/**
 * Moves one wall of a room outward (positive feet) or inward (negative) and
 * keeps the plan watertight: every room touching that wall moves with it, an
 * outside wall resizes the house block on all floors, and attached blocks slide along.
 */
export function nudgeRoomWall(cfg: HouseConfig, roomId: string, side: Side, outwardFt: number): EditResult {
  const next = structuredClone(cfg);
  const room = next.rooms.find((r) => r.id === roomId);
  if (!room) return { ok: false, reason: "Unknown room" };
  const delta = side === "back" || side === "left" ? -outwardFt : outwardFt;
  const mass = findMass(next, room);
  const edge = rectEdge(room, side);

  if (mass && near(rectEdge(mass, side).line, edge.line)) {
    const mi = next.masses.indexOf(mass);
    const owner = next.masses.slice(0, mi).find((o) => {
      const oe = rectEdge(o, OPPOSITE[side]);
      return near(oe.line, edge.line) && Math.min(oe.b, edge.b) - Math.max(oe.a, edge.a) > EPS;
    });
    if (owner) return { ok: false, reason: `That wall belongs to ${owner.name}. Move it from a room on the other side.` };
    const attached = next.masses.slice(mi + 1).filter((o) => near(rectEdge(o, OPPOSITE[side]).line, edge.line));
    const inMass = next.rooms.filter((r) => findMass(next, r) === mass && near(rectEdge(r, side).line, edge.line));
    const riding = next.rooms.filter((r) => { const m = findMass(next, r); return m !== null && attached.includes(m); });
    moveEdge(mass, side, delta);
    inMass.forEach((r) => moveEdge(r, side, delta));
    const k = side === "back" || side === "front" ? "z" : "x";
    for (const r of [...attached, ...riding]) r[k] = round2(r[k] + delta);
  } else {
    const seen = new Map<string, { r: RoomConfig; side: Side }>();
    const queue: Array<{ r: RoomConfig; side: Side }> = [{ r: room, side }];
    while (queue.length) {
      const cur = queue.pop()!;
      const key = `${cur.r.id}|${cur.side}`;
      if (seen.has(key)) continue;
      const m = findMass(next, cur.r);
      if (m && near(rectEdge(m, cur.side).line, rectEdge(cur.r, cur.side).line)) {
        return { ok: false, reason: `That wall lines up with an outside wall of ${m.name}` };
      }
      seen.set(key, cur);
      const ce = rectEdge(cur.r, cur.side);
      for (const r of next.rooms) {
        const paired = r.kind === "stairs" && cur.r.kind === "stairs" && r.level !== cur.r.level;
        if (r.level !== cur.r.level && !paired) continue;
        for (const s of paired ? [cur.side] : [cur.side, OPPOSITE[cur.side]]) {
          const e = rectEdge(r, s);
          if (e.axis === ce.axis && near(e.line, ce.line) && Math.min(e.b, ce.b) - Math.max(e.a, ce.a) > EPS) queue.push({ r, side: s });
        }
      }
    }
    for (const { r, side: s } of seen.values()) moveEdge(r, s, delta);
  }
  const small = [...next.rooms, ...next.masses].find((r) => r.w < MIN_ROOM_FT - EPS || r.d < MIN_ROOM_FT - EPS);
  if (small) return { ok: false, reason: `${small.name} would be under ${MIN_ROOM_FT} ft` };
  return { ok: true, config: next };
}

/** Which room or yard contains a point on a given floor. */
export function spaceAt(cfg: HouseConfig, x: number, z: number, level: number): Space | null {
  const r = cfg.rooms.find((room) => room.level === level && x >= room.x && x <= room.x + room.w && z >= room.z && z <= room.z + room.d);
  if (r) return getSpace(cfg, r.id);
  if (level !== 1) return null;
  const b = houseBounds(cfg), main = cfg.masses[0], { lot } = cfg;
  if (x < lot.x || x > lot.x + lot.w || z < lot.z || z > lot.z + lot.d) return null;
  if (z < b.z0) return getSpace(cfg, "back-yard");
  if (x < main.x && z <= main.z + main.d) return getSpace(cfg, "left-yard");
  if (x > main.x + main.w && z <= main.z + main.d) return getSpace(cfg, "right-yard");
  return getSpace(cfg, "front-yard");
}
