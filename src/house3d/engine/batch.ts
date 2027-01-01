import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Small deterministic noise so planks, pickets and leaves vary without changing between reloads. */
export function jitter(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function shade(color: string, amount: number): string {
  const c = new THREE.Color(color);
  return `#${(amount >= 0 ? c.lerp(new THREE.Color("#ffffff"), amount) : c.lerp(new THREE.Color("#000000"), -amount)).getHexString()}`;
}

/**
 * Collects colored primitives and merges them into one mesh, so a whole floor
 * of furniture costs a single draw call.
 */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private matrix = new THREE.Matrix4();

  /** Runs `fn` with every primitive placed relative to this origin and heading. */
  at(x: number, y: number, z: number, rotY: number, fn: () => void): void {
    const prev = this.matrix.clone();
    this.matrix.multiply(new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z));
    fn();
    this.matrix = prev;
  }
  add(geometry: THREE.BufferGeometry, color: string, local?: THREE.Matrix4): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geometry.dispose();
    g.deleteAttribute("uv");
    if (local) g.applyMatrix4(local);
    g.applyMatrix4(this.matrix);
    g.computeVertexNormals();
    const c = new THREE.Color(color);
    const n = g.getAttribute("position").count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }
  /** Box standing on y, centred on x/z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, rotY = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y + h / 2, z));
  }
  /** Box from corner to corner. */
  span(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string): this {
    return this.box((x0 + x1) / 2, Math.min(y0, y1), (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), color);
  }
  cyl(x: number, y: number, z: number, r: number, h: number, color: string, rTop = r, seg = 12): this {
    return this.add(new THREE.CylinderGeometry(rTop, r, h, seg), color, new THREE.Matrix4().setPosition(x, y + h / 2, z));
  }
  /** Cylinder lying along the z axis (knobs, dials, drum doors). */
  disc(x: number, y: number, z: number, r: number, depth: number, color: string, seg = 16): this {
    return this.add(new THREE.CylinderGeometry(r, r, depth, seg), color, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z));
  }
  ball(x: number, y: number, z: number, r: number, color: string, detail = 1, squash = 1): this {
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, new THREE.Matrix4().makeScale(1, squash, 1).setPosition(x, y, z));
  }
  cone(x: number, y: number, z: number, r: number, h: number, color: string, seg = 8): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, new THREE.Matrix4().setPosition(x, y + h / 2, z));
  }
  quad(p: [THREE.Vector3Like, THREE.Vector3Like, THREE.Vector3Like, THREE.Vector3Like], color: string): this {
    const [a, b, c, d] = p;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]), 3));
    return this.add(g, color);
  }
  /** Flat rectangle facing up. */
  top(x0: number, z0: number, x1: number, z1: number, y: number, color: string): this {
    return this.quad([{ x: x0, y, z: z0 }, { x: x0, y, z: z1 }, { x: x1, y, z: z1 }, { x: x1, y, z: z0 }], color);
  }
  get empty() { return this.parts.length === 0; }
  geometry(): THREE.BufferGeometry {
    const g = this.parts.length ? mergeGeometries(this.parts) : new THREE.BufferGeometry();
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
  mesh(material: THREE.Material, cast = true, receive = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }
}

export const matte = (extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...extra });

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
  });
}
