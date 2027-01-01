/** Builds the house shell, floors, roof and furniture from config. Nothing here reads tracker data. */
import * as THREE from "three";
import type { HouseConfig, MassConfig, RoomConfig, Side } from "../config";
import { buildWalls, levelHeight, levelY, massTopY, rectEdge, wallPanels } from "../layout";
import type { Opening, Wall } from "../layout";
import type { ResolvedInstance } from "../placement";
import { Batch, jitter, matte, shade } from "./batch";
import { furnishRoom } from "./furniture";

export interface ShellPart { group: THREE.Group; level: number; normal: THREE.Vector3; center: THREE.Vector3; material: THREE.MeshLambertMaterial }
export interface BlindPart { pivot: THREE.Group; room: string; level: number }
export interface HouseModel {
  root: THREE.Group;
  /** Per floor (index 0 = first floor). */
  levels: Array<{ group: THREE.Group; floors: THREE.Mesh; ceiling: THREE.Mesh; interior: THREE.Mesh }>;
  shells: ShellPart[];
  roof: THREE.Group;
  roofMesh: THREE.Mesh;
  gutterMesh: THREE.Mesh;
  /** Chimney, porch roof and gable ends: hidden with the roof but not part of the roof asset. */
  roofExtras: THREE.Mesh;
  garageDoors: THREE.Group;
  doorLeaves: THREE.Group;
  blinds: BlindPart[];
  glass: THREE.MeshLambertMaterial;
  porchBulb: THREE.Mesh | null;
  porchLightAt: THREE.Vector3 | null;
  walls: Wall[];
  eaves: Array<[THREE.Vector3, THREE.Vector3]>;
  peakY: number;
}

const OUT: Record<Side, number> = { back: -1, front: 1, left: -1, right: 1 };
const WOODY = new Set(["living", "office", "entry", "hall", "bedroom", "closet", "stairs", "loft"]);

