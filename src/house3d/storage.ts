/**
 * Reads a layout that the first 3D release saved in this browser only.
 * Layouts now live in the private database; this lets an old one be saved there.
 */
import { parseHouseConfig } from "./config";
import type { HouseConfig } from "./config";

const KEY = "home3d.layout.v1";

export function loadDeviceLayout(): HouseConfig | null {
  try {
    const parsed = parseHouseConfig((JSON.parse(localStorage.getItem(KEY) ?? "null") as { config?: unknown } | null)?.config);
    return parsed.ok ? parsed.config : null;
  } catch { return null; }
}
export function clearDeviceLayout(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable: nothing was saved */ }
}
