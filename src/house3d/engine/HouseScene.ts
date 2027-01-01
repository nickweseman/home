/**
 * The three.js side of /3d. React owns all state and pushes it in through the
 * setters; the scene only reports clicks, hovers and drops back out. It renders
 * on demand, so an idle view costs no battery.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { HouseConfig } from "../config";
import { getSpace, houseBounds, levelHeight, levelY, massTopY, resolveCollision, spaceAt, stairProgress, wallBlockers } from "../layout";
import type { Blocker } from "../layout";
import { specFor } from "../placement";
import type { ResolvedAsset, ResolvedInstance } from "../placement";
import { blindsOpenness, sunDirection } from "../visuals";
import { drawAsset } from "./assetModels";
import { Batch, disposeTree } from "./batch";
import { buildHouse } from "./house";
import type { HouseModel } from "./house";
import { LabelLayer } from "./labels";
import type { SceneLabel } from "./labels";
import { Overlays } from "./overlays";
import type { OverlayToggles } from "./overlays";
import { buildYard } from "./yard";

/** exterior, xray, roofless, walk, or floor-N / plan-N for one floor. */
export type ViewMode = "exterior" | "xray" | "roofless" | "walk" | `floor-${number}` | `plan-${number}`;
export interface AssetLook { color: string | null; strength: number; pulse: boolean; pin: boolean; dim: boolean }
export interface SceneCallbacks {
  onSelect(assetId: string | null): void;
  onDrop(assetId: string, x: number, z: number, level: number): void;
  onWalkSpace(name: string): void;
}
export type BlindsMode = "auto" | "open" | "closed";

interface AssetNode {
  resolved: ResolvedAsset; name: string; material: THREE.MeshLambertMaterial;
  parts: Array<{ object: THREE.Object3D; instance: ResolvedInstance | null; proxy: THREE.Mesh | null; halo: THREE.Sprite | null }>;
  pin: THREE.Sprite; look: AssetLook; flashUntil: number;
}
const DEFAULT_LOOK: AssetLook = { color: null, strength: 0, pulse: false, pin: false, dim: false };
const COPPER = new THREE.Color("#e07a38"), WHITE = new THREE.Color("#ffffff");
const EYE = 5.4, WALK_RADIUS = 0.85;

function circleTexture(ring: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    if (ring) {
      g.fillStyle = "#ffffff"; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fill();
      g.lineWidth = 5; g.strokeStyle = "rgba(15,23,42,0.55)"; g.stroke();
    } else {
      const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      r.addColorStop(0, "rgba(255,255,255,0.95)"); r.addColorStop(0.35, "rgba(255,255,255,0.5)"); r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }
  }
  return new THREE.CanvasTexture(c);
}

