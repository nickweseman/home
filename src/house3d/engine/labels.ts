import * as THREE from "three";

export interface SceneLabel {
  id: string; text: string; sub?: string;
  kind: "room" | "asset" | "hover" | "emergency" | "flash" | "overlay";
  at: THREE.Vector3;
  /** Higher wins when two labels would overlap. */
  priority: number;
  /** Fade out beyond this many multiples of the camera's focus distance. 0 = never fade. */
  fade?: number;
}

/** DOM labels projected from 3D. Distant labels fade and overlapping ones give way, so the view stays readable. */
export class LabelLayer {
  readonly el = document.createElement("div");
  private items = new Map<string, { label: SceneLabel; node: HTMLDivElement; w: number; h: number }>();
  private v = new THREE.Vector3();

  constructor() {
    this.el.className = "h3d-labels";
    this.el.setAttribute("aria-hidden", "true");
  }
  set(labels: SceneLabel[]): void {
    const keep = new Set(labels.map((l) => l.id));
    for (const [id, item] of this.items) if (!keep.has(id)) { item.node.remove(); this.items.delete(id); }
    for (const label of labels) {
      let item = this.items.get(label.id);
      if (!item) {
        item = { label, node: document.createElement("div"), w: 0, h: 0 };
        this.el.appendChild(item.node);
        this.items.set(label.id, item);
      }
      item.label = label;
      item.node.className = `h3d-label h3d-label-${label.kind}`;
      item.node.textContent = label.text;
      if (label.sub) {
        const sub = document.createElement("span");
        sub.textContent = label.sub;
        item.node.appendChild(sub);
      }
      item.w = item.node.offsetWidth;
      item.h = item.node.offsetHeight;
    }
  }
  update(camera: THREE.Camera, width: number, height: number, focusDistance: number): void {
    const placed: Array<[number, number, number, number]> = [];
    for (const item of [...this.items.values()].sort((a, b) => b.label.priority - a.label.priority)) {
      const { label, node, w, h } = item;
      const dist = this.v.copy(label.at).distanceTo(camera.position);
      this.v.project(camera);
      let x = ((this.v.x + 1) / 2) * width, y = ((1 - this.v.y) / 2) * height;
      let opacity = this.v.z > 1 || x < -40 || x > width + 40 || y < -20 || y > height + 20 ? 0 : 1;
      if (opacity && label.fade) opacity = Math.min(1, Math.max(0, (label.fade * focusDistance - dist) / (0.4 * focusDistance)));
      if (opacity) { x = Math.min(width - w / 2 - 4, Math.max(w / 2 + 4, x)); y = Math.min(height - 4, Math.max(h + 4, y)); }
      const box: [number, number, number, number] = [x - w / 2 - 3, y - h - 3, x + w / 2 + 3, y + 3];
      if (opacity > 0.05 && placed.some((p) => p[0] < box[2] && p[2] > box[0] && p[1] < box[3] && p[3] > box[1])) opacity = 0;
      if (opacity > 0.05) placed.push(box);
      node.style.opacity = opacity.toFixed(2);
      node.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
    }
  }
  dispose(): void { this.el.remove(); this.items.clear(); }
}
