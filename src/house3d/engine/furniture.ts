/** Decorative furniture by room kind. It scales with the room and keeps clear of doors and tracker assets. */
import type { HouseConfig, RoomConfig, Side } from "../config";
import { levelHeight, levelY, rectEdge } from "../layout";
import type { Wall } from "../layout";
import { specFor } from "../placement";
import type { ResolvedInstance } from "../placement";
import { jitter, shade } from "./batch";
import type { Batch } from "./batch";

const WOOD = "#9a6b43", DARKWOOD = "#6c4a30", WHITE = "#f6f3ec", CABINET = "#f1ece1", STONE = "#d6d2ca", FABRIC = "#6f8fa6", METAL = "#b6bcc0";
interface Item { w: number; d: number; draw: (b: Batch) => void }
interface Rect { x0: number; z0: number; x1: number; z1: number }
const ROT: Record<Side, number> = { back: 0, left: Math.PI / 2, front: Math.PI, right: -Math.PI / 2 };

const sofa = (c = FABRIC): Item => ({ w: 7, d: 3, draw: (b) => {
  b.box(0, 0.3, 0, 7, 1.1, 3, c); b.box(0, 1.2, -1.15, 7, 1.5, 0.7, shade(c, -0.08));
  b.box(-3.2, 0.3, 0, 0.6, 1.8, 3, shade(c, -0.05)); b.box(3.2, 0.3, 0, 0.6, 1.8, 3, shade(c, -0.05));
  b.box(-1.9, 1.5, -0.5, 1.2, 1, 0.5, "#e6a15c"); b.box(1.9, 1.5, -0.5, 1.2, 1, 0.5, "#f0dcb9");
} });
const tv: Item = { w: 6.5, d: 1.5, draw: (b) => {
  b.box(0, 0.2, 0, 6.5, 1.5, 1.4, DARKWOOD); b.box(0, 2.1, 0, 5, 2.8, 0.2, "#20242a"); b.box(0, 2.25, 0.11, 4.7, 2.5, 0.02, "#33424f"); b.box(0, 1.7, 0, 1.2, 0.4, 0.6, "#20242a");
} };
const coffee: Item = { w: 4, d: 2, draw: (b) => { b.box(0, 1.2, 0, 4, 0.2, 2, WOOD); for (const x of [-1.7, 1.7]) b.box(x, 0, 0, 0.2, 1.2, 1.7, DARKWOOD); b.cyl(0.7, 1.4, 0, 0.3, 0.25, "#d77f5b", 0.35); } };
const rug = (w: number, d: number, c: string): Item => ({ w, d, draw: (b) => { b.box(0, 0.01, 0, w, 0.05, d, c); b.box(0, 0.02, 0, w - 1, 0.055, d - 1, shade(c, 0.25)); } });
const plant: Item = { w: 1.5, d: 1.5, draw: (b) => { b.cyl(0, 0, 0, 0.45, 1, "#c98a63", 0.6); b.ball(0, 2, 0, 0.9, "#5f9a52"); b.ball(0.35, 2.8, 0.2, 0.6, "#79b263"); } };
const shelf: Item = { w: 4, d: 1.1, draw: (b) => {
  b.box(0, 0, -0.4, 4, 6.5, 0.15, DARKWOOD); b.box(-1.95, 0, 0, 0.15, 6.5, 1, DARKWOOD); b.box(1.95, 0, 0, 0.15, 6.5, 1, DARKWOOD);
  const books = ["#b5533c", "#3f6f8f", "#d9a441", "#5b8a5a", "#7a5a86", "#e0d4bd"];
  for (let r = 0; r < 5; r++) { b.box(0, r * 1.3, 0, 4, 0.12, 1, DARKWOOD); for (let i = 0; i < 9; i++) if (jitter(r * 13 + i) > 0.2) b.box(-1.65 + i * 0.4, r * 1.3 + 0.12, 0, 0.3, 0.7 + jitter(i + r * 7) * 0.35, 0.7, books[(i * 5 + r) % 6]); }
} };
const desk: Item = { w: 5, d: 4.6, draw: (b) => {
  b.box(0, 2.3, -1.2, 5, 0.2, 2.2, WOOD); b.box(-2.3, 0, -1.2, 0.2, 2.3, 2, DARKWOOD); b.box(2.3, 0, -1.2, 0.2, 2.3, 2, DARKWOOD);
  b.box(0, 2.9, -1.7, 2.4, 1.4, 0.12, "#20242a"); b.box(0, 2.5, -1.7, 0.3, 0.5, 0.3, "#20242a"); b.box(0, 2.5, -0.8, 1.5, 0.07, 0.5, WHITE);
  b.cyl(0, 0, 1.1, 0.8, 0.15, "#3b4046"); b.cyl(0, 0.1, 1.1, 0.12, 1.4, "#3b4046"); b.box(0, 1.5, 1.1, 1.6, 0.3, 1.6, "#3d6078"); b.box(0, 1.8, 1.85, 1.5, 1.7, 0.2, "#3d6078");
} };
const table = (w: number, d: number): Item => ({ w: w + 2.6, d: d + 2.6, draw: (b) => {
  b.box(0, 2.3, 0, w, 0.22, d, WOOD); for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * (w / 2 - 0.3), 0, z * (d / 2 - 0.3), 0.25, 2.3, 0.25, DARKWOOD);
  const chair = (x: number, z: number, r: number) => b.at(x, 0, z, r, () => { b.box(0, 1.4, 0, 1.3, 0.18, 1.3, "#d9b98a"); b.box(0, 1.5, -0.6, 1.3, 1.6, 0.14, "#c9a472"); for (const k of [-0.5, 0.5]) { b.box(k, 0, 0.5, 0.12, 1.4, 0.12, DARKWOOD); b.box(k, 0, -0.5, 0.12, 1.4, 0.12, DARKWOOD); } });
  for (const k of [-w / 4, w / 4]) { chair(k, -d / 2 - 0.5, 0); chair(k, d / 2 + 0.5, Math.PI); }
  b.cyl(0, 2.5, 0, 0.35, 0.4, "#e3e8e6", 0.5); b.ball(0, 3.2, 0, 0.5, "#d9829a");
} });
const bed = (c: string): Item => ({ w: 5.6, d: 7, draw: (b) => {
  b.box(0, 0.3, 0.1, 5.4, 0.8, 6.8, DARKWOOD); b.box(0, 1.1, 0.1, 5.2, 0.8, 6.6, WHITE); b.box(0, 1.3, 1.2, 5.4, 0.75, 4.5, c);
  b.box(0, 0.3, -3.4, 5.6, 3.6, 0.25, WOOD); b.box(-1.3, 1.9, -2.5, 2, 0.5, 1.2, "#ffffff"); b.box(1.3, 1.9, -2.5, 2, 0.5, 1.2, "#ffffff"); b.box(0, 2.02, 2.9, 5.45, 0.08, 1, shade(c, -0.2));
} });
const night: Item = { w: 1.6, d: 1.5, draw: (b) => { b.box(0, 0, 0, 1.5, 1.9, 1.4, WOOD); b.cyl(0, 1.9, 0, 0.1, 0.8, METAL); b.cyl(0, 2.6, 0, 0.5, 0.7, "#fbe6b8", 0.35); } };
const dresser: Item = { w: 4.5, d: 1.6, draw: (b) => { b.box(0, 0, 0, 4.5, 2.8, 1.5, WOOD); for (let i = 0; i < 3; i++) for (const x of [-1.1, 1.1]) { b.box(x, 0.2 + i * 0.85, 0.77, 2, 0.72, 0.05, shade(WOOD, 0.15)); b.box(x, 0.52 + i * 0.85, 0.82, 0.4, 0.08, 0.06, DARKWOOD); } } };
const toilet: Item = { w: 1.7, d: 2.4, draw: (b) => { b.box(0, 1.2, -0.85, 1.6, 1.4, 0.6, WHITE); b.cyl(0, 0, 0.1, 0.5, 1.2, WHITE, 0.7); b.cyl(0, 1.2, 0.2, 0.8, 0.16, "#ffffff", 0.8, 16); } };
const vanity = (w: number): Item => ({ w, d: 1.9, draw: (b) => {
  b.box(0, 0, 0, w, 2.6, 1.7, "#7d9aa5"); b.box(0, 2.6, 0, w + 0.1, 0.16, 1.9, "#ffffff"); const n = w > 4.5 ? [-w / 4, w / 4] : [0];
  for (const x of n) { b.cyl(x, 2.7, 0.1, 0.5, 0.12, "#dfe9ec", 0.6, 16); b.box(x, 2.75, -0.6, 0.12, 0.55, 0.12, METAL); b.box(x, 3.6, -0.85, Math.min(w, 2.4), 2.6, 0.08, "#bfdbe3"); }
} });
const tub: Item = { w: 5.4, d: 2.8, draw: (b) => { b.box(0, 0, 0, 5.4, 1.8, 2.7, WHITE); b.box(0, 1.55, 0, 4.7, 0.28, 2, "#8fcbdc"); b.box(-2.4, 1.8, 0, 0.2, 0.6, 0.2, METAL); } };
const shower: Item = { w: 3.6, d: 3.6, draw: (b) => { b.box(0, 0, 0, 3.6, 0.3, 3.6, "#dfe7e8"); b.box(0, 0.3, -1.7, 3.6, 6.5, 0.15, "#9fc3cb"); b.box(-1.7, 0.3, 0, 0.1, 6.5, 3.5, "#c6e0e6"); b.box(0.8, 6, -1.3, 0.5, 0.15, 0.7, METAL); } };
const clothes = (w: number): Item => ({ w, d: 1.8, draw: (b) => {
  b.box(0, 5.6, 0, w, 0.14, 1.7, WHITE); b.box(0, 5.2, 0, w, 0.1, 0.1, METAL); const c = ["#b5533c", "#3f6f8f", "#d9a441", "#e7e1d4", "#5b6c7a", "#a86f8b"];
  for (let i = 0; i < w * 2.2; i++) b.box(-w / 2 + 0.3 + i * 0.45, 2.3 + jitter(i) * 0.8, 0, 0.22, 2.9 - jitter(i) * 0.8, 1.2, c[Math.floor(jitter(i + 9) * 6)]);
  for (let i = 0; i < w - 1; i += 1.1) b.box(-w / 2 + 0.8 + i, 0, 0.2, 0.7, 0.4, 1, c[(i * 3 | 0) % 6]);
} });
const pantry = (w: number): Item => ({ w, d: 1.2, draw: (b) => { const c = ["#c0563f", "#e0b04b", "#7a9c5a", "#4f7fa3"]; for (let s = 0; s < 5; s++) { b.box(0, 0.6 + s * 1.3, 0, w, 0.1, 1.1, WHITE); for (let i = 0; i < w / 0.5 - 1; i++) b.cyl(-w / 2 + 0.45 + i * 0.5, 0.7 + s * 1.3, 0, 0.18, 0.4 + jitter(i + s * 5) * 0.4, c[(i + s) % 4], 0.18, 8); } } });
const bench: Item = { w: 5, d: 1.5, draw: (b) => { b.box(0, 1.3, 0, 5, 0.2, 1.4, WOOD); b.box(-2.3, 0, 0, 0.2, 1.3, 1.3, WHITE); b.box(2.3, 0, 0, 0.2, 1.3, 1.3, WHITE); b.box(0, 5, -0.6, 5, 0.4, 0.15, WOOD); ["#c0563f", "#4f7fa3", "#d9a441"].forEach((c, i) => b.box(-1.5 + i * 1.5, 3, -0.35, 0.9, 2, 0.4, c)); b.box(-1, 0, 0.1, 0.9, 0.4, 1, "#5b4636"); b.box(0.5, 0, 0.1, 0.9, 0.4, 1, "#c9ccd0"); } };
const workbench: Item = { w: 7, d: 2.2, draw: (b) => { b.box(0, 2.8, 0, 7, 0.25, 2.2, WOOD); b.box(-3.2, 0, 0, 0.3, 2.8, 2, DARKWOOD); b.box(3.2, 0, 0, 0.3, 2.8, 2, DARKWOOD); b.box(0, 4, -0.95, 7, 2.6, 0.1, "#c7a87a"); ["#c0392b", "#2f6db0", "#555c62", "#d9a441"].forEach((c, i) => b.box(-2.4 + i * 1.6, 4.6, -0.8, 0.35, 1.3, 0.12, c)); b.box(1.8, 3.05, 0, 1.6, 0.8, 0.9, "#c0392b"); } };
const bins: Item = { w: 4.4, d: 1.8, draw: (b) => { b.box(-1.1, 0, 0, 1.9, 3.3, 1.7, "#3d6b48"); b.box(-1.1, 3.3, 0, 2, 0.2, 1.8, "#31573a"); b.box(1.1, 0, 0, 1.9, 3.3, 1.7, "#39648c"); b.box(1.1, 3.3, 0, 2, 0.2, 1.8, "#2d5173"); } };
const pool: Item = { w: 8, d: 4.6, draw: (b) => { b.box(0, 2, 0, 8, 0.7, 4.6, DARKWOOD); b.box(0, 2.55, 0, 7.2, 0.18, 3.8, "#3f8f63"); for (const x of [-3.4, 3.4]) for (const z of [-1.8, 1.8]) b.box(x, 0, z, 0.5, 2, 0.5, DARKWOOD); ["#f4f1e6", "#d22f2f", "#e0b04b", "#2f5fa8"].forEach((c, i) => b.ball(-1 + i * 0.9, 2.85, jitter(i) * 2 - 1, 0.13, c)); } };
const console_: Item = { w: 3.6, d: 1.2, draw: (b) => { b.box(0, 2.4, 0, 3.6, 0.18, 1.2, WOOD); b.box(-1.6, 0, 0, 0.18, 2.4, 1, DARKWOOD); b.box(1.6, 0, 0, 0.18, 2.4, 1, DARKWOOD); b.cyl(0.9, 2.6, 0, 0.25, 0.6, "#d77f5b", 0.18); b.ball(0.9, 3.5, 0, 0.45, "#79b263"); b.box(-0.6, 2.6, 0, 0.9, 0.15, 0.6, "#3f6f8f"); } };