export class HouseScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private persp = new THREE.PerspectiveCamera(42, 1, 0.4, 900);
  private ortho = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 400);
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  private controls: OrbitControls;
  private labels = new LabelLayer();
  private hemi = new THREE.HemisphereLight("#ffffff", "#8a9a70", 1.2);
  private sun = new THREE.DirectionalLight("#fff3dd", 2.4);
  private fill = new THREE.DirectionalLight("#cfe0ff", 0.5);
  private porch = new THREE.PointLight("#ffcf87", 0, 46, 1.6);
  private inside = new THREE.PointLight("#ffdca8", 0, 70, 1.3);
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private stars: THREE.Points;
  private sunBall: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private haloTex = circleTexture(false);
  private pinTex = circleTexture(true);

  private house!: HouseModel;
  private overlays!: Overlays;
  private built: THREE.Group | null = null;
  private assetRoot = new THREE.Group();
  private nodes = new Map<string, AssetNode>();
  private heat = new THREE.Group();
  private beams = new THREE.Group();
  private selectBox: THREE.Box3Helper | null = null;
  private roomBox: THREE.Box3Helper | null = null;

  private view: ViewMode = "exterior";
  private hour = 13;
  private day = 100;
  private blindsMode: BlindsMode = "auto";
  private looks = new Map<string, AssetLook>();
  private baseLabels: SceneLabel[] = [];
  private flashes = new Map<string, { text: string; sub: string; until: number }>();
  private selected: string | null = null;
  private hovered: string | null = null;
  private emergency: string[] = [];
  private editing = false;

  private raf = 0;
  private last = 0;
  private time = 0;
  private dirty = true;
  private disposed = false;
  private tween: { t: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null;
  private ray = new THREE.Raycaster();
  private pointer: { x: number; y: number } | null = null;
  private down: { x: number; y: number; id: number } | null = null;
  private touches = new Set<number>();
  private drag: { id: string; instance: ResolvedInstance; object: THREE.Object3D; moved: boolean; off: THREE.Vector3; pid: number } | null = null;
  private keys = new Set<string>();
  private joystick = { x: 0, y: 0 };
  private walker = { x: 0, z: 0, y: 0, level: 1, yaw: Math.PI, pitch: 0 };
  private blockers: Blocker[][] = [];
  private walkSpace = "";
  private resize: ResizeObserver;
  private cleanups: Array<() => void> = [];
  private size = { w: 360, h: 420 };
  /** Pixels the view is shifted so open panels do not cover what the camera is looking at. */
  private shift = { x: 0, y: 0, toX: 0, toY: 0 };
  private covered = { panel: false, card: false };
  readonly reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  constructor(private host: HTMLElement, private cfg: HouseConfig, private cb: SceneCallbacks) {
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = this.renderer.domElement;
    canvas.className = "h3d-canvas";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Interactive 3D model of the house");
    host.replaceChildren(canvas, this.labels.el);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.12;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(440, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } },
      vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 horizon; varying vec3 p; void main(){ gl_FragColor = vec4(mix(horizon, top, smoothstep(0.0, 0.5, p.y - 0.03)), 1.0); \n#include <colorspace_fragment>\n }",
    }));
    const starPos: number[] = [];
    for (let i = 0; i < 420; i++) { const a = i * 2.39996, y = 0.08 + 0.9 * ((i * 0.618) % 1), r = Math.sqrt(1 - y * y); starPos.push(Math.cos(a) * r * 420, y * 420, Math.sin(a) * r * 420); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: "#ffffff", size: 1.7, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
    this.sunBall = new THREE.Mesh(new THREE.SphereGeometry(13, 20, 14), new THREE.MeshBasicMaterial({ fog: false }));
    this.scene.fog = new THREE.Fog("#ffffff", 220, 420);
    this.scene.add(this.sky, this.stars, this.sunBall, this.hemi, this.sun, this.sun.target, this.fill, this.porch, this.inside, this.assetRoot, this.heat, this.beams);

    this.controls = new OrbitControls(this.persp, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 260;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener("start", () => { this.tween = null; });
    this.controls.addEventListener("change", () => { this.dirty = true; });

    this.rebuild();
    this.bindInput(canvas);
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(host);
    this.onResize();
    this.home(false);
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ------------------------------------------------------------ Building */

  setConfig(cfg: HouseConfig, placed: ResolvedAsset[], names: Map<string, string>): void {
    this.cfg = cfg;
    this.rebuild(placed, names);
  }

  private rebuild(placed: ResolvedAsset[] = [], names = new Map<string, string>()): void {
    if (this.built) { this.scene.remove(this.built); disposeTree(this.built); this.overlays.dispose(); }
    this.clearAssets();
    const yard = buildYard(this.cfg);
    this.house = buildHouse(this.cfg, placed.flatMap((p) => p.instances));
    this.overlays = new Overlays(this.cfg, this.house, yard);
    this.built = new THREE.Group();
    this.built.add(yard.root, this.house.root, this.overlays.root);
    this.scene.add(this.built);
    this.blockers = this.cfg.levels.map((_, i) => wallBlockers(this.house.walls, i + 1));

    const b = houseBounds(this.cfg), r = Math.max(b.x1 - b.x0, b.z1 - b.z0) * 0.5 + 34;
    this.sun.target.position.set(b.cx, 0, b.cz);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -r; s.right = s.top = r; s.near = 10; s.far = 340;
    s.updateProjectionMatrix();
    if (this.house.porchLightAt) this.porch.position.copy(this.house.porchLightAt).add(new THREE.Vector3(0, 0, 1.2));

    for (const p of placed) this.addAsset(p, names.get(p.assetId) ?? p.assetId);
    const wifi = placed.find((p) => p.objectName === "deco-mesh");
    this.overlays.setWifi(wifi?.instances ?? []);
    this.applyView();
    this.applyLooks();
    this.applyTime();
    this.setHeat(new Map(this.heatColors));
    this.applyBeams();
    this.updateSelection();
  }

  private addAsset(resolved: ResolvedAsset, name: string): void {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const parts: AssetNode["parts"] = [];
    const tag = (o: THREE.Object3D) => o.traverse((c) => { c.userData.assetId = resolved.assetId; });
    const halo = (at: THREE.Vector3, size: number) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.position.copy(at); s.scale.setScalar(size); s.userData.size = size;
      this.assetRoot.add(s);
      return s;
    };
    if (resolved.structure) {
      const h = this.house;
      const meshes: THREE.Mesh[] = resolved.structure === "roof" ? [h.roofMesh] : resolved.structure === "gutters" ? [h.gutterMesh]
        : resolved.structure === "garage-door" ? h.garageDoors.children as THREE.Mesh[] : h.blinds.flatMap((b) => b.pivot.children as THREE.Mesh[]);
      if (resolved.structure === "blinds") for (const b of h.blinds) this.assetRoot.add(b.pivot);
      if (resolved.structure === "roof") material.side = THREE.DoubleSide;
      for (const m of meshes) { (m.material as THREE.Material).dispose(); m.material = material; tag(m); parts.push({ object: m, instance: null, proxy: null, halo: null }); }
    } else {
      const shapes = new Map<string, THREE.BufferGeometry>();
      for (const i of resolved.instances) {
        let g = shapes.get(i.kind);
        if (!g) { const b = new Batch(); drawAsset(i.kind, b); g = b.geometry(); shapes.set(i.kind, g); }
        const m = new THREE.Mesh(g, material);
        m.castShadow = m.receiveShadow = true;
        const object = new THREE.Group();
        object.position.set(i.x, i.y, i.z);
        object.rotation.y = i.rotY;
        const s = specFor(i.kind), pad = (v: number) => Math.max(v + 0.2, 1.3);
        const proxy = new THREE.Mesh(new THREE.BoxGeometry(pad(s.w), pad(s.h), pad(s.d)), new THREE.MeshBasicMaterial());
        proxy.position.y = s.h / 2; proxy.visible = false;
        object.add(m, proxy);
        tag(object);
        this.assetRoot.add(object);
        const size = Math.max(3.2, Math.hypot(s.w, s.h, s.d) * 1.5);
        parts.push({ object, instance: i, proxy, halo: halo(new THREE.Vector3(i.x, i.y + s.h / 2, i.z), size) });
      }
    }
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.pinTex, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }));
    const top = resolved.instances[0] ? specFor(resolved.instances[0].kind).h / 2 + 1.1 : 1.6;
    pin.position.set(resolved.anchor.x, resolved.anchor.y + top, resolved.anchor.z);
    pin.scale.setScalar(0.03); pin.renderOrder = 20; pin.visible = false; pin.userData.assetId = resolved.assetId;
    this.assetRoot.add(pin);
    this.nodes.set(resolved.assetId, { resolved, name, material, parts, pin, look: DEFAULT_LOOK, flashUntil: 0 });
  }
  private clearAssets(): void {
    disposeTree(this.assetRoot);
    this.assetRoot.clear();
    this.nodes.clear();
    this.hovered = null;
  }

  /* ------------------------------------------------------------ State in */

  setView(view: ViewMode): void {
    if (view === this.view) return;
    const was = this.view;
    this.view = view;
    const plan = view.startsWith("plan-");
    if (view === "walk") this.startWalk();
    else if (was === "walk") { this.controls.enabled = true; this.persp.fov = 42; this.persp.updateProjectionMatrix(); this.home(false); this.cb.onWalkSpace(""); }
    if (plan !== was.startsWith("plan-")) this.swapCamera(plan);
    const cut = (v: ViewMode) => v === "roofless" || v.startsWith("floor-");
    // Tilt down into the rooms when the roof comes off.
    if (cut(view) && !cut(was)) { const b = houseBounds(this.cfg); this.flyTo(new THREE.Vector3(b.cx, 4, b.cz), 20, 54, 88); }
    this.applyView();
    this.applyTime();
    this.aimShift();
    this.updateSelection();
  }
  private swapCamera(plan: boolean): void {
    this.tween = null;
    this.camera = plan ? this.ortho : this.persp;
    this.controls.object = this.camera;
    this.controls.enableRotate = !plan;
    this.controls.touches.ONE = plan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    this.controls.mouseButtons.LEFT = plan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    if (plan) {
      const b = houseBounds(this.cfg);
      this.controls.target.set(b.cx, 0, b.cz);
      this.ortho.position.set(b.cx, 150, b.cz + 0.01);
      this.ortho.zoom = 1;
      this.fitOrtho();
    } else this.home(false);
    this.controls.update();
  }
  private fitOrtho(): void {
    const b = houseBounds(this.cfg), aspect = this.size.w / this.size.h;
    const half = Math.max((b.z1 - b.z0) / 2 + 9, ((b.x1 - b.x0) / 2 + 5) / aspect);
    this.ortho.left = -half * aspect; this.ortho.right = half * aspect; this.ortho.top = half; this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }

  private floorOnly(): number | null {
    const m = /^(?:floor|plan)-(\d+)$/.exec(this.view);
    return m ? Number(m[1]) : null;
  }
  private levelVisible = (level: number, outdoor = false): boolean => {
    const only = this.floorOnly();
    if (only === null) return true;
    return outdoor ? only === 1 && level === 1 : level === only;
  };
  private applyView(): void {
    const v = this.view, h = this.house, only = this.floorOnly();
    const closed = v === "exterior" || v === "walk", xray = v === "xray";
    h.levels.forEach((l, i) => {
      l.group.visible = this.levelVisible(i + 1);
      l.ceiling.visible = closed;
    });
    const ghost = (mat: THREE.Material, on: boolean, opacity: number) => { mat.transparent = on; mat.opacity = on ? opacity : 1; mat.depthWrite = !on; mat.needsUpdate = true; };
    h.roof.visible = closed || xray;
    for (const m of [h.roofMesh, h.gutterMesh, h.roofExtras]) { ghost(m.material as THREE.Material, xray, 0.16); m.castShadow = !xray; }
    for (const s of h.shells) { s.group.visible = this.levelVisible(s.level); ghost(s.material, xray, 0.2); }
    h.doorLeaves.visible = v !== "walk" && only !== 2;
    h.garageDoors.visible = only === null || only === 1;
    h.blinds.forEach((b) => { b.pivot.visible = this.levelVisible(b.level); });
    if (h.porchBulb) h.porchBulb.visible = only === null || only === 1;
    for (const n of this.nodes.values()) for (const p of n.parts) if (p.instance) {
      const vis = this.levelVisible(p.instance.level, p.instance.outdoor);
      p.object.visible = vis;
      if (p.halo) p.halo.visible = vis;
    }
    this.heat.children.forEach((m) => { m.visible = this.levelVisible(m.userData.level as number); });
    this.overlays.setVisibleLevels((l) => this.levelVisible(l), closed);
    this.updateNearWalls(true);
    this.applyLooks();
    this.refreshLabels();
    this.shadows();
  }
  /** In cutaway views, outside walls facing the camera fade so you can see in. */
  private updateNearWalls(force = false): void {
    const cut = this.view === "roofless" || this.view.startsWith("floor-");
    for (const s of this.house.shells) {
      const near = cut && s.normal.dot(new THREE.Vector3().subVectors(this.camera.position, s.center)) > 0;
      if (!force && s.group.userData.near === near) continue;
      s.group.userData.near = near;
      if (this.view === "xray") continue;
      s.material.transparent = near; s.material.opacity = near ? 0.1 : 1; s.material.depthWrite = !near; s.material.needsUpdate = true;
      s.group.children.forEach((c, i) => { if (i > 0) c.visible = !near; (c as THREE.Mesh).castShadow = !near && i === 0; });
      this.shadows();
    }
  }

  setLooks(looks: Map<string, AssetLook>): void { this.looks = looks; this.applyLooks(); }
  private applyLooks(): void {
    for (const [id, n] of this.nodes) {
      const look = this.looks.get(id) ?? DEFAULT_LOOK, tint = look.color ? new THREE.Color(look.color) : WHITE;
      n.look = look;
      const roofGhost = n.resolved.structure === "roof" || n.resolved.structure === "gutters";
      n.material.color.copy(WHITE).lerp(tint, look.strength * 0.8);
      const xrayRoof = roofGhost && this.view === "xray";
      const see = look.dim || xrayRoof;
      n.material.transparent = see; n.material.opacity = see ? (roofGhost && look.dim && !xrayRoof ? 0.45 : 0.16) : 1; n.material.depthWrite = !see;
      n.material.needsUpdate = true;
      const urgent = look.pin;
      const anchorPart = n.parts[0];
      n.pin.visible = urgent && !look.dim && (anchorPart?.instance ? anchorPart.object.visible : this.structureVisible(n));
      n.pin.material.color.copy(tint);
      for (const p of n.parts) if (p.halo) {
        p.halo.material.color.copy(tint);
        p.halo.material.depthTest = !urgent;
        p.halo.material.opacity = look.dim || !look.color ? 0 : 0.2 + look.strength * 0.6;
        p.halo.material.needsUpdate = true;
      }
    }
    this.pulse();
    this.dirty = true;
  }
  private structureVisible(n: AssetNode): boolean {
    const s = n.resolved.structure;
    if (s === "roof" || s === "gutters") return this.house.roof.visible;
    return this.levelVisible(n.resolved.anchor.level);
  }
  private pulse(): void {
    const beat = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(this.time * 4.2);
    for (const [id, n] of this.nodes) {
      const { look, material } = n, flash = Math.max(0, n.flashUntil - this.time);
      const tint = look.color ? new THREE.Color(look.color) : COPPER;
      let glow = look.color ? look.strength * (look.pulse ? 0.25 + beat * 0.75 : 0.45) : 0;
      if (id === this.selected || id === this.hovered) { glow = Math.max(glow, 0.3); if (!look.color) tint.copy(COPPER); }
      if (flash > 0) { tint.copy(COPPER); glow = 0.6 + 0.6 * Math.sin(flash * 9); }
      material.emissive.copy(tint);
      material.emissiveIntensity = glow;
      const k = look.pulse ? 1 + beat * 0.45 : 1;
      for (const p of n.parts) if (p.halo) {
        p.halo.scale.setScalar((p.halo.userData.size as number) * k);
        if (flash > 0) { p.halo.material.color.copy(COPPER); p.halo.material.opacity = Math.min(0.9, flash); p.halo.material.depthTest = false; }
      }
      n.pin.scale.setScalar(look.pulse ? 0.028 + beat * 0.012 : 0.028);
    }
  }

  private heatColors = new Map<string, string | null>();
  /** Room id -> color. null draws the "no data" gray; rooms left out stay plain. */
  setHeat(colors: Map<string, string | null>): void {
    this.heatColors = colors;
    disposeTree(this.heat);
    this.heat.clear();
    for (const [id, color] of colors) {
      const s = getSpace(this.cfg, id);
      if (!s) continue;
      const inset = s.outdoor ? 1 : 0.25;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w - inset * 2, s.d - inset * 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: color ?? "#64748b", transparent: true, opacity: color ? 0.62 : 0.28, depthWrite: false }));
      m.position.set(s.x + s.w / 2, s.y + 0.14, s.z + s.d / 2);
      m.userData.level = s.level;
      m.visible = this.levelVisible(s.level);
      this.heat.add(m);
    }
    this.dirty = true;
  }

  setLabels(labels: SceneLabel[]): void { this.baseLabels = labels; this.refreshLabels(); }
  private refreshLabels(): void {
    const out = this.baseLabels.slice();
    const at = (id: string, lift = 1) => { const a = this.nodes.get(id)?.resolved.anchor; return a ? new THREE.Vector3(a.x, a.y + lift, a.z) : null; };
    for (const [id, f] of this.flashes) { const p = at(id, 2); if (p) out.push({ id: `flash-${id}`, kind: "flash", text: f.text, sub: f.sub, at: p, priority: 90 }); }
    const focus = this.hovered ?? this.selected;
    if (focus && !this.flashes.has(focus) && !this.emergency.includes(focus)) { const p = at(focus, 1.8), n = this.nodes.get(focus); if (p && n) out.push({ id: "hover", kind: "hover", text: n.name, at: p, priority: 95 }); }
    const active = this.overlays.toggles.sprinklers ? this.cfg.yard.sprinklerZones[this.overlays.activeZone] : undefined;
    if (active) out.push({ id: "zone", kind: "overlay", text: active.name, sub: "simulated", at: new THREE.Vector3(active.x + active.w / 2, 6, active.z + active.d / 2), priority: 60 });
    this.labels.set(out);
    this.dirty = true;
  }
  /** Marks assets serviced on the timeline's current date. */
  flash(items: Array<{ assetId: string; text: string; sub: string }>): void {
    this.flashes.clear();
    for (const i of items) {
      const n = this.nodes.get(i.assetId);
      if (!n) continue;
      n.flashUntil = this.time + 1.6;
      this.flashes.set(i.assetId, { text: i.text, sub: i.sub, until: 0 });
    }
    if (items.length === 0) this.applyLooks();
    this.refreshLabels();
  }

  select(id: string | null): void { this.selected = id; this.updateSelection(); this.refreshLabels(); }
  private updateSelection(): void {
    if (this.selectBox) { this.scene.remove(this.selectBox); this.selectBox.dispose(); this.selectBox = null; }
    const n = this.selected ? this.nodes.get(this.selected) : undefined;
    const part = n?.parts[0];
    if (n && part?.instance && part.object.visible) {
      part.object.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(part.object.children[0]).expandByScalar(0.18);
      this.selectBox = new THREE.Box3Helper(box, COPPER);
      (this.selectBox.material as THREE.LineBasicMaterial).depthTest = false;
      this.selectBox.renderOrder = 15;
      this.scene.add(this.selectBox);
    }
    this.pulse();
    this.dirty = true;
  }
  highlightRoom(id: string | null): void {
    if (this.roomBox) { this.scene.remove(this.roomBox); this.roomBox.dispose(); this.roomBox = null; }
    const s = id ? getSpace(this.cfg, id) : null;
    if (s) {
      this.roomBox = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(s.x, s.y, s.z), new THREE.Vector3(s.x + s.w, s.y + s.height, s.z + s.d)), COPPER);
      this.scene.add(this.roomBox);
    }
    this.dirty = true;
  }
  setOverlays(t: OverlayToggles): void { this.overlays.set(t); this.refreshLabels(); }
  setEmergency(ids: string[]): void { this.emergency = ids; this.applyBeams(); this.refreshLabels(); }
  private applyBeams(): void {
    disposeTree(this.beams);
    this.beams.clear();
    this.emergency.forEach((id, i) => {
      const a = this.nodes.get(id)?.resolved.anchor;
      if (!a) return;
      const color = ["#1d8cff", "#ffc21a"][i % 2];
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
      beam.position.set(a.x, a.y + 29, a.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.3, 30), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
      ring.position.set(a.x, a.y, a.z); ring.name = "ring";
      this.beams.add(beam, ring);
    });
    this.dirty = true;
  }
  setBlinds(mode: BlindsMode): void { this.blindsMode = mode; this.applyTime(); }
  setTime(hour: number, dayOfYear: number): void { this.hour = hour; this.day = dayOfYear; this.applyTime(); }

  private applyTime(): void {
    const { latitude, frontFaces } = this.cfg.site, d = sunDirection(this.hour, this.day, latitude, frontFaces);
    const plan = this.view.startsWith("plan-");
    const light = plan ? 1 : Math.min(1, Math.max(0, (d.y + 0.06) / 0.3)), night = 1 - light;
    const gold = plan ? 0 : Math.max(0, 1 - Math.abs(d.y - 0.05) / 0.24);
    const dir = new THREE.Vector3(d.x, d.y, d.z), moon = d.y < -0.05;
    const source = moon ? new THREE.Vector3(-d.x, Math.max(0.45, -d.y), -d.z) : dir.clone().setY(Math.max(0.06, d.y));
    if (plan) source.set(0.35, 1, 0.3);
    const b = houseBounds(this.cfg), c = new THREE.Vector3(b.cx, 0, b.cz);
    this.sun.position.copy(source.normalize()).multiplyScalar(160).add(c);
    this.sun.color.set("#fff4e0").lerp(new THREE.Color("#ff9d52"), gold * 0.8).lerp(new THREE.Color("#8fa9e6"), moon && !plan ? 1 : 0);
    this.sun.intensity = plan ? 1.7 : moon ? 0.5 : 0.35 + 2.5 * light;
    this.fill.position.copy(source).multiplyScalar(-90).setY(60).add(c);
    this.fill.intensity = 0.15 + 0.55 * light;
    this.hemi.intensity = plan ? 2.3 : 0.55 + 1.35 * light;
    this.hemi.color.set("#eef4ff").lerp(new THREE.Color("#5f78b8"), night);
    this.hemi.groundColor.set("#a59c84").lerp(new THREE.Color("#2b3350"), night);
    // Indoors, ceilings are lit only from below, so walking needs more bounce light.
    if (this.view === "walk") { this.hemi.groundColor.lerp(new THREE.Color("#fff3e0"), 0.75 - night * 0.45); this.hemi.intensity *= 1.2; }
    const top = new THREE.Color("#4f9fdd").lerp(new THREE.Color("#0c1533"), night), hor = new THREE.Color("#d9ecf5").lerp(new THREE.Color("#26345f"), night).lerp(new THREE.Color("#ffb27a"), gold * 0.75);
    if (plan) { top.set("#e9e4d8"); hor.set("#e9e4d8"); }
    (this.sky.material.uniforms.top.value as THREE.Color).copy(top);
    (this.sky.material.uniforms.horizon.value as THREE.Color).copy(hor);
    (this.scene.fog as THREE.Fog).color.copy(hor);
    (this.stars.material as THREE.PointsMaterial).opacity = night;
    this.stars.visible = night > 0.05;
    this.sunBall.visible = !plan;
    this.sunBall.position.copy(moon ? source.clone().multiplyScalar(395) : dir.clone().multiplyScalar(395)).add(c);
    this.sunBall.scale.setScalar(moon ? 0.65 : 1);
    this.sunBall.material.color.set(moon ? "#eef1ff" : "#fff2c4").lerp(new THREE.Color("#ffab5e"), moon ? 0 : gold);

    const lamp = plan ? 0 : Math.min(1, night * 1.5), { glass, porchBulb } = this.house;
    glass.emissive.set("#ffc266"); glass.emissiveIntensity = lamp * 1.1; glass.opacity = 0.42 + lamp * 0.5;
    this.porch.intensity = lamp * 130;
    if (porchBulb) (porchBulb.material as THREE.MeshBasicMaterial).color.set("#efe6cf").lerp(new THREE.Color("#ffd98a"), lamp);
    const cut = this.view !== "exterior", only = this.floorOnly();
    const main = this.cfg.masses[0];
    this.inside.position.set(main.x + main.w / 2, cut && only ? levelY(this.cfg, only) + 15 : massTopY(this.cfg, main) + 5, main.z + main.d / 2);
    this.inside.intensity = cut && this.view !== "walk" ? lamp * 420 : 0;
    if (this.view === "walk") this.hemi.intensity += lamp * 1.1;

    const open = this.blindsMode === "open" ? 1 : this.blindsMode === "closed" ? 0 : blindsOpenness(this.hour, this.cfg.blindsSchedule);
    for (const bl of this.house.blinds) { const cloth = bl.pivot.getObjectByName("cloth"); if (cloth) cloth.scale.y = Math.max(0.06, 1 - open * 0.92); }
    this.shadows();
  }
  private shadows(): void { this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }

  setEditing(on: boolean): void { this.editing = on; this.renderer.domElement.classList.toggle("is-editing", on); }
  setJoystick(x: number, y: number): void { this.joystick = { x, y }; }

  /* -------------------------------------------------------------- Camera */

  home(animate = true): void {
    const b = houseBounds(this.cfg);
    this.flyTo(new THREE.Vector3(b.cx, 7, b.cz - 2), 26, 21, 104, animate);
  }
  /** Azimuth 0 looks from the street; positive swings toward the right side of the house. */
  flyTo(target: THREE.Vector3, azimuth: number, elevation: number, distance: number, animate = true): void {
    if (this.view === "walk") return;
    if (this.camera === this.ortho) {
      this.tweenTo(new THREE.Vector3(target.x, 150, target.z + 0.01), new THREE.Vector3(target.x, 0, target.z), animate);
      return;
    }
    const a = (azimuth * Math.PI) / 180, e = (elevation * Math.PI) / 180;
    // Narrow (phone) viewports need more distance to fit the same width.
    const dist = distance * Math.max(1, 1.18 / Math.max(0.35, this.size.w / this.size.h));
    const p = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(dist).add(target);
    this.tweenTo(p, target, animate);
  }
  private tweenTo(pos: THREE.Vector3, target: THREE.Vector3, animate: boolean): void {
    if (!animate || this.reducedMotion) {
      this.tween = null; this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); this.dirty = true;
      return;
    }
    this.tween = { t: 0, dur: 1.1, p0: this.camera.position.clone(), p1: pos, q0: this.controls.target.clone(), q1: target.clone() };
    this.dirty = true;
  }
  flyBookmark(target: string, azimuth: number, elevation: number, distance: number): void {
    const s = getSpace(this.cfg, target), b = houseBounds(this.cfg);
    this.flyTo(s ? new THREE.Vector3(s.x + s.w / 2, s.y + 2, s.z + s.d / 2) : new THREE.Vector3(b.cx, 8, b.cz - 2), azimuth, elevation, distance);
  }
  /** Frames several assets at once, such as both emergency shutoffs. */
  flyToAssets(ids: string[]): void {
    const at = ids.flatMap((id) => { const a = this.nodes.get(id)?.resolved.anchor; return a ? [new THREE.Vector3(a.x, a.y, a.z)] : []; });
    if (!at.length) return;
    const box = new THREE.Box3().setFromPoints(at);
    this.flyTo(box.getCenter(new THREE.Vector3()), 12, 50, Math.max(26, box.getSize(new THREE.Vector3()).length() * 1.9));
  }
  flyToAsset(id: string): void {
    const a = this.nodes.get(id)?.resolved, i = a?.instances[0];
    if (!a) return;
    const at = new THREE.Vector3(a.anchor.x, a.anchor.y, a.anchor.z);
    if (a.structure === "roof") return this.flyTo(at, 22, 38, 78);
    if (a.structure === "gutters") return this.flyTo(at, -20, 20, 44);
    if (a.structure === "garage-door") return this.flyTo(at, 18, 14, 40);
    // Face the front of the object, looking over the walls when it is indoors.
    const facing = i ? (i.rotY * 180) / Math.PI : 20;
    this.flyTo(at, facing + 18, a.anchor.outdoor ? 20 : 48, a.anchor.outdoor ? 22 : 23);
  }

  /* ------------------------------------------------------------- Walking */

  private startWalk(): void {
    this.tween = null;
    this.controls.enabled = false;
    if (this.camera !== this.persp) this.swapCamera(false);
    this.persp.fov = 68;
    this.persp.updateProjectionMatrix();
    const door = this.cfg.exteriorDoors.find((d) => d.kind === "front"), r = door && getSpace(this.cfg, door.room);
    const b = houseBounds(this.cfg);
    this.walker = { x: r && door ? r.x + r.w * door.at : b.cx, z: r ? r.z + r.d + 15 : b.z1 + 15, y: 0, level: 1, yaw: 0, pitch: 0 };
    this.walkSpace = "";
    this.renderer.domElement.focus({ preventScroll: true });
    this.dirty = true;
  }
  private walk(dt: number): void {
    const w = this.walker, k = this.keys;
    const held = (...codes: string[]) => (codes.some((c) => k.has(c)) ? 1 : 0);
    const turn = held("ArrowRight", "KeyE") - held("ArrowLeft", "KeyQ");
    let fwd = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown") - this.joystick.y, side = held("KeyD") - held("KeyA") + this.joystick.x;
    w.yaw -= turn * dt * 1.9;
    const len = Math.hypot(fwd, side);
    if (len > 0.05) {
      if (len > 1) { fwd /= len; side /= len; }
      const speed = (held("ShiftLeft", "ShiftRight") ? 17 : 9) * dt, steps = Math.ceil(speed / 0.4);
      for (let i = 0; i < steps; i++) {
        const d = speed / steps, s = Math.sin(w.yaw), c = Math.cos(w.yaw);
        const nx = w.x + (-s * fwd + c * side) * d, nz = w.z + (-c * fwd - s * side) * d;
        const p = resolveCollision(nx, nz, WALK_RADIUS, this.blockers[w.level - 1] ?? []);
        const { lot } = this.cfg;
        w.x = Math.min(lot.x + lot.w - 1, Math.max(lot.x + 1, p.x));
        w.z = Math.min(lot.z + lot.d + 20, Math.max(lot.z + 1, p.z));
        this.climb();
      }
      this.dirty = true;
    }
    if (turn) this.dirty = true;
    const space = spaceAt(this.cfg, w.x, w.z, w.level), ground = this.groundY();
    w.y += (ground - w.y) * Math.min(1, dt * 12);
    if (Math.abs(ground - w.y) > 0.01) this.dirty = true;
    this.persp.position.set(w.x, w.y + EYE, w.z);
    this.persp.rotation.set(w.pitch, w.yaw, 0, "YXZ");
    const name = space?.name ?? "Street";
    if (name !== this.walkSpace) { this.walkSpace = name; this.cb.onWalkSpace(name); }
  }
  /** Changes floor at the middle of a flight of stairs, in either direction. */
  private climb(): void {
    const w = this.walker;
    const st = this.cfg.rooms.find((r) => r.kind === "stairs" && r.level === w.level && w.x > r.x && w.x < r.x + r.w && w.z > r.z && w.z < r.z + r.d);
    if (!st) return;
    const up = this.cfg.rooms.find((r) => r.kind === "stairs" && r.level === w.level + 1 && Math.abs(r.x - st.x) < 1), down = this.cfg.rooms.find((r) => r.kind === "stairs" && r.level === w.level - 1 && Math.abs(r.x - st.x) < 1);
    const t = stairProgress(st, w.z);
    if (up && t > 0.52) w.level += 1;
    else if (down && t < 0.48) w.level -= 1;
  }
  private groundY(): number {
    const w = this.walker;
    const st = this.cfg.rooms.find((r) => r.kind === "stairs" && r.level === w.level && w.x > r.x && w.x < r.x + r.w && w.z > r.z && w.z < r.z + r.d);
    if (st) {
      const lower = this.cfg.rooms.some((r) => r.kind === "stairs" && r.level === w.level + 1) ? w.level : w.level - 1;
      if (lower >= 1) return levelY(this.cfg, lower) + stairProgress(st, w.z) * (levelHeight(this.cfg, lower) + this.cfg.slab);
    }
    const inside = this.cfg.rooms.some((r) => r.level === w.level && w.x >= r.x - 0.4 && w.x <= r.x + r.w + 0.4 && w.z >= r.z - 0.4 && w.z <= r.z + r.d + 0.4);
    return inside ? levelY(this.cfg, w.level) : 0.1;
  }

  /* --------------------------------------------------------------- Input */

  private bindInput(canvas: HTMLCanvasElement): void {
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    // Capture phase, so a drag can claim the pointer before OrbitControls sees it.
    on(canvas, "pointerdown", (e: PointerEvent) => {
      this.touches.add(e.pointerId);
      this.down = this.touches.size === 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
      if (this.view === "walk") { canvas.setPointerCapture(e.pointerId); return; }
      if (!this.editing || this.touches.size > 1 || e.button !== 0) return;
      const id = this.pick(e.clientX, e.clientY), n = id ? this.nodes.get(id) : undefined, part = n?.parts[0];
      if (!id || !part?.instance) return;
      const hit = this.onPlane(e.clientX, e.clientY, part.instance.y);
      this.drag = { id, instance: part.instance, object: part.object, moved: false, pid: e.pointerId, off: hit ? new THREE.Vector3(part.instance.x, 0, part.instance.z).sub(hit.setY(0)) : new THREE.Vector3() };
      this.controls.enabled = false;
    }, { capture: true });
    on(window, "pointermove", (e: PointerEvent) => {
      if (this.drag?.pid === e.pointerId) {
        if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5) return;
        const p = this.onPlane(e.clientX, e.clientY, this.drag.instance.y);
        if (!p) return;
        this.drag.moved = true;
        const { lot } = this.cfg;
        this.drag.object.position.x = Math.min(lot.x + lot.w, Math.max(lot.x, p.x + this.drag.off.x));
        this.drag.object.position.z = Math.min(lot.z + lot.d, Math.max(lot.z, p.z + this.drag.off.z));
        this.highlightRoom(spaceAt(this.cfg, this.drag.object.position.x, this.drag.object.position.z, this.dragLevel())?.id ?? null);
        this.shadows();
        return;
      }
      if (this.view === "walk" && this.down?.id === e.pointerId) {
        const w = this.walker, s = e.pointerType === "touch" ? 0.006 : 0.0042;
        w.yaw += (e.clientX - this.down.x) * s;
        w.pitch = Math.min(1.2, Math.max(-1.2, w.pitch + (e.clientY - this.down.y) * s));
        this.down.x = e.clientX; this.down.y = e.clientY;
        this.dirty = true;
        return;
      }
      this.pointer = e.pointerType === "mouse" && e.target === canvas && e.buttons === 0 ? { x: e.clientX, y: e.clientY } : null;
    });
    const up = (e: PointerEvent) => {
      this.touches.delete(e.pointerId);
      const d = this.drag;
      if (d?.pid === e.pointerId) {
        this.drag = null;
        this.controls.enabled = this.view !== "walk";
        this.highlightRoom(null);
        if (d.moved && e.type === "pointerup") this.cb.onDrop(d.id, d.object.position.x, d.object.position.z, this.dragLevel(d.instance.level));
        else { d.object.position.set(d.instance.x, d.instance.y, d.instance.z); this.cb.onSelect(d.id); }
        this.down = null;
        return;
      }
      const start = this.down;
      if (!start || start.id !== e.pointerId) return;
      this.down = null;
      if (e.type !== "pointerup" || e.target !== canvas || this.view === "walk") return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) this.cb.onSelect(this.pick(e.clientX, e.clientY));
    };
    on(window, "pointerup", up);
    on(window, "pointercancel", up);
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && !!e.target.closest("input, select, textarea, [contenteditable]");
    on(window, "keydown", (e: KeyboardEvent) => {
      if (this.view !== "walk" || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(Key[WASDQE]|Arrow\w+|Shift\w+)$/.test(e.code)) { this.keys.add(e.code); if (e.code.startsWith("Arrow")) e.preventDefault(); }
    });
    on(window, "keyup", (e: KeyboardEvent) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(canvas, "webglcontextlost", (e: Event) => e.preventDefault());
    on(canvas, "webglcontextrestored", () => this.shadows());
  }
  private dragLevel(fallback?: number): number { return this.floorOnly() ?? fallback ?? this.drag?.instance.level ?? 1; }
  private aim(cx: number, cy: number): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2), this.camera);
  }
  private onPlane(cx: number, cy: number, y: number): THREE.Vector3 | null {
    this.aim(cx, cy);
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
  }
  private pick(cx: number, cy: number): string | null {
    this.aim(cx, cy);
    const pins = [...this.nodes.values()].filter((n) => n.pin.visible).map((n) => n.pin);
    const pin = this.ray.intersectObjects(pins, false)[0];
    if (pin) return pin.object.userData.assetId as string;
    const targets: THREE.Object3D[] = [], h = this.house;
    for (const n of this.nodes.values()) {
      if (n.look.dim) continue;
      for (const p of n.parts) {
        if (p.proxy) { if (p.object.visible) targets.push(p.proxy); continue; }
        const s = n.resolved.structure, shown = s === "blinds" ? p.object.parent?.visible : s === "garage-door" ? h.garageDoors.visible : h.roof.visible && this.view !== "xray";
        if (shown) targets.push(p.object);
      }
    }
    // Solid walls and roofs block clicks on what is behind them; faded ones do not.
    if (this.view !== "xray") {
      if (h.roof.visible) targets.push(h.roofExtras, h.roofMesh);
      for (const s of h.shells) if (s.group.visible && !s.group.userData.near) targets.push(s.group.children[0]);
      h.levels.forEach((l) => { if (l.group.visible) targets.push(l.interior, l.floors); });
    }
    const hit = this.ray.intersectObjects([...new Set(targets)], false)[0];
    return (hit?.object.userData.assetId as string | undefined) ?? null;
  }

  /* ---------------------------------------------------------------- Loop */

  private onResize(): void {
    const w = this.host.clientWidth || 360, h = this.host.clientHeight || 420;
    this.size = { w, h };
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this.fitOrtho();
    this.renderer.setSize(w, h);
    this.aimShift();
    this.shift.x = this.shift.toX; this.shift.y = this.shift.toY;
    this.applyShift();
  }
  /** Tell the camera which overlays are open; sizes match the .h3d-panel and .h3d-card rules. */
  setCovered(panel: boolean, card: boolean): void { this.covered = { panel, card }; this.aimShift(); }
  private aimShift(): void {
    const { panel, card } = this.covered, { h } = this.size, walk = this.view === "walk";
    const wide = window.innerWidth >= 960;
    this.shift.toX = !walk && wide ? ((card ? 362 : 0) - (panel ? 342 : 0)) / 2 : 0;
    // On a phone the sheet covers the bottom 46% and the buttons cover the top.
    this.shift.toY = !walk && !wide && (panel || card) ? h * 0.46 / 2 - 10 : 0;
    this.dirty = true;
  }
  private applyShift(): void {
    const { w, h } = this.size, { x, y } = this.shift;
    for (const c of [this.persp, this.ortho]) { if (x || y) c.setViewOffset(w, h, x, y, w, h); else c.clearViewOffset(); }
    this.dirty = true;
  }
  private frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0);
    this.last = now;
    this.time += dt;
    const sh = this.shift;
    if (sh.x !== sh.toX || sh.y !== sh.toY) {
      const k = this.reducedMotion ? 1 : Math.min(1, dt * 9);
      sh.x += (sh.toX - sh.x) * k; sh.y += (sh.toY - sh.y) * k;
      if (Math.abs(sh.toX - sh.x) + Math.abs(sh.toY - sh.y) < 0.5) { sh.x = sh.toX; sh.y = sh.toY; }
      this.applyShift();
    }

    if (this.pointer && !this.drag && this.view !== "walk") {
      const id = this.pick(this.pointer.x, this.pointer.y);
      this.pointer = null;
      if (id !== this.hovered) { this.hovered = id; this.renderer.domElement.classList.toggle("is-hovering", id !== null); this.pulse(); this.refreshLabels(); }
    }
    if (this.view === "walk") this.walk(dt);
    else if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e);
      // A slight rise mid-flight keeps the camera out of walls.
      if (this.camera === this.persp) this.camera.position.y += Math.sin(e * Math.PI) * Math.min(9, tw.p0.distanceTo(tw.p1) * 0.1);
      this.controls.target.lerpVectors(tw.q0, tw.q1, e);
      if (tw.t >= 1) this.tween = null;
      this.controls.update();
      this.dirty = true;
    } else this.controls.update();

    let live = false;
    for (const n of this.nodes.values()) {
      if (n.flashUntil > this.time || (n.look.pulse && !n.look.dim && !this.reducedMotion)) live = true;
      else if (n.flashUntil > 0) { n.flashUntil = 0; this.applyLooks(); }
    }
    if (this.overlays.animating) {
      const was = this.overlays.activeZone;
      this.overlays.update(this.time);
      if (this.overlays.activeZone !== was) this.refreshLabels();
      live = true;
    }
    if (this.emergency.length) {
      const s = this.reducedMotion ? 1 : 1 + 0.25 * Math.sin(this.time * 4);
      for (const o of this.beams.children) if (o.name === "ring") { o.quaternion.copy(this.camera.quaternion); o.scale.setScalar(s); }
      live = true;
    }
    if (!live && !this.dirty) return;
    if (live) this.pulse();
    this.dirty = false;
    this.updateNearWalls();
    this.sky.position.copy(this.camera.position).setY(0);
    this.renderer.render(this.scene, this.camera);
    const focus = this.view === "walk" ? 24 : this.camera === this.ortho ? 1e4 : this.camera.position.distanceTo(this.controls.target);
    this.labels.update(this.camera, this.size.w, this.size.h, focus);
  };
  /** Draw counts for performance checks. */
  stats() { const i = this.renderer.info.render; return { calls: i.calls, triangles: i.triangles }; }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.cleanups.forEach((f) => f());
    this.controls.dispose();
    this.overlays.dispose();
    this.labels.dispose();
    disposeTree(this.scene);
    this.haloTex.dispose(); this.pinTex.dispose();
    this.selectBox?.dispose(); this.roomBox?.dispose();
    this.sun.shadow.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
