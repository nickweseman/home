/** Pure mappings from live tracker data to colors and scores. Unknown data always maps to gray, never to a guess. */
import { computeAge, diffDays } from "../../shared/status";
import type { AssetListItem, HistoryListItem, MaintenanceStatus } from "../../shared/types";

export const STATUS_COLORS: Record<MaintenanceStatus, string> = {
  overdue: "#dc2626", due_soon: "#d97706", ok: "#16a34a", unknown: "#64748b",
};
export const UNKNOWN_COLOR = STATUS_COLORS.unknown;
export interface StatusVisual { key: MaintenanceStatus | "none"; color: string | null; glow: number; pulse: boolean }

type StatusInput = Pick<AssetListItem, "status" | "show_status_badge">;
/** Location records such as the breaker panel have no maintenance status, so they get no color at all. */
export function statusVisual(asset: StatusInput): StatusVisual {
  if (!asset.show_status_badge) return { key: "none", color: null, glow: 0, pulse: false };
  const key = asset.status ?? "unknown";
  const glow = { overdue: 1, due_soon: 0.75, unknown: 0.3, ok: 0.3 }[key];
  return { key, color: STATUS_COLORS[key], glow, pulse: key === "overdue" };
}

/** 0 = nothing to do, 1 = badly overdue, null = not enough data. */
export function heatScore(asset: StatusInput & Pick<AssetListItem, "next_due" | "open_watch_count">, today: string): number | null {
  const v = statusVisual(asset);
  const days = asset.next_due ? diffDays(asset.next_due, today) : null;
  let score: number | null = null;
  if (v.key === "overdue") score = Math.min(1, 0.8 + (Math.max(0, -(days ?? 0)) / 180) * 0.2);
  else if (v.key === "due_soon") score = 0.5 + ((30 - Math.min(30, Math.max(0, days ?? 30))) / 30) * 0.25;
  else if (v.key === "ok") score = Math.max(0.05, 0.4 - (Math.max(0, days ?? 365) / 365) * 0.35);
  if (asset.open_watch_count > 0) score = Math.max(score ?? 0, Math.min(0.75, 0.45 + 0.08 * asset.open_watch_count));
  return score;
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (c: number[]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const GREEN = [34, 160, 84], AMBER = [226, 148, 20], RED = [214, 40, 40], PLUM = [112, 26, 117];
export function rampColor(t: number | null): string {
  if (t === null) return UNKNOWN_COLOR;
  const c = Math.min(1.5, Math.max(0, t));
  if (c <= 0.5) return hex(mix(GREEN, AMBER, c / 0.5));
  if (c <= 1) return hex(mix(AMBER, RED, (c - 0.5) / 0.5));
  return hex(mix(RED, PLUM, (c - 1) / 0.5));
}

export type AgeVisual =
  | { state: "unknown"; color: string }
  | { state: "no-life"; color: string; years: number }
  | { state: "known"; color: string; years: number; fraction: number }
  | { state: "not-yet"; color: string };
export const AGE_NO_LIFE_COLOR = "#3b82c4";
/** Age against expected life as of a date, so the timeline can show the house aging. */
export function ageVisual(
  asset: Pick<AssetListItem, "install_date" | "manufacture_date" | "expected_life_years">, asOf: string,
): AgeVisual {
  const since = asset.install_date ?? asset.manufacture_date;
  if (!since) return { state: "unknown", color: UNKNOWN_COLOR };
  if (since > asOf) return { state: "not-yet", color: UNKNOWN_COLOR };
  const age = computeAge(asset.install_date, asset.manufacture_date, asset.expected_life_years, asOf);
  if (!age) return { state: "unknown", color: UNKNOWN_COLOR };
  const years = age.years + age.months / 12;
  if (!asset.expected_life_years) return { state: "no-life", color: AGE_NO_LIFE_COLOR, years };
  const fraction = years / asset.expected_life_years;
  return { state: "known", color: rampColor(fraction), years, fraction };
}

/** Assets that need action, most urgent first. "Unknown" is listed separately because it needs data, not work. */
export function attentionItems(assets: readonly AssetListItem[], today: string) {
  const act = assets.filter((a) => a.status === "overdue" || a.status === "due_soon" || a.open_watch_count > 0);
  act.sort((a, b) => (heatScore(b, today) ?? 0) - (heatScore(a, today) ?? 0) || a.name.localeCompare(b.name));
  const needBaseline = assets.filter((a) => a.show_status_badge && (a.status ?? "unknown") === "unknown" && a.open_watch_count === 0);
  return { act, needBaseline };
}

export function timelineDates(entries: readonly Pick<HistoryListItem, "service_date">[]): string[] {
  return [...new Set(entries.map((e) => e.service_date))].sort();
}

/* ------------------------------------------------------------ Sun & blinds */

/** Sun direction in house axes (x right, y up, z toward the street) from local solar time. */
export function sunDirection(hour: number, dayOfYear: number, latitude: number, frontFaces: number) {
  const rad = Math.PI / 180;
  const decl = -23.44 * rad * Math.cos((2 * Math.PI * (dayOfYear + 10)) / 365);
  const lat = latitude * rad, ha = (hour - 12) * 15 * rad;
  const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const east = -Math.cos(decl) * Math.sin(ha);
  const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(ha);
  const f = frontFaces * rad;
  return { x: -(east * Math.cos(f) - north * Math.sin(f)), y: up, z: east * Math.sin(f) + north * Math.cos(f) };
}
export function dayOfYear(iso: string): number {
  return diffDays(iso, `${iso.slice(0, 4)}-01-01`) + 1;
}
/** 1 = fully open, 0 = closed, easing over 45 minutes either side of the schedule. */
export function blindsOpenness(hour: number, s: { open: number; close: number }): number {
  const ramp = (from: number) => Math.min(1, Math.max(0, (hour - from + 0.375) / 0.75));
  return Math.min(ramp(s.open), 1 - ramp(s.close));
}
export function formatHour(hour: number): string {
  const total = Math.round(hour * 60) % 1440;
  const h = Math.floor(total / 60), m = total % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Everyday words for things whose tracker name may say something else. */
const ALSO_CALLED: Record<string, string> = {
  refrigerator: "fridge freezer", "oven-range": "stove cooktop", "garbage-disposal": "disposer", "hvac-system": "ac a/c air conditioner heater furnace",
  "breaker-panel": "electrical fuse box", "main-water-shutoff": "valve", "deco-mesh": "wifi wi-fi router", "rachio-sprinkler": "irrigation", "smoke-co-detectors": "alarm",
};
export function matchesQuery(a: Pick<AssetListItem, "id" | "name" | "manufacturer" | "model" | "model_object_name">, place: string | undefined, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || [a.name, a.id, a.manufacturer, a.model, place, ALSO_CALLED[a.model_object_name]].some((s) => s?.toLowerCase().includes(q));
}

/** Hour when the sun sits just above the horizon, morning or evening, on a given day. */
export function lowSunHour(day: number, latitude: number, evening: boolean): number {
  for (let h = 12; h > 0; h -= 0.1) {
    const hour = evening ? 24 - h : h;
    if (sunDirection(hour, day, latitude, 180).y < 0.12) return Math.round(hour * 4) / 4;
  }
  return evening ? 18 : 6;
}