export function buildHouse(cfg: HouseConfig, assets: ResolvedInstance[]): HouseModel {
  const c = cfg.colors;
  const root = new THREE.Group();
  const walls = buildWalls(cfg);
  const glass = new THREE.MeshLambertMaterial({ color: c.glass, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const body = matte();
  const doorLeaves = new THREE.Group(), garageDoors = new THREE.Group();
  const blinds: BlindPart[] = [];
  const topLevel = (r: { x: number; z: number; w: number; d: number }, level: number) =>
    !cfg.rooms.some((o) => o.level === level + 1 && o.x < r.x + r.w && o.x + o.w > r.x && o.z < r.z + r.d && o.z + o.d > r.z);

  /* Floors, ceilings, interior walls, furniture */
  const levels = cfg.levels.map((_, i) => {
    const level = i + 1, y = levelY(cfg, level), h = levelHeight(cfg, level);
    const group = new THREE.Group();
    const floorB = new Batch(), ceilB = new Batch(), wallB = new Batch(), furnB = new Batch();
    for (const r of cfg.rooms.filter((room) => room.level === level)) {
      const isVoid = r.kind === "stairs" && level > 1;
      if (!isVoid) drawFloor(floorB, r, y, level);
      const openAbove = r.kind === "stairs" && cfg.rooms.some((o) => o.kind === "stairs" && o.level === level + 1);
      if (!openAbove) ceilB.span(r.x, y + h, r.z, r.x + r.w, y + h + (topLevel(r, level) ? 0.1 : 0.05), r.z + r.d, "#fbf8f1");
      if (r.kind === "stairs" && openAbove) drawStairs(wallB, r, y, levelY(cfg, level + 1) - y);
      furnishRoom(cfg, r, walls, assets, furnB);
    }
    if (level === 1) for (const m of cfg.masses) floorB.span(m.x - 0.3, 0, m.z - 0.3, m.x + m.w + 0.3, cfg.foundation - 0.12, m.z + m.d + 0.3, shade(c.concrete, -0.15));
    for (const w of walls.filter((o) => o.level === level && !o.exterior)) {
      for (const p of wallPanels(w, h)) {
        wallBox(wallB, w, p.a, p.b, y + p.y0, y + p.y1, -0.2, 0.2, c.interiorWall);
        if (p.y1 >= h - 0.01) wallBox(wallB, w, p.a, p.b, y + h, y + h + 0.03, -0.2, 0.2, shade(c.interiorWall, -0.28));
      }
      for (const o of w.openings) if (o.kind === "door") casing(wallB, w, o, y, 0.26, c.trim);
    }
    const floors = floorB.mesh(body, false), ceiling = ceilB.mesh(body), interior = wallB.mesh(body);
    group.add(floors, ceiling, interior, furnB.mesh(body));
    root.add(group);
    return { group, floors, ceiling, interior };
  });

  /* Exterior shell, one piece per side so the near sides can fade in cutaway views */
  const shells: ShellPart[] = [];
  const frontColor = cfg.exteriorDoors.find((d) => d.kind === "front")?.color ?? c.trim;
  for (const w of walls.filter((o) => o.exterior && o.side)) {
    const side = w.side as Side, out = OUT[side];
    const y = levelY(cfg, w.level), h = levelHeight(cfg, w.level);
    const b = new Batch(), g = new Batch();
    const skin = w.level === 1 ? c.brick : c.siding;
    for (const p of wallPanels(w, h)) {
      const ea = p.a === w.a ? 0.35 : 0, eb = p.b === w.b ? 0.35 : 0;
      wallBox(b, w, p.a - ea, p.b + eb, y + p.y0, y + p.y1, out * 0.02, out * 0.35, skin);
      wallBox(b, w, p.a, p.b, y + p.y0, y + p.y1, -out * 0.28, out * 0.02, c.interiorWall);
      if (p.y1 >= h - 0.01) wallBox(b, w, p.a - ea, p.b + eb, y + h, y + h + 0.03, -out * 0.28, out * 0.35, shade(skin, -0.25));
    }
    if (w.level > 1) wallBox(b, w, w.a - 0.4, w.b + 0.4, y - cfg.slab, y + 0.02, out * 0.02, out * 0.42, c.trim);
    else if (!w.openings.some((o) => o.kind === "garage")) {
      for (const p of wallPanels({ ...w, openings: w.openings.filter((o) => o.sill === 0) }, 2.2)) if (p.y0 === 0) wallBox(b, w, p.a, p.b, 0, y + 0.3, out * 0.3, out * 0.42, shade(c.brick, -0.2));
    }
    for (const k of [w.a - 0.1, w.b + 0.1]) if (w.level > 1) wallBox(b, w, k - 0.3, k + 0.3, y, y + h, out * 0.02, out * 0.42, c.trim);

    const group = new THREE.Group();
    for (const o of w.openings) {
      casing(b, w, o, y, 0.44, c.trim, out);
      if (o.kind === "window") {
        pane(g, w, o.a, o.b, y + o.sill, y + o.head, out * 0.1);
        const mid = (o.a + o.b) / 2, mh = (o.sill + o.head) / 2;
        wallBox(b, w, o.a, o.b, y + mh - 0.06, y + mh + 0.06, out * 0.04, out * 0.2, c.trim);
        for (let i = 1, n = Math.max(1, Math.round((o.b - o.a) / 2.6)); i < n; i++) { const k = o.a + ((o.b - o.a) * i) / n; wallBox(b, w, k - 0.06, k + 0.06, y + o.sill, y + o.head, out * 0.04, out * 0.2, c.trim); }
        wallBox(b, w, mid - (o.b - o.a) / 2 - 0.5, mid + (o.b - o.a) / 2 + 0.5, y + o.sill - 0.28, y + o.sill, out * 0.3, out * 0.62, c.trim);
        if (side === "front") for (const k of [o.a - 0.95, o.b + 0.95]) if (k - 0.5 > w.a && k + 0.5 < w.b) wallBox(b, w, k - 0.45, k + 0.45, y + o.sill, y + o.head, out * 0.35, out * 0.45, shade(frontColor, -0.25));
        if (o.window?.blinds) blinds.push({ pivot: blindAt(w, o, y, out), room: o.window.room, level: w.level });
      } else if (o.kind === "glass") {
        const leafGlass = new Batch(), frame = new Batch();
        pane(leafGlass, w, o.a + 0.1, o.b - 0.1, y + 0.1, y + o.head - 0.1, out * 0.12);
        for (const k of [o.a + 0.12, (o.a + o.b) / 2, o.b - 0.12]) wallBox(frame, w, k - 0.12, k + 0.12, y, y + o.head, out * 0.04, out * 0.22, c.trim);
        doorLeaves.add(leafGlass.mesh(glass, false, false), frame.mesh(body));
      } else if (o.kind === "front") {
        const leaf = new Batch(), color = o.door?.color ?? "#9c3b2e";
        wallBox(leaf, w, o.a + 0.08, o.b - 0.08, y + 0.05, y + o.head - 0.05, out * 0.05, out * 0.24, color);
        const mid = (o.a + o.b) / 2, pw = (o.b - o.a) / 2 - 0.5;
        for (const [lo, hi] of [[0.5, 2.9], [3.7, o.head - 0.6]]) for (const s of [-1, 1]) wallBox(leaf, w, mid + s * (pw / 2 + 0.12) - pw / 2, mid + s * (pw / 2 + 0.12) + pw / 2, y + lo, y + hi, out * 0.24, out * 0.29, shade(color, 0.14));
        doorLeaves.add(leaf.mesh(body));
      } else if (o.kind === "garage") {
        garageDoors.add(garageDoor(w, o, y, out));
      }
    }
    const material = matte();
    group.add(b.mesh(material));
    if (!g.empty) group.add(g.mesh(glass, false, false));
    root.add(group);
    const mid = (w.a + w.b) / 2;
    shells.push({
      group, level: w.level, material,
      normal: w.axis === "x" ? new THREE.Vector3(0, 0, out) : new THREE.Vector3(out, 0, 0),
      center: w.axis === "x" ? new THREE.Vector3(mid, y + h / 2, w.line) : new THREE.Vector3(w.line, y + h / 2, mid),
    });
  }

  /* Roofs */
  const roofB = new Batch(), extraB = new Batch(), gutterB = new Batch();
  const eaves: HouseModel["eaves"] = [];
  let peakY = 0;
  cfg.masses.forEach((m, i) => { peakY = Math.max(peakY, buildRoof(cfg, m, i, roofB, extraB, gutterB, eaves)); });
  const main = cfg.masses[0], mainTop = massTopY(cfg, main);
  const chimneyX = main.x + main.w * 0.22, chimneyZ = main.z + main.d * 0.42;
  extraB.box(chimneyX, mainTop, chimneyZ, 3, peakY - mainTop + 2, 2.4, shade(c.brick, -0.1));
  extraB.box(chimneyX, peakY + 2, chimneyZ, 3.5, 0.4, 2.9, c.concrete);
  for (const dx of [-0.6, 0.6]) extraB.cyl(chimneyX + dx, peakY + 2.4, chimneyZ, 0.35, 0.8, "#b3644a");

  /* Front porch */
  let porchBulb: THREE.Mesh | null = null, porchLightAt: THREE.Vector3 | null = null;
  const frontDoor = cfg.exteriorDoors.find((d) => d.kind === "front");
  const entry = frontDoor ? cfg.rooms.find((r) => r.id === frontDoor.room) : undefined;
  if (frontDoor && entry && frontDoor.side === "front") {
    const e = rectEdge(entry, "front"), x = e.a + frontDoor.at * (e.b - e.a), y = levelY(cfg, entry.level);
    const porch = new Batch(), hw = Math.min(5, entry.w / 2), depth = 5.5, roofY = y + Math.min(8.6, levelHeight(cfg, entry.level) - 0.2);
    porch.span(x - hw, 0, e.line + 0.3, x + hw, y - 0.1, e.line + depth, c.concrete);
    porch.span(x - 2.5, 0, e.line + depth, x + 2.5, (y - 0.1) / 2, e.line + depth + 1.1, c.concrete);
    porch.box(x, y - 0.08, e.line + 1.9, 3, 0.07, 1.7, "#8a6b4d");
    for (const s of [-1, 1]) {
      porch.box(x + s * (hw - 0.5), y - 0.1, e.line + depth - 0.6, 0.95, 0.5, 0.95, c.trim);
      porch.box(x + s * (hw - 0.5), y, e.line + depth - 0.6, 0.6, roofY - y, 0.6, c.trim);
      porch.cyl(x + s * (hw - 1.5), y - 0.1, e.line + 1, 0.55, 1.1, "#c98a63", 0.7);
      porch.ball(x + s * (hw - 1.5), y + 1.9, e.line + 1, 0.95, c.leaf);
    }
    levels[entry.level - 1].group.add(porch.mesh(body));
    extraB.span(x - hw - 0.4, roofY, e.line + 0.3, x + hw + 0.4, roofY + 0.5, e.line + depth + 0.3, c.trim);
    const a = { z0: e.line + 0.3, z1: e.line + depth + 0.5, y0: roofY + 0.5, y1: roofY + 0.5 + hw * 0.5 };
    for (const s of [-1, 1]) extraB.quad([
      { x: x + s * (hw + 0.7), y: a.y0, z: a.z0 }, { x: x + s * (hw + 0.7), y: a.y0, z: a.z1 }, { x, y: a.y1, z: a.z1 }, { x, y: a.y1, z: a.z0 }], s < 0 ? c.roof : c.roofAlt);
    extraB.quad([{ x: x - hw - 0.6, y: a.y0, z: a.z1 - 0.2 }, { x: x + hw + 0.6, y: a.y0, z: a.z1 - 0.2 }, { x, y: a.y1, z: a.z1 - 0.2 }, { x, y: a.y1, z: a.z1 - 0.2 }], c.siding);
    porchLightAt = new THREE.Vector3(x - 2.6, y + 6, e.line + 0.9);
    porchBulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: "#efe6cf" }));
    porchBulb.position.copy(porchLightAt);
    root.add(porchBulb);
  }

  const roof = new THREE.Group();
  const roofMesh = roofB.mesh(matte({ side: THREE.DoubleSide }));
  const gutterMesh = gutterB.mesh(matte());
  const roofExtras = extraB.mesh(matte({ side: THREE.DoubleSide }));
  roof.add(roofMesh, gutterMesh, roofExtras);
  root.add(roof, doorLeaves, garageDoors);
  return { root, levels, shells, roof, roofMesh, gutterMesh, roofExtras, garageDoors, doorLeaves, blinds, glass, porchBulb, porchLightAt, walls, eaves, peakY };
}

