import * as THREE from "three";
import type { HouseConfig, TreeConfig } from "../config";
import { houseBounds, rectEdge } from "../layout";
import { Batch, jitter, matte, shade } from "./batch";

export interface YardModel { root: THREE.Group; stringPoles: THREE.Vector3[] }

export function buildYard(cfg: HouseConfig): YardModel {
  const c = cfg.colors, { lot, yard } = cfg, main = cfg.masses[0], b = houseBounds(cfg);
  const root = new THREE.Group(), flat = new Batch(), tall = new Batch();
  const lx1 = lot.x + lot.w, lz1 = lot.z + lot.d;

  const far = new THREE.Mesh(new THREE.CircleGeometry(420, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: shade(c.grass, -0.06) }));
  far.position.set(b.cx, -0.12, b.cz);
  root.add(far);
  for (let x = lot.x, i = 0; x < lx1 - 0.01; x += 4, i++) flat.top(x, lot.z, Math.min(x + 4, lx1), lz1, 0, i % 2 ? c.grass : c.grassAlt);

  /* Street, sidewalk, driveway, front walk */
  if (yard.street) {
    flat.top(b.cx - 260, lz1 + 3, b.cx + 260, lz1 + 27, -0.06, "#6e7176");
    flat.top(b.cx - 260, lz1 + 2.2, b.cx + 260, lz1 + 3, 0.02, shade(c.concrete, 0.2));
    for (let i = -16; i <= 16; i++) flat.top(b.cx + i * 16 - 3, lz1 + 14.7, b.cx + i * 16 + 3, lz1 + 15.3, -0.04, "#e9d27a");
    flat.top(b.cx - 260, lz1 - 6, b.cx + 260, lz1 - 2, 0.04, c.concrete);
    for (let x = lot.x - 40; x < lx1 + 40; x += 4) flat.top(x, lz1 - 6, x + 0.12, lz1 - 2, 0.05, shade(c.concrete, -0.18));
  }
  const streetZ = yard.street ? lz1 + 3 : lz1;
  let driveLeft: number | null = null, driveCenter = b.cx;
  for (const d of cfg.exteriorDoors.filter((e) => e.kind === "garage" && e.side === "front")) {
    const r = cfg.rooms.find((room) => room.id === d.room);
    if (!r) continue;
    const e = rectEdge(r, "front"), mid = e.a + d.at * (e.b - e.a), hw = d.width / 2 + 1;
    flat.top(mid - hw, e.line, mid + hw, streetZ, 0.07, c.concrete);
    for (let z = e.line + 8; z < streetZ - 3; z += 8) flat.top(mid - hw, z, mid + hw, z + 0.12, 0.08, shade(c.concrete, -0.18));
    driveLeft = mid - hw; driveCenter = mid;
  }
  const fd = cfg.exteriorDoors.find((d) => d.kind === "front" && d.side === "front"), er = fd && cfg.rooms.find((r) => r.id === fd.room);
  if (fd && er) {
    const e = rectEdge(er, "front"), x = e.a + fd.at * (e.b - e.a), z = e.line + 6.5;
    for (let i = 0; i < 4; i++) flat.top(x - 1.8, z + i * 2.6, x + 1.8, z + i * 2.6 + 2.3, 0.06, shade(c.concrete, (jitter(i) - 0.5) * 0.15));
    const turn = z + 10.4;
    flat.top(x - 1.8, turn, driveLeft !== null && driveLeft > x ? driveLeft : x + 1.8, turn + 3.4, 0.06, c.concrete);
    for (let k = x + 4; driveLeft !== null && k < driveLeft - 1; k += 4) { tall.cyl(k, 0, turn - 0.6, 0.09, 1.1, "#3b4046"); tall.cone(k, 1.1, turn - 0.6, 0.35, 0.35, "#3b4046"); }
  }

  /* Flower beds and shrubs along the front, clear of the porch and garage */
  const fz = main.z + main.d;
  const doorX = fd && er ? er.x + er.w * fd.at : null;
  const wing = cfg.masses.slice(1).filter((m) => Math.abs(m.z - fz) < 0.1);
  for (let x = main.x + 1.2, i = 0; x < main.x + main.w - 1; x += 2.3, i++) {
    if (doorX !== null && Math.abs(x - doorX) < 6) continue;
    if (wing.some((m) => x > m.x - 1.4 && x < m.x + m.w + 1)) continue;
    flat.top(x - 1.2, fz + 0.4, x + 1.2, fz + 3.6, 0.05, "#7a5a42");
    tall.ball(x, 0.9, fz + 1.6, 1.15 + jitter(i) * 0.35, jitter(i + 3) > 0.5 ? c.leaf : c.leafAlt, 1, 0.9);
    for (let k = 0; k < 3; k++) tall.ball(x - 0.8 + k * 0.8, 0.45, fz + 3, 0.26, ["#e77b8a", "#f2c14e", "#b98be0", "#f6f1e4"][(i + k) % 4], 0);
  }

  /* Backyard fence, returning to the house on both sides */
  if (yard.fenceHeight > 0) {
    const h = yard.fenceHeight, gateZ = main.z + Math.min(8, main.d / 3);
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.95), alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        tall.box(x, 0, z, alongX ? 0.86 : 0.14, h - 0.15 + jitter(i * 3 + x0) * 0.22, alongX ? 0.14 : 0.86, shade(c.fence, (jitter(i + z0) - 0.5) * 0.24));
      }
      for (const k of [0.25, 0.8]) tall.span(Math.min(x0, x1) - 0.1, h * k, Math.min(z0, z1) - 0.1, Math.max(x0, x1) + 0.1, h * k + 0.3, Math.max(z0, z1) + 0.1, shade(c.fence, -0.15));
    };
    run(lot.x, lot.z, lx1, lot.z); run(lot.x, lot.z, lot.x, gateZ); run(lx1, lot.z, lx1, gateZ);
    run(lot.x, gateZ, main.x - 0.4, gateZ); run(main.x + main.w + 0.4, gateZ, lx1, gateZ);
  }

  /* Patio with table, umbrella and grill */
  const stringPoles: THREE.Vector3[] = [];
  if (yard.patio) {
    const p = yard.patio, x0 = main.x + p.at, z1 = main.z - 0.3, z0 = z1 - p.d;
    for (let x = x0; x < x0 + p.w - 0.01; x += 2) for (let z = z0; z < z1 - 0.01; z += 2) flat.top(x, z, Math.min(x + 1.92, x0 + p.w), Math.min(z + 1.92, z1), 0.1, shade(c.concrete, (jitter(x * 7 + z) - 0.5) * 0.2));
    const tx = x0 + p.w * 0.3, tz = z0 + p.d * 0.45;
    tall.cyl(tx, 2.2, tz, 1.9, 0.18, "#f4efe3", 1.9, 18).cyl(tx, 0, tz, 0.14, 8, "#8a6b4d").cone(tx, 7.2, tz, 4.2, 1.7, "#d8694a", 8);
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + 0.5; tall.box(tx + Math.cos(a) * 3, 1.3, tz + Math.sin(a) * 3, 1.3, 0.2, 1.3, "#4f7f86", -a); tall.cyl(tx + Math.cos(a) * 3, 0, tz + Math.sin(a) * 3, 0.5, 1.3, "#3b4046", 0.2); }
    const gx = x0 + p.w - 2.4, gz = z0 + 2;
    tall.box(gx, 0.3, gz, 3, 2.6, 1.7, "#3a3f45"); tall.cyl(gx, 2.9, gz, 1.15, 0.9, "#22262b", 0.8, 14); tall.box(gx, 3.1, gz - 0.95, 1.7, 0.12, 0.12, "#c3c8cc");
    for (const x of [x0 + 0.5, x0 + p.w - 0.5]) { tall.cyl(x, 0, z0 + 0.5, 0.14, 9, "#6c4a30"); stringPoles.push(new THREE.Vector3(x, 9, z0 + 0.5)); }
  }

  yard.trees.forEach((t, i) => drawTree(tall, t, i, cfg));
  if (yard.mailbox && yard.street) {
    const x = (driveLeft ?? b.cx) - 2;
    tall.box(x, 0, lz1 + 0.6, 0.35, 3.3, 0.35, "#8a6b4d"); tall.box(x, 3.3, lz1 + 0.9, 0.9, 0.9, 1.7, "#39648c"); tall.box(x + 0.5, 3.7, lz1 + 0.5, 0.08, 0.7, 0.2, "#d22f2f");
  }
  if (yard.car && driveLeft !== null) drawCar(tall, driveCenter - 4, b.z1 + 11);

  root.add(flat.mesh(matte(), false), tall.mesh(matte()));
  return { root, stringPoles };
}

