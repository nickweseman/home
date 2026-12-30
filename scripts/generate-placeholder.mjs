// Generates a deterministic, lightweight placeholder dollhouse GLB at public/models/house.glb
// containing a floor slab, low cutaway walls, and 22 named proxy objects matching the exact
// model_object_name of every seeded asset in migrations/0002_seed.sql.
// Usage: node scripts/generate-placeholder.mjs [outputPath]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function createBoxGeometry(w, h, d) {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  // 6 faces * 4 vertices = 24 vertices (flat normals)
  const positions = [];
  const normals = [];
  const indices = [];

  const faces = [
    // +X
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    // -X
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    // +Y
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    // -Y
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
    // +Z
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    // -Z
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
  ];

  for (const f of faces) {
    const base = positions.length / 3;
    for (const p of f.v) {
      positions.push(p[0], p[1], p[2]);
      normals.push(f.n[0], f.n[1], f.n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

function createCylinderGeometry(radius, height, segments = 16) {
  const hy = height / 2;
  const positions = [];
  const normals = [];
  const indices = [];

  // Side quads
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const base = positions.length / 3;

    positions.push(
      radius * c0, -hy, radius * s0,
      radius * c1, -hy, radius * s1,
      radius * c1, hy, radius * s1,
      radius * c0, hy, radius * s0
    );
    normals.push(c0, 0, s0, c1, 0, s1, c1, 0, s1, c0, 0, s0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Top cap
  const topCenter = positions.length / 3;
  positions.push(0, hy, 0);
  normals.push(0, 1, 0);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(radius * Math.cos(a), hy, radius * Math.sin(a));
    normals.push(0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    const curr = topCenter + 1 + i;
    const next = topCenter + 1 + ((i + 1) % segments);
    indices.push(topCenter, next, curr);
  }

  // Bottom cap
  const botCenter = positions.length / 3;
  positions.push(0, -hy, 0);
  normals.push(0, -1, 0);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(radius * Math.cos(a), -hy, radius * Math.sin(a));
    normals.push(0, -1, 0);
  }
  for (let i = 0; i < segments; i++) {
    const curr = botCenter + 1 + i;
    const next = botCenter + 1 + ((i + 1) % segments);
    indices.push(botCenter, curr, next);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

class GlbBuilder {
  constructor() {
    this.chunks = [];
    this.byteLength = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.materials = [];
    this.materialMap = new Map();
    this.meshes = [];
    this.nodes = [];
    this.sceneNodes = [];
  }

  pad4() {
    const rem = this.byteLength % 4;
    if (rem !== 0) {
      const pad = 4 - rem;
      this.chunks.push(Buffer.alloc(pad));
      this.byteLength += pad;
    }
  }

  appendBuffer(typedArray, target) {
    this.pad4();
    const byteOffset = this.byteLength;
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    this.chunks.push(buf);
    this.byteLength += buf.byteLength;
    const viewIdx = this.bufferViews.length;
    this.bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: buf.byteLength,
      target,
    });
    return viewIdx;
  }

  getMaterial(key, rgba, roughness = 0.75, metallic = 0.05) {
    if (this.materialMap.has(key)) return this.materialMap.get(key);
    const idx = this.materials.length;
    this.materials.push({
      name: key,
      pbrMetallicRoughness: {
        baseColorFactor: rgba,
        roughnessFactor: roughness,
        metallicFactor: metallic,
      },
    });
    this.materialMap.set(key, idx);
    return idx;
  }

  addObject({ name, geometry, position, colorKey, rgba, roughness, metallic }) {
    const posView = this.appendBuffer(geometry.positions, 34962);
    const normView = this.appendBuffer(geometry.normals, 34962);
    const idxView = this.appendBuffer(geometry.indices, 34963);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < geometry.positions.length; i += 3) {
      const x = geometry.positions[i];
      const y = geometry.positions[i + 1];
      const z = geometry.positions[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const posAcc = this.accessors.length;
    this.accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: geometry.positions.length / 3,
      type: "VEC3",
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normAcc = this.accessors.length;
    this.accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: geometry.normals.length / 3,
      type: "VEC3",
    });

    const idxAcc = this.accessors.length;
    this.accessors.push({
      bufferView: idxView,
      componentType: 5123, // UNSIGNED_SHORT
      count: geometry.indices.length,
      type: "SCALAR",
    });

    const matIdx = this.getMaterial(colorKey, rgba, roughness, metallic);
    const meshIdx = this.meshes.length;
    this.meshes.push({
      name: `${name}_mesh`,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: matIdx,
        },
      ],
    });

    const nodeIdx = this.nodes.length;
    this.nodes.push({
      name,
      mesh: meshIdx,
      translation: position,
    });
    this.sceneNodes.push(nodeIdx);
  }

  toGlbBuffer() {
    this.pad4();
    const binBuf = Buffer.concat(this.chunks);
    const gltf = {
      asset: {
        version: "2.0",
        generator: "home-placeholder-generator",
      },
      scene: 0,
      scenes: [{ name: "PlaceholderHouse", nodes: this.sceneNodes }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: binBuf.byteLength }],
    };

    const jsonStr = JSON.stringify(gltf);
    let jsonBuf = Buffer.from(jsonStr, "utf8");
    const jsonPad = (4 - (jsonBuf.byteLength % 4)) % 4;
    if (jsonPad > 0) {
      jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
    }

    const totalLength = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); // "glTF"
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(totalLength, 8);

    const jsonChunkHeader = Buffer.alloc(8);
    jsonChunkHeader.writeUInt32LE(jsonBuf.byteLength, 0);
    jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

    const binChunkHeader = Buffer.alloc(8);
    binChunkHeader.writeUInt32LE(binBuf.byteLength, 0);
    binChunkHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

    return Buffer.concat([header, jsonChunkHeader, jsonBuf, binChunkHeader, binBuf]);
  }
}