/** Box on a wall: `a..b` along it, `n0..n1` across it. */
function wallBox(b: Batch, w: Wall, a: number, e: number, y0: number, y1: number, n0: number, n1: number, color: string) {
  if (w.axis === "x") b.span(a, y0, w.line + n0, e, y1, w.line + n1, color);
  else b.span(w.line + n0, y0, a, w.line + n1, y1, e, color);
}
function pane(b: Batch, w: Wall, a: number, e: number, y0: number, y1: number, n: number) {
  wallBox(b, w, a, e, y0, y1, n - 0.03, n + 0.03, "#ffffff");
}
function casing(b: Batch, w: Wall, o: Opening, y: number, reach: number, color: string, out = 0) {
  const t = 0.22, n0 = out === 0 ? -reach : Math.min(-0.32 * out, reach * out), n1 = out === 0 ? reach : Math.max(-0.32 * out, reach * out);
  wallBox(b, w, o.a - t, o.a + 0.04, y + o.sill, y + o.head, n0, n1, color);
  wallBox(b, w, o.b - 0.04, o.b + t, y + o.sill, y + o.head, n0, n1, color);
  wallBox(b, w, o.a - t, o.b + t, y + o.head - 0.04, y + o.head + t, n0, n1, color);
}

function drawFloor(b: Batch, r: RoomConfig, y: number, level: number) {
  b.span(r.x, y - (level > 1 ? 0.9 : 0.1), r.z, r.x + r.w, y - 0.02, r.z + r.d, shade(r.floor, level > 1 ? 0.35 : -0.1));
  if (r.kind === "garage" || r.kind === "utility" || r.kind === "mudroom") {
    b.top(r.x, r.z, r.x + r.w, r.z + r.d, y, r.floor);
    for (let x = r.x + 7; x < r.x + r.w - 3; x += 7) b.top(x - 0.05, r.z, x + 0.05, r.z + r.d, y + 0.01, shade(r.floor, -0.15));
    return;
  }
  const wood = WOODY.has(r.kind), step = wood ? 0.9 : 2;
  for (let x = r.x, i = 0; x < r.x + r.w - 0.01; x += step, i++) {
    const x1 = Math.min(x + step, r.x + r.w);
    if (wood) b.top(x, r.z, x1, r.z + r.d, y, shade(r.floor, (jitter(i + r.x * 3 + r.z) - 0.5) * 0.16));
    else for (let z = r.z, j = 0; z < r.z + r.d - 0.01; z += step, j++) b.top(x, z, x1, Math.min(z + step, r.z + r.d), y, shade(r.floor, (i + j) % 2 ? 0.16 : -0.02));
  }
}

