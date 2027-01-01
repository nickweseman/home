/** Illustrative utility animations. They are decoration driven by config, not live device readings. */
import * as THREE from "three";
import type { HouseConfig } from "../config";
import { getSpace, levelHeight, levelY } from "../layout";
import type { YardModel } from "./yard";
import type { HouseModel } from "./house";
import { jitter } from "./batch";

export interface OverlayToggles { sprinklers: boolean; airflow: boolean; wifi: boolean; stringLights: boolean }
const UNVENTED = new Set(["garage", "closet", "stairs", "utility", "mudroom"]);
const DROPS = 46, PUFFS = 26;

function softDot(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  if (g) {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.5, "rgba(255,255,255,0.7)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  }
  return new THREE.CanvasTexture(c);
}

export class Overlays {
  readonly root = new THREE.Group();
  private dot = softDot();
  private zones: Array<{ name: string; points: THREE.Points; heads: Array<[number, number]>; at: THREE.Vector3; reach: number }> = [];
  private vents: Array<{ points: THREE.Points; level: number; x: number; z: number; y: number; h: number; r: number }> = [];
  private wifi: Array<{ group: THREE.Group; ring: THREE.Mesh; level: number }> = [];
  private lights: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  toggles: OverlayToggles = { sprinklers: false, airflow: false, wifi: false, stringLights: false };
  activeZone = -1;
  /** When the sprinklers were switched on, so a run always begins with the first zone. */
  private zoneStart = -1;

  constructor(private cfg: HouseConfig, house: HouseModel, yard: YardModel) {
    const headSpots: THREE.Vector3[] = [];
    for (const z of cfg.yard.sprinklerZones) {
      const nx = Math.max(1, Math.round(z.w / 14)), nz = Math.max(1, Math.round(z.d / 14));
      const heads: Array<[number, number]> = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const p: [number, number] = [z.x + ((i + 0.5) * z.w) / nx, z.z + ((j + 0.5) * z.d) / nz];
        heads.push(p); headSpots.push(new THREE.Vector3(p[0], 0.3, p[1]));
      }
      const points = this.points(heads.length * DROPS, "#dff5ff", 1.5);
      this.zones.push({ name: z.name, points, heads, at: new THREE.Vector3(z.x + z.w / 2, 6, z.z + z.d / 2), reach: Math.min(8, z.w / nx / 1.8, z.d / nz / 1.5) });
    }
    this.heads = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 0.6, 8), new THREE.MeshLambertMaterial({ color: "#2f353b" }), Math.max(1, headSpots.length));
    headSpots.forEach((p, i) => this.heads.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
    this.root.add(this.heads);

    for (const r of cfg.rooms) {
      if (UNVENTED.has(r.kind)) continue;
      const y = levelY(cfg, r.level), h = levelHeight(cfg, r.level), big = r.w * r.d > 200 ? 2 : 1;
      const points = this.points(PUFFS * big, "#bfe6ff", 1.1);
      this.vents.push({ points, level: r.level, x: r.x + r.w / 2, z: r.z + r.d / 2, y, h: h - 0.3, r: Math.min(r.w, r.d) * 0.42 });
    }

    /* String lights along every eave and out to the patio poles */
    const bulbs: THREE.Vector3[] = [];
    for (const [a, b] of house.eaves) {
      const n = Math.max(2, Math.round(a.distanceTo(b) / 1.9));
      for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n); p.y -= 0.35 + (i % 2) * 0.12; bulbs.push(p); }
    }
    const main = cfg.masses[0];
    for (const pole of yard.stringPoles) {
      const end = new THREE.Vector3(pole.x, cfg.foundation + 8.5, main.z - 0.6);
      for (let i = 0; i <= 8; i++) { const t = i / 8, p = pole.clone().lerp(end, t); p.y -= Math.sin(t * Math.PI) * 1.2; bulbs.push(p); }
    }
    if (yard.stringPoles.length === 2) for (let i = 1; i < 12; i++) { const t = i / 12, p = yard.stringPoles[0].clone().lerp(yard.stringPoles[1], t); p.y -= Math.sin(t * Math.PI) * 1.4; bulbs.push(p); }
    this.lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial(), Math.max(1, bulbs.length));
    const palette = ["#ff5a4d", "#ffd166", "#4cd07d", "#4da3ff", "#ff8ad8"].map((c) => new THREE.Color(c));
    bulbs.forEach((p, i) => { this.lights.setMatrixAt(i, new THREE.Matrix4().setPosition(p)); this.lights.setColorAt(i, palette[i % 5]); });
    this.root.add(this.lights);
    this.apply();
  }

  private points(n: number, color: string, size: number): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color, size, map: this.dot, transparent: true, depthWrite: false, opacity: 0.85 }));
    p.frustumCulled = false;
    this.root.add(p);
    return p;
  }
  setWifi(nodes: Array<{ x: number; y: number; z: number; level: number }>): void {
    for (const w of this.wifi) { this.root.remove(w.group); w.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); }); }
    this.wifi = nodes.map((n) => {
      const group = new THREE.Group();
      group.position.set(n.x, n.y, n.z);
      for (const [k, o] of [[1, 0.07], [0.66, 0.09], [0.33, 0.13]]) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(this.cfg.wifiRadius * k, 28, 18), new THREE.MeshBasicMaterial({ color: "#22b8cf", transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }));
        group.add(m);
      }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#0ea5c6", transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      group.add(ring);
      this.root.add(group);
      return { group, ring, level: n.level };
    });
    this.apply();
  }
  set(t: OverlayToggles): void {
    if (t.sprinklers && !this.toggles.sprinklers) { this.activeZone = -1; this.zoneStart = -1; }
    this.toggles = t;
    this.apply();
  }
  private visibleLevel: (level: number) => boolean = () => true;
  private roofOn = true;
  setVisibleLevels(f: (level: number) => boolean, roofOn: boolean): void { this.visibleLevel = f; this.roofOn = roofOn; this.apply(); }
  private apply(): void {
    const t = this.toggles;
    this.heads.visible = t.sprinklers;
    this.zones.forEach((z, i) => { z.points.visible = t.sprinklers && i === this.activeZone; });
    this.vents.forEach((v) => { v.points.visible = t.airflow && this.visibleLevel(v.level); });
    this.wifi.forEach((w) => { w.group.visible = t.wifi && this.visibleLevel(w.level); });
    this.lights.visible = t.stringLights && this.roofOn;
  }
  get animating(): boolean { return this.toggles.sprinklers || this.toggles.airflow || this.toggles.wifi; }
  /** Returns the sprinkler zone now running, for its label. */
  update(time: number): { name: string; at: THREE.Vector3 } | null {
    const { toggles: t, zones } = this;
    if (t.airflow) for (const v of this.vents) {
      if (!v.points.visible) continue;
      const pos = v.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const p = (time * 0.16 + jitter(i + v.x)) % 1, a = i * 2.399 + p * 1.6, r = v.r * Math.pow(p, 0.7);
        pos.setXYZ(i, v.x + Math.cos(a) * r, v.y + 0.4 + v.h * (1 - p * p) * 0.95, v.z + Math.sin(a) * r);
      }
      pos.needsUpdate = true;
    }
    if (t.wifi) for (const w of this.wifi) {
      const p = (time * 0.35) % 1, r = this.cfg.wifiRadius * p;
      w.ring.scale.set(r, 1, r);
      (w.ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - p);
    }
    if (!t.sprinklers || zones.length === 0) return null;
    if (this.zoneStart < 0) this.zoneStart = time;
    const active = Math.floor((time - this.zoneStart) / 6) % zones.length;
    if (active !== this.activeZone) { this.activeZone = active; this.apply(); }
    const z = zones[active], pos = z.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    let k = 0;
    z.heads.forEach(([hx, hz], h) => {
      const sweep = time * 1.1 + h;
      for (let i = 0; i < DROPS; i++) {
        const p = (time * 0.75 + jitter(i * 3 + h)) % 1, a = sweep + (i % 3) * 2.094 + jitter(i + h * 7) * 0.5, r = z.reach * p;
        pos.setXYZ(k++, hx + Math.cos(a) * r, 0.6 + 4.2 * 4 * p * (1 - p) * 0.8, hz + Math.sin(a) * r);
      }
    });
    pos.needsUpdate = true;
    return { name: z.name, at: z.at };
  }
  dispose(): void { this.dot.dispose(); this.lights.dispose(); }
}

/** Floor position helper for anything that needs the centre of a named place. */
export function spaceCenter(cfg: HouseConfig, id: string): THREE.Vector3 | null {
  const s = getSpace(cfg, id);
  return s ? new THREE.Vector3(s.x + s.w / 2, s.y + 3, s.z + s.d / 2) : null;
}
