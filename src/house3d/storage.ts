/** Keeps an edited layout on this device. It holds house geometry only, never tracker data. */
import { defaultHouseConfig, parseHouseConfig } from "./config";
import type { HouseConfig } from "./config";

const KEY = "home3d.layout.v1";

export function configHash(cfg: HouseConfig): string {
  const text = JSON.stringify(cfg);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
export interface LoadedLayout {
  config: HouseConfig;
  source: "built-in" | "device";
  notice: string | null;
}
export function loadLayout(): LoadedLayout {
  const base = defaultHouseConfig();
  const builtIn = (notice: string | null): LoadedLayout => ({ config: structuredClone(base), source: "built-in", notice });
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return builtIn(null); }
  if (!raw) return builtIn(null);
  try {
    const saved = JSON.parse(raw) as { base?: string; config?: unknown };
    const parsed = parseHouseConfig(saved.config);
    if (!parsed.ok) return builtIn("The layout saved on this device no longer fits this version, so the built-in one is showing.");
    return {
      config: parsed.config, source: "device",
      notice: saved.base === configHash(base) ? null : "The built-in house config has changed since this layout was saved on this device. Reset in Edit to use the new one.",
    };
  } catch {
    return builtIn("The layout saved on this device could not be read, so the built-in one is showing.");
  }
}
export function saveLayout(cfg: HouseConfig): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ base: configHash(defaultHouseConfig()), config: cfg }));
    return true;
  } catch { return false; }
}
export function clearLayout(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable: nothing was saved */ }
}