function drawStairs(b: Batch, r: RoomConfig, y: number, rise: number) {
  const n = 14, run = (r.d - 1.6) / n, zBottom = r.z + r.d - 1.2;
  for (let i = 0; i < n; i++) {
    const z1 = zBottom - i * run, top = y + ((i + 1) * rise) / n;
    b.span(r.x + 0.25, y, z1 - run, r.x + r.w - 0.25, top - 0.14, z1, "#f4efe4");
    b.span(r.x + 0.2, top - 0.14, z1 - run - 0.08, r.x + r.w - 0.2, top, z1 + 0.1, r.floor);
  }
}

function blindAt(w: Wall, o: Opening, y: number, out: number): THREE.Group {
  const b = new Batch(), width = o.b - o.a + 0.3, h = o.head - o.sill + 0.2, slats = Math.round(h / 0.45);
  for (let i = 0; i < slats; i++) b.box(0, -((i + 1) * h) / slats, 0, width, h / slats - 0.03, 0.05, i % 2 ? "#e9dcc2" : "#f6eedd");
  const g = new THREE.Group(), cloth = b.mesh(new THREE.MeshLambertMaterial(), true);
  cloth.name = "cloth";
  const head = new Batch().box(0, 0, 0, width + 0.1, 0.3, 0.3, "#fbf7ef").mesh(new THREE.MeshLambertMaterial());
  g.add(cloth, head);
  const mid = (o.a + o.b) / 2, n = w.line - out * 0.42;
  g.position.set(w.axis === "x" ? mid : n, y + o.head + 0.05, w.axis === "x" ? n : mid);
  if (w.axis === "z") g.rotation.y = Math.PI / 2;
  return g;
}

