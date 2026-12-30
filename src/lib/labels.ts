export const CANONICAL_ORIGIN = "https://home.nickweseman.com";
export const CANONICAL_DISPLAY_HOST = "home.nickweseman.com";

export const SHEET_LETTER_WIDTH_IN = 8.5;
export const SHEET_LETTER_HEIGHT_IN = 11;

export const MIN_COPIES = 1;
export const MAX_COPIES = 10;

export type LabelPresetId = "avery-5160" | "avery-5163" | "plain-grid";

export interface LabelPreset {
  id: LabelPresetId;
  name: string;
  description: string;
  pageWidthIn: number;
  pageHeightIn: number;
  columns: number;
  rows: number;
  labelsPerSheet: number;
  labelWidthIn: number;
  labelHeightIn: number;
  marginTopIn: number;
  marginRightIn: number;
  marginBottomIn: number;
  marginLeftIn: number;
  gapXIn: number;
  gapYIn: number;
  /** Physical QR box size in inches (includes quiet zone inside the SVG). */
  qrSizeIn: number;
  layout: "horizontal" | "square";
  cutLines: boolean;
}

/**
 * Standard US Letter (8.5" x 11") label sheet specifications.
 *
 * - Avery 5160 (Address Labels, 30 per sheet):
 *   Spec: 1" H x 2-5/8" (2.625") W, 3 columns x 10 rows,
 *   top/bottom margin 0.5", left/right margin 3/16" (0.1875"),
 *   horizontal pitch 2.75" (gap 1/8" = 0.125"), vertical pitch 1.0" (gap 0").
 *   Check: 0.1875 + 3*2.625 + 2*0.125 + 0.1875 = 8.500"; 0.5 + 10*1.0 + 0.5 = 11.000".
 *
 * - Avery 5163 (Shipping Labels, 10 per sheet):
 *   Spec: 2" H x 4" W, 2 columns x 5 rows,
 *   top/bottom margin 0.5", left/right margin 5/32" (0.15625"),
 *   horizontal pitch 4-3/16" (gap 3/16" = 0.1875"), vertical pitch 2.0" (gap 0").
 *   Check: 0.15625 + 2*4.0 + 0.1875 + 0.15625 = 8.500"; 0.5 + 5*2.0 + 0.5 = 11.000".
 *
 * - Plain Grid (Cut-your-own on US Letter plain paper, 20 per sheet):
 *   2" H x 2" W square labels, 4 columns x 5 rows, dashed cut lines,
 *   top/bottom margin 0.5", left/right margin 0.25", gap 0".
 *   Check: 0.25 + 4*2.0 + 0.25 = 8.500"; 0.5 + 5*2.0 + 0.5 = 11.000".
 */
export const AVERY_5160: LabelPreset = {
  id: "avery-5160",
  name: "Avery 5160",
  description: '30 labels/sheet · 1" × 2.625" · 3×10',
  pageWidthIn: SHEET_LETTER_WIDTH_IN,
  pageHeightIn: SHEET_LETTER_HEIGHT_IN,
  columns: 3,
  rows: 10,
  labelsPerSheet: 30,
  labelWidthIn: 2.625,
  labelHeightIn: 1.0,
  marginTopIn: 0.5,
  marginRightIn: 0.1875,
  marginBottomIn: 0.5,
  marginLeftIn: 0.1875,
  gapXIn: 0.125,
  gapYIn: 0,
  qrSizeIn: 0.86,
  layout: "horizontal",
  cutLines: false,
};

export const AVERY_5163: LabelPreset = {
  id: "avery-5163",
  name: "Avery 5163",
  description: '10 labels/sheet · 2" × 4" · 2×5',
  pageWidthIn: SHEET_LETTER_WIDTH_IN,
  pageHeightIn: SHEET_LETTER_HEIGHT_IN,
  columns: 2,
  rows: 5,
  labelsPerSheet: 10,
  labelWidthIn: 4.0,
  labelHeightIn: 2.0,
  marginTopIn: 0.5,
  marginRightIn: 0.15625,
  marginBottomIn: 0.5,
  marginLeftIn: 0.15625,
  gapXIn: 0.1875,
  gapYIn: 0,
  qrSizeIn: 1.72,
  layout: "horizontal",
  cutLines: false,
};

export const PLAIN_GRID: LabelPreset = {
  id: "plain-grid",
  name: "Plain paper grid",
  description: '20 labels/sheet · 2" × 2" · 4×5 cut lines',
  pageWidthIn: SHEET_LETTER_WIDTH_IN,
  pageHeightIn: SHEET_LETTER_HEIGHT_IN,
  columns: 4,
  rows: 5,
  labelsPerSheet: 20,
  labelWidthIn: 2.0,
  labelHeightIn: 2.0,
  marginTopIn: 0.5,
  marginRightIn: 0.25,
  marginBottomIn: 0.5,
  marginLeftIn: 0.25,
  gapXIn: 0,
  gapYIn: 0,
  qrSizeIn: 1.24,
  layout: "square",
  cutLines: true,
};

export const LABEL_PRESETS: readonly LabelPreset[] = [AVERY_5160, AVERY_5163, PLAIN_GRID] as const;

export function getLabelPreset(id: LabelPresetId): LabelPreset {
  return LABEL_PRESETS.find((p) => p.id === id) ?? AVERY_5160;
}

/**
 * Builds the canonical production URL encoded in every QR sticker.
 * Intentionally hardcodes CANONICAL_ORIGIN and never reads window.location.origin
 * so labels printed from localhost or preview deployments still scan to production.
 */
export function buildAssetLabelUrl(assetId: string): string {
  const trimmed = assetId.trim();
  if (!trimmed) {
    throw new Error("assetId must be a non-empty string");
  }
  return `${CANONICAL_ORIGIN}/assets/${encodeURIComponent(trimmed)}`;
}

/** Human-readable short URL printed beneath the asset name as a manual fallback. */
export function buildAssetShortUrl(assetId: string): string {
  const trimmed = assetId.trim();
  if (!trimmed) {
    throw new Error("assetId must be a non-empty string");
  }
  return `${CANONICAL_DISPLAY_HOST}/assets/${encodeURIComponent(trimmed)}`;
}

export function clampCopies(value: number): number {
  if (!Number.isFinite(value)) return MIN_COPIES;
  const rounded = Math.trunc(value);
  return Math.max(MIN_COPIES, Math.min(MAX_COPIES, rounded));
}

export function expandLabels<T>(items: readonly T[], copiesPerItem: number): T[] {
  const copies = clampCopies(copiesPerItem);
  const result: T[] = [];
  for (const item of items) {
    for (let i = 0; i < copies; i++) {
      result.push(item);
    }
  }
  return result;
}

export function paginateLabels<T>(items: readonly T[], copiesPerItem: number, preset: LabelPreset): T[][] {
  const expanded = expandLabels(items, copiesPerItem);
  if (expanded.length === 0) return [];
  const perSheet = preset.labelsPerSheet;
  const pages: T[][] = [];
  for (let i = 0; i < expanded.length; i += perSheet) {
    pages.push(expanded.slice(i, i + perSheet));
  }
  return pages;
}

export function buildPageStyleCss(preset: LabelPreset): string {
  return `@page { size: ${preset.pageWidthIn}in ${preset.pageHeightIn}in; margin: ${preset.marginTopIn}in ${preset.marginRightIn}in ${preset.marginBottomIn}in ${preset.marginLeftIn}in; }`;
}
