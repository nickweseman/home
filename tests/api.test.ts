import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createAsset,
  createRule,
  createServiceEntry,
  createWatchItem,
  deleteAsset,
  exportAllJson,
  exportHistoryCsv,
  getAssetDetail,
  getSummary,
  listAssets,
  listHistory,
  updateAsset,
  updateRule,
  updateWatchItem,
} from "../functions/_lib/repo";
import { createTestDb, type TestDbHandle } from "./helpers/mockD1";
import { ConflictError, ValidationError } from "../shared/validation";

describe("Phase 1 data layer, seed, and API operations (A1.2–A1.5)", () => {
  let handle: TestDbHandle;

  beforeEach(() => {
    handle = createTestDb({ seed: true });
  });

  afterEach(() => {
    handle.close();
  });

  it("A1.2: seeds exact 22 assets and 13 rules idempotently and preserves edits on re-seed", async () => {
    const assetsBefore = await listAssets(handle.db, { include_archived: true });
    expect(assetsBefore).toHaveLength(22);

    const exportedBefore = await exportAllJson(handle.db);
    expect(exportedBefore.assets).toHaveLength(22);
    expect(exportedBefore.maintenance_rules).toHaveLength(13);

    // Edit a seeded asset
    await updateAsset(handle.db, "water-heater", { room: "garage", manufacturer: "Rheem" });

    // Re-run seed SQL
    const seedSql = readFileSync(resolve("migrations/0002_seed.sql"), "utf8");
    handle.runSql(seedSql);

    const exportedAfter = await exportAllJson(handle.db);
    expect(exportedAfter.assets).toHaveLength(22);
    expect(exportedAfter.maintenance_rules).toHaveLength(13);

    const wh = await getAssetDetail(handle.db, "water-heater");
    expect(wh.room).toBe("garage");
    expect(wh.manufacturer).toBe("Rheem");
  });

  it("A1.3: day-one summary has 0 overdue, 0 due_soon, and all seeded rules unknown", async () => {
    const summary = await getSummary(handle.db, "2026-12-30");
    expect(summary.counts.overdue).toBe(0);
    expect(summary.counts.due_soon).toBe(0);
    expect(summary.counts.unknown).toBe(20); // 22 seeded assets minus 2 location assets
    expect(summary.counts.ok).toBe(2); // breaker-panel + main-water-shutoff
    expect(summary.overdue_rules).toHaveLength(0);
    expect(summary.due_soon_rules).toHaveLength(0);
    expect(summary.open_watch_count).toBe(0);
  });

  it("A1.4: asset CRUD, slug generation, 409 duplicate, immutable id, archive-before-delete cascade", async () => {
    const created = await createAsset(
      handle.db,
      { name: "Sump Pump #1", category: "system", room: "basement" },
      "2026-12-30"
    );
    expect(created.id).toBe("sump-pump-1");
    expect(created.model_object_name).toBe("sump-pump-1");

    // Duplicate slug -> 409 ConflictError
    await expect(
      createAsset(handle.db, { name: "Sump Pump #1", category: "system" }, "2026-12-30")
    ).rejects.toThrow(ConflictError);

    // Patching id -> rejected 400
    await expect(updateAsset(handle.db, "sump-pump-1", { id: "other-id" }, "2026-12-30")).rejects.toThrow(
      ValidationError
    );

    // Add a rule, service entry, and watch item to verify cascade later
    await createRule(
      handle.db,
      "sump-pump-1",
      { category_key: "float_test", title: "Float switch test", interval_months: 6 },
      "2026-12-30"
    );
    await createServiceEntry(
      handle.db,
      "sump-pump-1",
      { task: "Tested float switch", service_date: "2026-12-20", category_key: "float_test", cost_cents: 0 },
      "2026-12-30"
    );
    await createWatchItem(handle.db, "sump-pump-1", { title: "Check backup battery", severity: "medium" }, "2026-12-30");

    // Delete unarchived -> 409
    await expect(deleteAsset(handle.db, "sump-pump-1")).rejects.toThrow(ConflictError);

    // Archive then delete -> succeeds and cascades
    const archived = await updateAsset(handle.db, "sump-pump-1", { archived: true }, "2026-12-30");
    expect(archived.archived).toBe(true);
    expect(archived.status).toBeNull();

    const del = await deleteAsset(handle.db, "sump-pump-1");
    expect(del).toEqual({ deleted: true, id: "sump-pump-1" });

    const hist = await listHistory(handle.db, { asset_id: "sump-pump-1" });
    expect(hist.entries).toHaveLength(0);
  });

  it("A1.4: service logging rejects future dates and float cost_cents, updates matched rules, warns on unmatched", async () => {
    // Future date rejected
    await expect(
      createServiceEntry(
        handle.db,
        "water-heater",
        { task: "Future flush", service_date: "2026-12-31" },
        "2026-12-30"
      )
    ).rejects.toThrow(/service_date/);

    // Float cost_cents rejected
    await expect(
      createServiceEntry(
        handle.db,
        "water-heater",
        { task: "Flush", service_date: "2026-12-30", cost_cents: 12.5 },
        "2026-12-30"
      )
    ).rejects.toThrow(/cost_cents/);

    // Matched category_key advances rule status to ok
    const matched = await createServiceEntry(
      handle.db,
      "water-heater",
      {
        task: "Annual tank flush",
        service_date: "2026-12-20",
        category_key: "flush",
        cost_cents: 15000,
        provider: "DIY",
      },
      "2026-12-30"
    );
    expect(matched.warning).toBeNull();
    expect(matched.matched_rule?.status).toBe("ok");
    expect(matched.matched_rule?.next_due).toBe("2027-12-20");

    // Unmatched category_key accepted with warning
    const unmatched = await createServiceEntry(
      handle.db,
      "water-heater",
      {
        task: "Replaced drain valve",
        service_date: "2025-11-10",
        category_key: "drain_valve_typo",
        cost_cents: 4550,
        provider: "Local Plumbing",
        comments: "Brass 3/4 inch valve",
      },
      "2026-12-30"
    );
    expect(unmatched.matched_rule).toBeNull();
    expect(unmatched.warning).toContain("drain_valve_typo");

    // History filters + totals + cost_by_year
    const allHist = await listHistory(handle.db, { asset_id: "water-heater" });
    expect(allHist.total_count).toBe(2);
    expect(allHist.total_cost_cents).toBe(19550);
    expect(allHist.cost_by_year).toEqual([
      { year: "2026", total_cost_cents: 15000, entry_count: 1 },
      { year: "2025", total_cost_cents: 4550, entry_count: 1 },
    ]);

    const filtered = await listHistory(handle.db, { q: "brass" });
    expect(filtered.entries).toHaveLength(1);
    expect(filtered.total_cost_cents).toBe(4550);

    // Watch item resolve sets resolved_date; reopen clears it
    const watch = await createWatchItem(handle.db, "water-heater", { title: "Slight drip at T&P valve" }, "2026-12-30");
    expect(watch.resolved_date).toBeNull();
    const resolved = await updateWatchItem(handle.db, watch.id, { status: "resolved" }, "2026-12-30");
    expect(resolved.resolved_date).toBe("2026-12-30");
    const reopened = await updateWatchItem(handle.db, watch.id, { status: "open" }, "2026-12-30");
    expect(reopened.resolved_date).toBeNull();

    // Export JSON & CSV
    const jsonExport = await exportAllJson(handle.db);
    expect(jsonExport.schema_version).toBe(1);
    expect(Object.keys(jsonExport)).not.toContain("oauth_clients");
    expect(Object.keys(jsonExport)).not.toContain("oauth_tokens");
    expect(Object.keys(jsonExport)).not.toContain("oauth_codes");
    expect(jsonExport.service_history).toHaveLength(2);

    const csv = await exportHistoryCsv(handle.db);
    expect(csv).toContain("asset_id,asset_name,service_date,task,category_key,cost_dollars,provider,comments");
    expect(csv).toContain("water-heater,Water heater,2026-12-20,Annual tank flush,flush,150.00,DIY,");
  });

  it("A1.5: unknown request fields are rejected with 400 naming the field", async () => {
    await expect(
      createAsset(handle.db, { name: "Test", category: "system", bogus_field: 123 }, "2026-12-30")
    ).rejects.toThrow(/bogus_field/);

    await expect(
      updateAsset(handle.db, "water-heater", { extra_typo: "abc" }, "2026-12-30")
    ).rejects.toThrow(/extra_typo/);

    await expect(
      createRule(
        handle.db,
        "water-heater",
        { category_key: "new_rule", title: "New", interval_months: 6, interval_days: 30 },
        "2026-12-30"
      )
    ).rejects.toThrow(/interval_days/);

    await expect(
      updateRule(handle.db, "water-heater--flush", { bad_key: true }, "2026-12-30")
    ).rejects.toThrow(/bad_key/);

    await expect(
      createServiceEntry(handle.db, "water-heater", { task: "Flush", cost_dollars: 50 }, "2026-12-30")
    ).rejects.toThrow(/cost_dollars/);

    await expect(
      createWatchItem(handle.db, "water-heater", { title: "Noise", priority: "high" }, "2026-12-30")
    ).rejects.toThrow(/priority/);
  });
});