export function furnishRoom(cfg: HouseConfig, room: RoomConfig, walls: Wall[], assets: ResolvedInstance[], b: Batch): void {
  const y = levelY(cfg, room.level);
  const blocked: Rect[] = [];
  for (const i of assets) {
    if (i.level !== room.level || i.outdoor || specFor(i.kind).mount !== "floor") continue;
    const s = specFor(i.kind), turned = Math.abs(Math.sin(i.rotY)) > 0.7;
    const w = (turned ? s.d : s.w) / 2 + 0.2, d = (turned ? s.w : s.d) / 2 + 0.2;
    blocked.push({ x0: i.x - w, x1: i.x + w, z0: i.z - d, z1: i.z + d });
  }
  for (const w of walls) {
    if (w.level !== room.level) continue;
    for (const o of w.openings) {
      if (o.sill > 0 || o.kind === "open") continue;
      const r = 2.2;
      blocked.push(w.axis === "x" ? { x0: o.a, x1: o.b, z0: w.line - r, z1: w.line + r } : { z0: o.a, z1: o.b, x0: w.line - r, x1: w.line + r });
    }
  }
  const put = (item: Item, x: number, z: number, rot = 0, solid = true): boolean => {
    const turned = Math.abs(Math.sin(rot)) > 0.7;
    const w = (turned ? item.d : item.w) / 2, d = (turned ? item.w : item.d) / 2;
    const r = { x0: x - w, x1: x + w, z0: z - d, z1: z + d };
    const pad = 0.25;
    if (r.x0 < room.x + pad || r.x1 > room.x + room.w - pad || r.z0 < room.z + pad || r.z1 > room.z + room.d - pad) return false;
    if (solid && blocked.some((k) => k.x0 < r.x1 && k.x1 > r.x0 && k.z0 < r.z1 && k.z1 > r.z0)) return false;
    if (solid) blocked.push(r);
    b.at(x, y, z, rot, () => item.draw(b));
    return true;
  };
  const isOpen = (side: Side) => {
    const e = rectEdge(room, side);
    return walls.some((w) => w.level === room.level && w.axis === e.axis && Math.abs(w.line - e.line) < 0.01
      && w.openings.some((o) => o.kind === "open" && Math.min(o.b, e.b) - Math.max(o.a, e.a) > 1));
  };
  /** Tries the preferred spot on each wall, then slides along it until the item fits. */
  const against = (item: Item, sides: Side[], frac = 0.5): boolean => {
    for (const side of sides) {
      if (isOpen(side)) continue;
      const e = rectEdge(room, side), off = item.d / 2 + 0.35;
      for (const f of [frac, 0.5, 0.25, 0.75, 0.12, 0.88]) {
        const lo = e.a + item.w / 2 + 0.3, hi = e.b - item.w / 2 - 0.3;
        if (lo > hi) break;
        const p = lo + (hi - lo) * f, inward = side === "back" || side === "left" ? off : -off;
        if (e.axis === "x" ? put(item, p, e.line + inward, ROT[side]) : put(item, e.line + inward, p, ROT[side])) return true;
      }
    }
    return false;
  };
  const cx = room.x + room.w / 2, cz = room.z + room.d / 2;

  switch (room.kind) {
    case "living":
      put(rug(Math.min(11, room.w - 5), Math.min(9, room.d - 5), "#b9684c"), cx, cz, 0, false);
      against(tv, ["left", "front", "back"], 0.9) ; put(sofa(), cx + 2, cz + 3.5, Math.PI); put(sofa("#8a9f7b"), cx + 2, cz - 4.5, 0); put(coffee, cx + 2, cz);
      against(plant, ["back"], 0.02); against(shelf, ["front", "left"], 0.1);
      break;
    case "kitchen":
      kitchen(cfg, room, walls, assets, b);
      put({ w: Math.min(7, room.w - 6), d: 3, draw: (q) => { const w = Math.min(7, room.w - 6); q.box(0, 0, 0, w - 0.3, 2.9, 2.5, "#6f8c8a"); q.box(0, 2.9, 0, w, 0.18, 3, WHITE); for (const x of [-w / 4, w / 4]) { q.cyl(x, 0, 2.1, 0.1, 2, METAL); q.cyl(x, 2, 2.1, 0.55, 0.18, WOOD); } q.cyl(0.6, 3.08, 0, 0.5, 0.25, "#d77f5b", 0.65); ["#d22f2f", "#e0b04b", "#7cb562"].forEach((c, i) => q.ball(0.4 + i * 0.2, 3.4, i % 2 * 0.2, 0.16, c)); } }, cx, room.z + Math.min(8.5, room.d / 2 + 0.8));
      break;
    case "dining": put(rug(8.5, 9, "#8fa9b5"), cx, cz - 0.5, 0, false); put(table(6, 3.6), cx, cz - 0.5, Math.PI / 2); against(plant, ["back"], 0.99); break;
    case "office": put(rug(7, 6, "#a9786a"), cx, cz, 0, false); against(desk, ["left", "back", "front"], 0.95); against(shelf, ["back", "front"]); against(plant, ["front", "back"], 0); break;
    case "entry": put(rug(4, 6, "#a2543f"), cx, cz + 1, 0, false); against(console_, ["left", "right", "back"], 0.9); against(plant, ["right", "left"], 0.3); break;
    case "bedroom": {
      const c = ["#7f9fc0", "#c98f8f", "#8fb08a", "#b79bc9"][Math.floor(jitter(room.x + room.z * 3) * 4)];
      put(rug(Math.min(9, room.w - 4), 6, shade(c, 0.35)), cx, cz + 1, 0, false);
      if (against(bed(c), ["back", "left", "right"])) { against(night, ["back"], 0.2); against(night, ["back"], 0.8); }
      against(dresser, ["right", "left", "front"], 0.7); against(plant, ["front", "back"], 0);
      break;
    }
    case "bath": against(tub, ["front", "back", "left"], 0); against(shower, ["right", "back", "left"], 0.95); against(vanity(Math.min(6, room.d * 0.42)), ["left", "right", "back"], 0.3); against(toilet, ["right", "left", "back"], 0.4); break;
    case "powder": against(toilet, ["front", "left", "right"], 0.2); against(vanity(2.4), ["right", "left"], 0.5); break;
    case "closet": if (room.w < 6) against(pantry(Math.min(room.d - 2, 7)), ["right", "left"], 1); else { against(clothes(Math.min(room.d - 1.5, 11)), ["right"]); against(clothes(Math.min(room.d - 1.5, 7)), ["left"], 1); } break;
    case "laundry": {
      put(rug(5, 3, "#d7c07c"), cx, cz, 0, false);
      against({ w: 5, d: 2, draw: (q) => { q.box(0, 0, 0, 5, 2.9, 1.8, CABINET); q.box(0, 2.9, 0, 5, 0.16, 2, STONE); q.box(0, 4.8, -0.4, 5, 2.2, 1.1, CABINET); q.box(-1, 3.06, 0, 1.3, 0.6, 1, "#8fb7cf"); q.cyl(1, 3.06, 0, 0.3, 0.9, "#e08a3c"); } }, ["front", "left", "back"], 0.9);
      break;
    }
    case "mudroom": against(bench, ["right", "left"], 0.4); put(rug(5, 3, "#77806f"), cx, cz, 0, false); break;
    case "garage": against(workbench, ["back", "left"], 0.05); against(bins, ["left", "right"], 0.95); against(shelf, ["right"], 0.8); break;
    case "loft": put(rug(11, 10, "#566f8f"), cx, cz + 0.5, 0, false); put(pool, cx, cz + 0.5, Math.PI / 2); against(tv, ["left"], 0.7); against(shelf, ["right"], 0.1); break;
    case "utility": against(shelf, ["back"], 0.6); break;
    case "hall": break;
    case "stairs": break;
  }
}