function drawTree(b: Batch, t: TreeConfig, i: number, cfg: HouseConfig) {
  const { leaf, leafAlt, trunk } = cfg.colors, s = t.size;
  b.at(t.x, 0, t.z, jitter(i) * 6, () => {
    if (t.kind === "pine") {
      b.cyl(0, 0, 0, 0.8 * s, 9 * s, trunk, 0.5 * s, 8);
      for (let k = 0; k < 4; k++) b.cone(0, (6 + k * 4.6) * s, 0, (5.6 - k * 1.15) * s, 7 * s, shade(k % 2 ? leaf : leafAlt, -0.22), 9);
    } else if (t.kind === "crepe") {
      for (let k = 0; k < 3; k++) { const a = (k * Math.PI * 2) / 3; b.add(new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 8 * s, 6), "#b99b7c", new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2)).setPosition(-Math.sin(a) * 0.7 * s, 4 * s, Math.cos(a) * 0.7 * s)); }
      for (let k = 0; k < 7; k++) b.ball(Math.cos(k * 2.4) * 2.4 * s, (8.5 + jitter(k + i) * 2.6) * s, Math.sin(k * 2.4) * 2.4 * s, (1.7 + jitter(k) * 0.7) * s, ["#e58fa8", "#efabc0", "#d97796"][k % 3]);
    } else {
      const oak = t.kind === "oak", h = (oak ? 9 : 7) * s, n = oak ? 10 : 6, spread = (oak ? 5 : 2.6) * s;
      b.cyl(0, 0, 0, 1.15 * s, h, trunk, 0.65 * s, 8);
      for (let k = 0; k < n; k++) { const a = k * 2.4, r = k === 0 ? 0 : spread * (0.55 + jitter(k + i * 5) * 0.5); b.ball(Math.cos(a) * r, h + (1 + jitter(k * 3 + i) * 3.6) * s, Math.sin(a) * r, (3 + jitter(k + i) * 1.3) * s, shade(k % 2 ? leaf : leafAlt, (jitter(k) - 0.5) * 0.14), 1, 0.82); }
    }
  });
}

function drawCar(b: Batch, x: number, z: number) {
  const paint = "#3f7f93";
  b.at(x, 0.08, z, 0, () => {
    b.box(0, 1, 0, 6, 1.9, 14.5, paint); b.box(0, 2.9, -0.6, 5.3, 1.8, 7.6, "#2c3a44"); b.box(0, 4.5, -0.6, 5.1, 0.35, 7, paint);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.CylinderGeometry(1.15, 1.15, 0.8, 14), "#24282c", new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(sx * 2.8, 1.15, sz * 4.6));
    for (const sx of [-2.1, 2.1]) { b.box(sx, 1.9, 7.27, 1.1, 0.5, 0.08, "#fdf3cf"); b.box(sx, 1.9, -7.27, 1.1, 0.5, 0.08, "#c0392b"); }
    b.box(0, 1.3, 7.27, 2, 0.5, 0.08, "#f4f4f0");
  });
}
