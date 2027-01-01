/** Stylized low-poly models. Origin is the base centre and the front faces +z. Sizes match OBJECT_SPECS. */
import type { Batch } from "./batch";

const WHITE = "#f7f6f2", STEEL = "#c3c8cc", DARK = "#2f353b", MID = "#8a9299", BLACK = "#1e2226", COPPER = "#c8743a";
type Draw = (b: Batch) => void;

const laundry = (drum: string): Draw => (b) => {
  b.box(0, 0, 0, 2.3, 3.3, 2.4, WHITE);
  b.box(0, 2.75, 1.21, 2.2, 0.45, 0.06, "#dfe3e6");
  b.disc(0, 1.5, 1.24, 0.78, 0.1, STEEL, 20);
  b.disc(0, 1.5, 1.3, 0.58, 0.08, drum, 20);
  b.disc(0.75, 2.97, 1.27, 0.14, 0.1, DARK, 12);
  b.box(-0.55, 2.88, 1.25, 0.7, 0.18, 0.04, DARK);
};

const MODELS: Record<string, Draw> = {
  refrigerator: (b) => {
    b.box(0, 0.1, -0.1, 3, 5.8, 2.3, MID);
    b.box(-0.76, 2.2, 1.1, 1.46, 3.65, 0.2, STEEL);
    b.box(0.76, 2.2, 1.1, 1.46, 3.65, 0.2, STEEL);
    b.box(0, 0.2, 1.1, 2.98, 1.9, 0.2, STEEL);
    b.box(-0.14, 2.9, 1.28, 0.09, 2.2, 0.14, DARK);
    b.box(0.14, 2.9, 1.28, 0.09, 2.2, 0.14, DARK);
    b.box(0, 1.75, 1.28, 2, 0.09, 0.14, DARK);
    b.box(-0.85, 3.7, 1.22, 0.6, 0.9, 0.05, BLACK);
  },
  dishwasher: (b) => {
    b.box(0, 0, 0, 2, 3, 1.9, MID);
    b.box(0, 0.35, 0.99, 1.94, 2.6, 0.12, STEEL);
    b.box(0, 2.45, 1.1, 1.5, 0.09, 0.14, DARK);
    b.box(0, 2.72, 1.06, 1.9, 0.2, 0.03, BLACK);
  },
  "oven-range": (b) => {
    b.box(0, 0, 0, 2.5, 3, 2.1, STEEL);
    b.box(0, 3, 0, 2.5, 0.08, 2.1, BLACK);
    for (const [x, z] of [[-0.6, -0.45], [0.6, -0.45], [-0.6, 0.45], [0.6, 0.45]]) {
      b.cyl(x, 3.08, z, 0.38, 0.05, MID, 0.38, 14);
      b.cyl(x, 3.1, z, 0.24, 0.05, "#c65a35", 0.24, 12);
    }
    b.box(0, 0.75, 1.07, 2.2, 1.4, 0.06, BLACK);
    b.box(0, 2.25, 1.16, 2, 0.1, 0.14, DARK);
    for (let i = 0; i < 5; i++) b.disc(-0.9 + i * 0.45, 2.7, 1.1, 0.13, 0.14, DARK, 10);
    b.box(0, 3.05, -0.98, 2.5, 0.5, 0.12, STEEL);
  },
  microwave: (b) => {
    b.box(0, 0, 0, 2.5, 1.4, 1.2, STEEL);
    b.box(-0.35, 0.2, 0.62, 1.6, 1, 0.05, BLACK);
    b.box(0.85, 0.2, 0.62, 0.55, 1, 0.05, DARK);
    b.box(0.85, 0.95, 0.66, 0.4, 0.16, 0.03, "#6fe0b0");
  },
  "garbage-disposal": (b) => {
    b.cyl(0, 0, 0, 0.36, 0.75, DARK, 0.4);
    b.cyl(0, 0.75, 0, 0.3, 0.35, STEEL, 0.34);
    b.cyl(0, 1.1, 0, 0.2, 0.2, MID);
    b.box(0.5, 0.55, 0, 0.5, 0.16, 0.16, WHITE);
  },
  washer: laundry("#6fa8c7"),
  dryer: laundry("#4a4f55"),
  "water-heater": (b) => {
    b.cyl(0, 0, 0, 1, 0.3, MID, 1, 18);
    b.cyl(0, 0.3, 0, 0.95, 4.1, "#e6e3da", 0.95, 18);
    b.cyl(0, 4.4, 0, 0.95, 0.25, MID, 0.6, 18);
    b.cyl(-0.4, 4.5, 0, 0.08, 1.6, COPPER);
    b.cyl(0.4, 4.5, 0, 0.08, 1.6, "#4b7fb5");
    b.box(0, 1, 0.95, 0.6, 0.6, 0.2, DARK);
    b.box(0.3, 2.6, 0.92, 0.6, 0.9, 0.06, "#f0c04a");
  },
  "hvac-system": (b) => {
    b.box(0, 0, 0, 3.2, 0.25, 3.2, "#bdb8ae");
    b.box(0, 0.25, 0, 2.8, 2.5, 2.8, "#dcdad2");
    for (let i = 0; i < 8; i++) {
      b.box(0, 0.5 + i * 0.27, 0, 2.86, 0.07, 2.86, MID);
    }
    b.cyl(0, 2.75, 0, 1.2, 0.18, DARK, 1.2, 20);
    for (let i = 0; i < 3; i++) b.box(0, 2.94, 0, 2.1, 0.05, 0.25, STEEL, (i * Math.PI) / 3);
  },
  "air-handler": (b) => {
    b.box(0, 0, 0, 2.2, 4.2, 2.1, "#d4d2ca");
    b.box(0, 0.3, 1.08, 1.8, 1.3, 0.06, MID);
    b.box(0, 2, 1.08, 1.8, 1.7, 0.06, "#e9e7df");
    b.box(0, 4.2, 0, 1.5, 1.4, 1.5, STEEL);
    b.box(0.7, 2.5, 1.13, 0.3, 0.3, 0.05, COPPER);
  },
  "breaker-panel": (b) => {
    b.box(0, 0, 0, 1.3, 2.4, 0.3, "#9ca3a8");
    b.box(0, 0.12, 0.17, 1.1, 2.15, 0.06, "#b7bdc1");
    for (let i = 0; i < 7; i++) for (const x of [-0.22, 0.22]) b.box(x, 0.35 + i * 0.25, 0.22, 0.34, 0.15, 0.06, BLACK);
    b.cyl(0, 2.4, 0, 0.12, 3, MID);
  },
  "main-water-shutoff": (b) => {
    b.cyl(0, -1.2, 0, 0.14, 2.9, COPPER);
    b.box(0, 0.4, 0, 0.4, 0.4, 0.4, "#b08d3c");
    b.disc(0, 0.6, 0.35, 0.09, 0.5, "#b08d3c", 8);
    b.disc(0, 0.6, 0.58, 0.45, 0.1, "#d22f2f", 14);
    b.disc(0, 0.6, 0.62, 0.2, 0.12, "#f2d6d6", 8);
  },
  "eufy-lock": (b) => {
    b.box(0, 0, 0, 0.38, 0.8, 0.2, BLACK);
    b.box(0, 0.35, 0.12, 0.26, 0.34, 0.04, "#4f93c9");
    b.disc(0, 0.15, 0.14, 0.1, 0.1, STEEL, 10);
  },
  "eufy-doorbell": (b) => {
    b.box(0, 0, 0, 0.32, 0.85, 0.16, BLACK);
    b.disc(0, 0.66, 0.1, 0.1, 0.06, "#5b6a78", 12);
    b.disc(0, 0.25, 0.1, 0.11, 0.06, "#57c4f0", 12);
  },
  "rachio-sprinkler": (b) => {
    b.box(0, 0, 0, 0.95, 0.95, 0.28, WHITE);
    b.disc(0, 0.5, 0.16, 0.3, 0.06, "#35a9c9", 18);
    b.cyl(-0.25, -3.6, -0.02, 0.07, 3.6, MID);
    b.cyl(0.25, -3.6, -0.02, 0.07, 3.6, MID);
  },
  "nest-thermostat": (b) => {
    b.disc(0, 0.3, 0.02, 0.32, 0.16, STEEL, 22);
    b.disc(0, 0.3, 0.11, 0.26, 0.04, BLACK, 22);
    b.disc(0, 0.3, 0.14, 0.13, 0.02, "#f08a3c", 16);
  },
  "smoke-co-detectors": (b) => {
    b.cyl(0, 0.05, 0, 0.3, 0.2, WHITE, 0.38, 18);
    b.cyl(0, 0, 0, 0.08, 0.06, "#53d07a", 0.08, 8);
  },
  "deco-mesh": (b) => {
    b.box(0, -0.12, 0, 1, 0.12, 0.8, "#a27b52");
    b.cyl(0, 0, 0, 0.24, 0.78, WHITE, 0.24, 18);
    b.cyl(0, 0.78, 0, 0.24, 0.05, DARK, 0.2, 18);
    b.disc(0, 0.2, 0.22, 0.04, 0.06, "#53d07a", 8);
  },
  "yolink-water-sensor": (b) => {
    b.cyl(0, 0, 0, 0.28, 0.16, WHITE, 0.24, 16);
    b.cyl(0, 0.16, 0, 0.12, 0.05, "#3f8fe0", 0.12, 12);
  },
  generic: (b) => {
    b.box(0, 0, 0, 1.5, 1.4, 1.5, "#c99a61");
    b.box(0, 1.4, 0, 1.56, 0.12, 1.56, "#b28047");
    b.box(0, 0.02, 0, 0.35, 1.42, 1.54, "#e5cfa6");
    b.box(0, 0.5, 0.77, 0.7, 0.45, 0.03, WHITE);
  },
};

export function drawAsset(kind: string, b: Batch): void {
  (Object.hasOwn(MODELS, kind) ? MODELS[kind] : MODELS.generic)(b);
}