export function buildPlaceholderHouseGlb() {
  const b = new GlbBuilder();

  // --- Architecture (prefixed with __house_ so click raycast ignores them) ---
  // Floor slab: 12m x 9m (y = -0.1 to 0)
  b.addObject({
    name: "__house_floor",
    geometry: createBoxGeometry(12.2, 0.2, 9.2),
    position: [0, -0.1, 0],
    colorKey: "floor",
    rgba: [0.88, 0.87, 0.84, 1],
    roughness: 0.9,
  });

  // Low cutaway exterior walls (height 1.8m, thickness 0.16m)
  const wallColor = [0.95, 0.95, 0.93, 1];
  const wallSpecs = [
    ["__house_wall_north", [12.2, 1.8, 0.16], [0, 0.9, -4.52]],
    ["__house_wall_west", [0.16, 1.8, 9.2], [-6.02, 0.9, 0]],
    ["__house_wall_east", [0.16, 1.8, 9.2], [6.02, 0.9, 0]],
    // Low front wall segments leaving an entry & garage opening
    ["__house_wall_south_left", [1.2, 0.9, 0.16], [-5.4, 0.45, 4.52]],
    ["__house_wall_south_mid", [3.0, 0.9, 0.16], [-0.4, 0.45, 4.52]],
    ["__house_wall_south_right", [3.4, 0.9, 0.16], [4.3, 0.45, 4.52]],
    // Interior room dividers (cutaway height 1.2m): Garage | Utility/Living | Kitchen
    ["__house_div_garage", [0.14, 1.2, 7.6], [-2.1, 0.6, -0.7]],
    ["__house_div_kitchen", [0.14, 1.2, 7.2], [2.2, 0.6, -0.9]],
    ["__house_div_utility", [4.3, 1.2, 0.14], [0.05, 0.6, -0.4]],
  ];
  for (const [name, size, pos] of wallSpecs) {
    b.addObject({
      name,
      geometry: createBoxGeometry(size[0], size[1], size[2]),
      position: pos,
      colorKey: "wall",
      rgba: wallColor,
      roughness: 0.85,
    });
  }

  // --- 22 Seeded Asset Proxies (exact model_object_name from migrations/0002_seed.sql) ---
  const assets = [
    // Garage (west wing: x in [-5.8, -2.3])
    { name: "water-heater", geom: createCylinderGeometry(0.36, 1.55, 18), pos: [-5.1, 0.775, -3.5], key: "sys_steel", rgba: [0.76, 0.81, 0.86, 1], metal: 0.35 },
    { name: "breaker-panel", geom: createBoxGeometry(0.14, 0.75, 0.48), pos: [-5.86, 1.15, -1.6], key: "loc_slate", rgba: [0.45, 0.49, 0.54, 1], metal: 0.25 },
    { name: "main-water-shutoff", geom: createCylinderGeometry(0.18, 0.45, 12), pos: [-5.55, 0.225, -0.2], key: "loc_brass", rgba: [0.76, 0.58, 0.28, 1], metal: 0.45 },
    { name: "rachio-sprinkler", geom: createBoxGeometry(0.12, 0.32, 0.36), pos: [-2.28, 1.1, 1.2], key: "smart_blue", rgba: [0.35, 0.65, 0.88, 1], metal: 0.1 },
    { name: "garage-door", geom: createBoxGeometry(3.2, 1.65, 0.18), pos: [-3.9, 0.825, 4.4], key: "sys_door", rgba: [0.82, 0.84, 0.87, 1], metal: 0.15 },

    // Utility / Laundry (north-center: x in [-1.9, 2.0], z in [-4.3, -0.6])
    { name: "hvac-system", geom: createBoxGeometry(0.85, 1.65, 0.85), pos: [-1.25, 0.825, -3.5], key: "sys_hvac", rgba: [0.68, 0.73, 0.78, 1], metal: 0.3 },
    { name: "washer", geom: createBoxGeometry(0.74, 0.95, 0.76), pos: [0.2, 0.475, -3.6], key: "app_white", rgba: [0.93, 0.94, 0.96, 1], metal: 0.1 },
    { name: "dryer", geom: createBoxGeometry(0.74, 0.95, 0.76), pos: [1.15, 0.475, -3.6], key: "app_white", rgba: [0.93, 0.94, 0.96, 1], metal: 0.1 },
    { name: "yolink-water-sensor", geom: createCylinderGeometry(0.18, 0.12, 12), pos: [-0.35, 0.06, -2.5], key: "smart_teal", rgba: [0.25, 0.68, 0.68, 1], metal: 0.1 },

    // Kitchen (east wing: x in [2.4, 5.8])
    { name: "refrigerator", geom: createBoxGeometry(0.92, 1.85, 0.85), pos: [3.1, 0.925, -3.6], key: "app_steel", rgba: [0.78, 0.81, 0.84, 1], metal: 0.4 },
    { name: "oven-range", geom: createBoxGeometry(0.85, 0.92, 0.78), pos: [4.5, 0.46, -3.65], key: "app_dark", rgba: [0.35, 0.38, 0.42, 1], metal: 0.35 },
    { name: "microwave", geom: createBoxGeometry(0.75, 0.42, 0.46), pos: [4.5, 1.48, -3.85], key: "app_dark", rgba: [0.35, 0.38, 0.42, 1], metal: 0.35 },
    { name: "dishwasher", geom: createBoxGeometry(0.68, 0.86, 0.68), pos: [5.35, 0.43, -1.6], key: "app_steel", rgba: [0.78, 0.81, 0.84, 1], metal: 0.4 },
    { name: "garbage-disposal", geom: createCylinderGeometry(0.22, 0.45, 14), pos: [5.35, 0.225, -0.45], key: "app_disp", rgba: [0.38, 0.42, 0.48, 1], metal: 0.3 },

    // Living / Entry / Smart Devices (south-center: x in [-1.9, 2.0], z in [-0.2, 4.3])
    { name: "nest-thermostat", geom: createCylinderGeometry(0.18, 0.12, 14), pos: [-1.96, 1.15, 0.8], key: "smart_nest", rgba: [0.22, 0.25, 0.3, 1], metal: 0.3 },
    { name: "smoke-co-detectors", geom: createCylinderGeometry(0.24, 0.1, 16), pos: [0.0, 1.55, 1.1], key: "sys_smoke", rgba: [0.96, 0.96, 0.96, 1], metal: 0.05 },
    { name: "deco-mesh", geom: createCylinderGeometry(0.16, 0.42, 14), pos: [1.55, 0.21, 0.5], key: "smart_white", rgba: [0.94, 0.95, 0.97, 1], metal: 0.05 },
    { name: "yoolax-blinds", geom: createBoxGeometry(1.75, 0.22, 0.18), pos: [4.2, 1.35, 4.2], key: "smart_blind", rgba: [0.85, 0.82, 0.76, 1], metal: 0.05 },
    { name: "eufy-lock", geom: createBoxGeometry(0.18, 0.34, 0.16), pos: [1.55, 0.95, 4.35], key: "smart_lock", rgba: [0.28, 0.31, 0.36, 1], metal: 0.4 },
    { name: "eufy-doorbell", geom: createBoxGeometry(0.14, 0.26, 0.12), pos: [2.15, 1.05, 4.58], key: "smart_lock", rgba: [0.28, 0.31, 0.36, 1], metal: 0.4 },

    // Exterior / Cutaway Roof & Gutters (along back north edge so interior stays visible)
    { name: "roof", geom: createBoxGeometry(12.6, 0.22, 2.2), pos: [0, 2.02, -3.7], key: "sys_roof", rgba: [0.56, 0.42, 0.36, 1], metal: 0.05 },
    { name: "gutters", geom: createBoxGeometry(12.8, 0.16, 0.22), pos: [0, 1.88, -4.82], key: "sys_gutter", rgba: [0.72, 0.74, 0.77, 1], metal: 0.3 },
  ];

  for (const a of assets) {
    b.addObject({
      name: a.name,
      geometry: a.geom,
      position: a.pos,
      colorKey: a.key,
      rgba: a.rgba,
      roughness: 0.65,
      metallic: a.metal,
    });
  }

  return b.toGlbBuffer();
}

// Run when invoked directly via CLI
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))) {
  const outPath = resolve(process.argv[2] ?? "public/models/house.glb");
  mkdirSync(dirname(outPath), { recursive: true });
  const glb = buildPlaceholderHouseGlb();
  writeFileSync(outPath, glb);
  console.log(`Generated placeholder house GLB: ${outPath} (${glb.byteLength} bytes)`);
}