/** Counters run the full back wall, leaving gaps exactly where tracked appliances stand. */
function kitchen(cfg: HouseConfig, room: RoomConfig, walls: Wall[], assets: ResolvedInstance[], b: Batch) {
  const y = levelY(cfg, room.level), h = levelHeight(cfg, room.level);
  const mine = assets.filter((i) => i.spaceId === room.id && Math.abs(i.z - room.z) < 2.6);
  const disposal = mine.find((i) => i.kind === "garbage-disposal");
  const sinkX = disposal?.x ?? room.x + room.w / 2;
  const sink: [number, number] = [sinkX - 1.4, sinkX + 1.4];
  const x0 = room.x + 0.35, x1 = room.x + room.w - 0.35, z = room.z + 0.35;
  const gaps = (list: Array<[number, number]>): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    let c = x0;
    for (const [a, e] of [...list].sort((p, q) => p[0] - q[0])) { if (a - c > 0.25) out.push([c, Math.min(a, x1)]); c = Math.max(c, e); }
    if (x1 - c > 0.25) out.push([c, x1]);
    return out;
  };
  const span = (i: ResolvedInstance): [number, number] => [i.x - specFor(i.kind).w / 2 - 0.02, i.x + specFor(i.kind).w / 2 + 0.02];
  const floor = mine.filter((i) => specFor(i.kind).mount === "floor" && specFor(i.kind).h > 1);
  for (const [a, e] of gaps([...floor.map(span), sink])) {
    b.span(a, y + 0.3, z, e, y + 2.9, z + 1.9, CABINET);
    const n = Math.max(1, Math.round((e - a) / 1.6));
    for (let i = 0; i < n; i++) { const c = a + ((i + 0.5) * (e - a)) / n; b.box(c, y + 0.45, z + 1.92, (e - a) / n - 0.12, 2.3, 0.06, "#e6dfd0"); b.box(c, y + 2.4, z + 1.98, 0.5, 0.08, 0.08, METAL); }
  }
  // Sink base stays open at the front so the disposal underneath is visible.
  b.span(sink[0], y + 0.3, z, sink[1], y + 0.45, z + 1.9, CABINET);
  b.span(sink[0], y + 0.3, z, sink[0] + 0.1, y + 2.9, z + 1.9, CABINET).span(sink[1] - 0.1, y + 0.3, z, sink[1], y + 2.9, z + 1.9, CABINET);
  for (const [a, e] of gaps(floor.filter((i) => specFor(i.kind).h > 3).map(span).concat(floor.filter((i) => i.kind === "oven-range").map(span)))) b.span(a, y + 2.95, z, e, y + 3.1, z + 2.05, STONE);
  b.box(sinkX, y + 3.08, z + 1, 2, 0.06, 1.2, "#8f979c"); b.box(sinkX, y + 3.1, z + 0.25, 0.12, 0.9, 0.12, METAL); b.box(sinkX, y + 3.95, z + 0.55, 0.12, 0.1, 0.7, METAL);
  const windows = walls.filter((w) => w.level === room.level && w.axis === "x" && Math.abs(w.line - room.z) < 0.01).flatMap((w) => w.openings).map((o): [number, number] => [o.a - 0.2, o.b + 0.2]);
  for (const [a, e] of gaps([...windows, ...mine.filter((i) => i.kind === "microwave" || i.kind === "refrigerator").map(span)])) b.span(a, y + 4.9, z, e, y + Math.min(7.6, h - 0.4), z + 1.1, CABINET);
}