function garageDoor(w: Wall, o: Opening, y: number, out: number): THREE.Mesh {
  const b = new Batch(), color = o.door?.color ?? "#efe9dd", rows = 4, cols = Math.max(2, Math.round((o.b - o.a) / 2.6));
  const rh = o.head / rows, cw = (o.b - o.a) / cols;
  for (let r = 0; r < rows; r++) {
    wallBox(b, w, o.a, o.b, y + r * rh + 0.02, y + (r + 1) * rh - 0.02, out * 0.05, out * 0.2, color);
    for (let c = 0; c < cols; c++) wallBox(b, w, o.a + c * cw + 0.25, o.a + (c + 1) * cw - 0.25, y + r * rh + 0.3, y + (r + 1) * rh - 0.3, out * 0.2, out * 0.25, r === rows - 1 ? "#8fb9cc" : shade(color, -0.07));
  }
  const mid = (o.a + o.b) / 2;
  // Opener motor and rail on the garage ceiling.
  if (w.axis === "x") b.span(mid - 0.08, y + 8, w.line - out * 9, mid + 0.08, y + 8.12, w.line, "#8a9299").box(mid, y + 7.7, w.line - out * 9.4, 1.2, 0.7, 1.5, "#4a5158");
  else b.span(w.line - out * 9, y + 8, mid - 0.08, w.line, y + 8.12, mid + 0.08, "#8a9299").box(w.line - out * 9.4, y + 7.7, mid, 1.5, 0.7, 1.2, "#4a5158");
  return b.mesh(new THREE.MeshLambertMaterial());
}

