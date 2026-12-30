import { describe, expect, it } from "vitest";
import {
  AVERY_5160,
  AVERY_5163,
  CANONICAL_ORIGIN,
  LABEL_PRESETS,
  PLAIN_GRID,
  SHEET_LETTER_HEIGHT_IN,
  SHEET_LETTER_WIDTH_IN,
  buildAssetLabelUrl,
  buildAssetShortUrl,
  buildPageStyleCss,
  clampCopies,
  expandLabels,
  getLabelPreset,
  paginateLabels,
} from "../src/lib/labels";

describe("Phase 7 — QR label URL builder", () => {
  it("builds canonical production URL regardless of runtime origin", () => {
    expect(CANONICAL_ORIGIN).toBe("https://home.nickweseman.com");
    expect(buildAssetLabelUrl("water-heater")).toBe("https://home.nickweseman.com/assets/water-heater");
    expect(buildAssetShortUrl("water-heater")).toBe("home.nickweseman.com/assets/water-heater");
  });

  it("encodes slugs safely and trims whitespace", () => {
    expect(buildAssetLabelUrl("  hvac-system  ")).toBe("https://home.nickweseman.com/assets/hvac-system");
    expect(buildAssetLabelUrl("unit/1?x=2")).toBe("https://home.nickweseman.com/assets/unit%2F1%3Fx%3D2");
    expect(buildAssetShortUrl("unit/1?x=2")).toBe("home.nickweseman.com/assets/unit%2F1%3Fx%3D2");
  });

  it("rejects empty asset ids", () => {
    expect(() => buildAssetLabelUrl("")).toThrow();
    expect(() => buildAssetLabelUrl("   ")).toThrow();
    expect(() => buildAssetShortUrl("")).toThrow();
  });
});

describe("Phase 7 — Sheet presets and physical Letter geometry", () => {
  it("defines expected label counts per sheet (30 / 10 / 20)", () => {
    expect(AVERY_5160.labelsPerSheet).toBe(30);
    expect(AVERY_5160.columns * AVERY_5160.rows).toBe(30);
    expect(AVERY_5160.labelHeightIn).toBe(1.0);
    expect(AVERY_5160.labelWidthIn).toBe(2.625);

    expect(AVERY_5163.labelsPerSheet).toBe(10);
    expect(AVERY_5163.columns * AVERY_5163.rows).toBe(10);
    expect(AVERY_5163.labelHeightIn).toBe(2.0);
    expect(AVERY_5163.labelWidthIn).toBe(4.0);

    expect(PLAIN_GRID.labelsPerSheet).toBe(20);
    expect(PLAIN_GRID.columns * PLAIN_GRID.rows).toBe(20);
    expect(PLAIN_GRID.labelHeightIn).toBe(2.0);
    expect(PLAIN_GRID.labelWidthIn).toBe(2.0);
    expect(PLAIN_GRID.cutLines).toBe(true);
  });

  it("sums margins, labels, and gaps to exact US Letter 8.5\" x 11\" for every preset", () => {
    for (const preset of LABEL_PRESETS) {
      expect(preset.pageWidthIn).toBe(SHEET_LETTER_WIDTH_IN);
      expect(preset.pageHeightIn).toBe(SHEET_LETTER_HEIGHT_IN);

      const totalWidth =
        preset.marginLeftIn +
        preset.columns * preset.labelWidthIn +
        (preset.columns - 1) * preset.gapXIn +
        preset.marginRightIn;
      const totalHeight =
        preset.marginTopIn +
        preset.rows * preset.labelHeightIn +
        (preset.rows - 1) * preset.gapYIn +
        preset.marginBottomIn;

      expect(totalWidth).toBeCloseTo(8.5, 6);
      expect(totalHeight).toBeCloseTo(11.0, 6);
      expect(preset.qrSizeIn).toBeLessThan(Math.min(preset.labelWidthIn, preset.labelHeightIn));
    }
  });

  it("emits @page CSS with Letter dimensions and preset margins", () => {
    expect(buildPageStyleCss(AVERY_5160)).toBe(
      "@page { size: 8.5in 11in; margin: 0.5in 0.1875in 0.5in 0.1875in; }"
    );
    expect(buildPageStyleCss(AVERY_5163)).toBe(
      "@page { size: 8.5in 11in; margin: 0.5in 0.15625in 0.5in 0.15625in; }"
    );
    expect(buildPageStyleCss(PLAIN_GRID)).toBe(
      "@page { size: 8.5in 11in; margin: 0.5in 0.25in 0.5in 0.25in; }"
    );
  });

  it("resolves presets by id", () => {
    expect(getLabelPreset("avery-5160")).toBe(AVERY_5160);
    expect(getLabelPreset("avery-5163")).toBe(AVERY_5163);
    expect(getLabelPreset("plain-grid")).toBe(PLAIN_GRID);
  });
});

describe("Phase 7 — Copies clamping and pagination", () => {
  const twentyTwoAssets = Array.from({ length: 22 }, (_, i) => `asset-${i + 1}`);

  it("clamps copies to 1..10", () => {
    expect(clampCopies(0)).toBe(1);
    expect(clampCopies(-5)).toBe(1);
    expect(clampCopies(1)).toBe(1);
    expect(clampCopies(4.9)).toBe(4);
    expect(clampCopies(10)).toBe(10);
    expect(clampCopies(99)).toBe(10);
    expect(clampCopies(Number.NaN)).toBe(1);
  });

  it("paginates 22 assets x 2 copies on Avery 5160 into 2 sheets (30 + 14 = 44)", () => {
    const expanded = expandLabels(twentyTwoAssets, 2);
    expect(expanded).toHaveLength(44);
    expect(expanded[0]).toBe("asset-1");
    expect(expanded[1]).toBe("asset-1");
    expect(expanded[2]).toBe("asset-2");

    const sheets = paginateLabels(twentyTwoAssets, 2, AVERY_5160);
    expect(sheets).toHaveLength(2);
    expect(sheets[0]).toHaveLength(30);
    expect(sheets[1]).toHaveLength(14);
  });

  it("paginates 22 assets x 1 copy across Avery 5163 (3 sheets) and Plain Grid (2 sheets)", () => {
    const sheets5163 = paginateLabels(twentyTwoAssets, 1, AVERY_5163);
    expect(sheets5163.map((s) => s.length)).toEqual([10, 10, 2]);

    const sheetsPlain = paginateLabels(twentyTwoAssets, 1, PLAIN_GRID);
    expect(sheetsPlain.map((s) => s.length)).toEqual([20, 2]);
  });

  it("returns 0 sheets when no assets are selected", () => {
    expect(paginateLabels([], 3, AVERY_5160)).toEqual([]);
  });
});