function buildRoof(cfg: HouseConfig, m: MassConfig, index: number, roofB: Batch, extra: Batch, gutter: Batch, eaves: HouseModel["eaves"]): number {
  const c = cfg.colors, { style, ridge, pitch, overhang } = m.roof, y = massTopY(cfg, m) + 0.12;
  const attached = (side: Side) => cfg.masses.slice(0, index).some((o) => {
    const e = rectEdge(m, side), oe = rectEdge(o, ({ back: "front", front: "back", left: "right", right: "left" } as const)[side]);
    return Math.abs(e.line - oe.line) < 0.01 && Math.min(e.b, oe.b) - Math.max(e.a, oe.a) > 0.5;
  });
  const o = (side: Side) => (attached(side) ? 0 : overhang);
  const x0 = m.x - o("left"), x1 = m.x + m.w + o("right"), z0 = m.z - o("back"), z1 = m.z + m.d + o("front");
  const skin = m.levels === 1 ? c.brick : c.siding;
  const v = (x: number, yy: number, z: number) => ({ x, y: yy, z });
  type P = { x: number; y: number; z: number };
  const lerp = (a: P, b: P, t: number): P => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
  const slope = (e0: P, e1: P, r1: P, r0: P) => {
    const rows = 11;
    for (let i = 0; i < rows; i++) {
      const t0 = i / rows, t1 = (i + 1) / rows;
      roofB.quad([lerp(e0, r0, t0), lerp(e1, r1, t0), lerp(e1, r1, t1), lerp(e0, r0, t1)], i % 2 ? c.roofAlt : c.roof);
    }
  };
  const gutterRun = (a: P, b: P, n: { x: number; z: number }) => {
    eaves.push([new THREE.Vector3(a.x, a.y - 0.25, a.z), new THREE.Vector3(b.x, b.y - 0.25, b.z)]);
    gutter.span(Math.min(a.x, b.x) + (n.x < 0 ? -0.45 : 0), a.y - 0.4, Math.min(a.z, b.z) + (n.z < 0 ? -0.45 : 0), Math.max(a.x, b.x) + (n.x > 0 ? 0.45 : 0), a.y + 0.06, Math.max(a.z, b.z) + (n.z > 0 ? 0.45 : 0), c.gutter);
  };
  const spout = (x: number, z: number, wx: number, wz: number) => {
    gutter.box(wx, 0.2, wz, 0.34, y - 0.9, 0.34, c.gutter);
    gutter.span(Math.min(x, wx) - 0.12, y - 0.75, Math.min(z, wz) - 0.12, Math.max(x, wx) + 0.12, y - 0.45, Math.max(z, wz) + 0.12, c.gutter);
  };
  const A = v(x0, y, z0), B = v(x1, y, z0), C = v(x1, y, z1), D = v(x0, y, z1);
  extra.quad([v(x0, y - 0.02, z0), v(x1, y - 0.02, z0), v(x1, y - 0.02, z1), v(x0, y - 0.02, z1)], c.trim);
  const eave: Record<Side, [P, P, { x: number; z: number }]> = { back: [A, B, { x: 0, z: -1 }], front: [D, C, { x: 0, z: 1 }], left: [A, D, { x: -1, z: 0 }], right: [B, C, { x: 1, z: 0 }] };
  const corner = 0.55;
  const spoutsFront = () => { if (!attached("front")) { spout(m.x + corner, z1, m.x + corner, m.z + m.d + corner); spout(m.x + m.w - corner, z1, m.x + m.w - corner, m.z + m.d + corner); } };

  if (style === "flat") {
    roofB.span(x0, y, z0, x1, y + 0.6, z1, c.roof);
    (Object.keys(eave) as Side[]).filter((s) => !attached(s)).forEach((s) => gutterRun(...eave[s]));
    spoutsFront();
    return y + 0.6;
  }
  const along = ridge === "x" ? [x0, x1] : [z0, z1], across = ridge === "x" ? [z0, z1] : [x0, x1];
  const half = (across[1] - across[0]) / 2, mid = (across[0] + across[1]) / 2, top = y + half * pitch;
  const startSide: Side = ridge === "x" ? "left" : "back", endSide: Side = ridge === "x" ? "right" : "front";
  const inset = style === "hip" ? Math.min(half, (along[1] - along[0]) / 2 - 0.5) : 0;
  const r0At = along[0] + (attached(startSide) ? 0 : inset), r1At = along[1] - (attached(endSide) ? 0 : inset);
  const R = (k: number): P => (ridge === "x" ? v(k, top, mid) : v(mid, top, k));
  const [r0, r1] = [R(r0At), R(r1At)];
  if (ridge === "x") { slope(D, C, r1, r0); slope(B, A, r0, r1); } else { slope(A, D, r1, r0); slope(C, B, r0, r1); }
  if (style === "hip") {
    if (ridge === "x") { slope(A, D, r0, r0); slope(C, B, r1, r1); } else { slope(B, A, r0, r0); slope(D, C, r1, r1); }
    (Object.keys(eave) as Side[]).filter((s) => !attached(s)).forEach((s) => gutterRun(...eave[s]));
  } else {
    for (const s of (ridge === "x" ? ["back", "front"] : ["left", "right"]) as Side[]) if (!attached(s)) gutterRun(...eave[s]);
    for (const s of [startSide, endSide]) {
      if (attached(s)) continue;
      const line = rectEdge(m, s).line + OUT[s] * 0.2, drop = 0;
      const P = (acrossAt: number, yy: number): P => (ridge === "x" ? v(line, yy, acrossAt) : v(acrossAt, yy, line));
      extra.quad([P(across[0] + overhang * 0.6, y - drop), P(across[1] - overhang * 0.6, y - drop), P(mid, top - 0.25), P(mid, top - 0.25)], skin);
      // Round gable vent and bargeboards.
      const V = P(mid, y + (top - y) * 0.45);
      if (ridge === "z") extra.disc(V.x, V.y, V.z + OUT[s] * 0.08, 0.9, 0.16, c.trim, 18).disc(V.x, V.y, V.z + OUT[s] * 0.14, 0.65, 0.16, shade(c.roof, -0.2), 18);
      const edge = along[s === startSide ? 0 : 1];
      for (const k of across) {
        const a = ridge === "x" ? v(edge, y, k) : v(k, y, edge), t = R(edge);
        const down = (p: P) => v(p.x, p.y - 0.55, p.z);
        extra.quad([a, t, down(t), down(a)], c.trim);
      }
    }
  }
  // Ridge cap
  if (ridge === "x") roofB.span(r0.x, top - 0.1, mid - 0.3, r1.x, top + 0.14, mid + 0.3, shade(c.roof, -0.2));
  else roofB.span(mid - 0.3, top - 0.1, r0.z, mid + 0.3, top + 0.14, r1.z, shade(c.roof, -0.2));
  spoutsFront();
  return top;
}

