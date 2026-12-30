import { describe, expect, it } from "vitest";
import {
  addMonthsClamped,
  computeAge,
  computeAssetStatus,
  computeRuleStatus,
  computeWarranty,
  parseDollarsToCents,
} from "../shared/status";

describe("status logic (A1.1)", () => {
  const today = "2026-06-15";

  it("returns unknown when no history and no baseline exist", () => {
    const res = computeRuleStatus({ interval_months: 12, baseline_date: null }, null, today);
    expect(res).toEqual({
      status: "unknown",
      last_done: null,
      next_due: null,
      days_remaining: null,
    });
  });

  it("computes overdue, due_soon boundary (30d = due_soon, 31d = ok), and ok", () => {
    // 2025-06-14 + 12m = 2026-06-14 -> -1 day -> overdue
    const overdue = computeRuleStatus({ interval_months: 12, baseline_date: "2025-06-14" }, null, today);
    expect(overdue.status).toBe("overdue");
    expect(overdue.days_remaining).toBe(-1);

    // 2025-06-15 + 12m = 2026-06-15 -> 0 days -> due_soon
    const dueToday = computeRuleStatus({ interval_months: 12, baseline_date: "2025-06-15" }, null, today);
    expect(dueToday.status).toBe("due_soon");
    expect(dueToday.days_remaining).toBe(0);

    // 2025-07-15 + 12m = 2026-07-15 -> exactly 30 days after 2026-06-15 -> due_soon
    const at30 = computeRuleStatus({ interval_months: 12, baseline_date: "2025-07-15" }, null, today);
    expect(at30.status).toBe("due_soon");
    expect(at30.days_remaining).toBe(30);

    // 2025-07-16 + 12m = 2026-07-16 -> 31 days after 2026-06-15 -> ok
    const at31 = computeRuleStatus({ interval_months: 12, baseline_date: "2025-07-16" }, null, today);
    expect(at31.status).toBe("ok");
    expect(at31.days_remaining).toBe(31);
  });

  it("clamps month-end dates accurately including leap years", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClamped("2026-01-31", 3)).toBe("2026-04-30");
    expect(addMonthsClamped("2024-02-29", 12)).toBe("2025-02-28");
    expect(addMonthsClamped("2024-02-29", 48)).toBe("2028-02-29");
  });

  it("handles baseline-only, history-only, and MAX(history, baseline)", () => {
    const baselineOnly = computeRuleStatus({ interval_months: 6, baseline_date: "2026-03-01" }, null, today);
    expect(baselineOnly.last_done).toBe("2026-03-01");
    expect(baselineOnly.next_due).toBe("2026-09-01");
    expect(baselineOnly.status).toBe("ok");

    const historyOnly = computeRuleStatus({ interval_months: 6, baseline_date: null }, "2026-02-01", today);
    expect(historyOnly.last_done).toBe("2026-02-01");
    expect(historyOnly.next_due).toBe("2026-08-01");

    // History newer than baseline -> history wins
    const histNewer = computeRuleStatus({ interval_months: 6, baseline_date: "2025-01-01" }, "2026-04-01", today);
    expect(histNewer.last_done).toBe("2026-04-01");
    expect(histNewer.next_due).toBe("2026-10-01");

    // Baseline newer than history -> baseline wins (MAX rule)
    const baseNewer = computeRuleStatus({ interval_months: 6, baseline_date: "2026-05-01" }, "2025-10-01", today);
    expect(baseNewer.last_done).toBe("2026-05-01");
    expect(baseNewer.next_due).toBe("2026-11-01");
  });

  it("rolls up asset status with precedence overdue > due_soon > unknown > ok and handles location/archived", () => {
    expect(computeAssetStatus("system", false, ["ok", "unknown", "due_soon", "overdue"])).toEqual({
      status: "overdue",
      show_status_badge: true,
    });
    expect(computeAssetStatus("system", false, ["ok", "unknown", "due_soon"])).toEqual({
      status: "due_soon",
      show_status_badge: true,
    });
    expect(computeAssetStatus("system", false, ["ok", "unknown"])).toEqual({
      status: "unknown",
      show_status_badge: true,
    });
    expect(computeAssetStatus("system", false, ["ok", "ok"])).toEqual({
      status: "ok",
      show_status_badge: true,
    });

    // No rules: system/appliance/smart -> unknown; location -> ok-neutral (no badge)
    expect(computeAssetStatus("appliance", false, [])).toEqual({
      status: "unknown",
      show_status_badge: true,
    });
    expect(computeAssetStatus("location", false, [])).toEqual({
      status: "ok",
      show_status_badge: false,
    });
    // Archived -> null status, no badge
    expect(computeAssetStatus("system", true, ["overdue"])).toEqual({
      status: null,
      show_status_badge: false,
    });
  });

  it("computes age and warranty display without affecting status", () => {
    const age = computeAge("2021-03-15", "2020-11-01", 10, today);
    expect(age?.source).toBe("installed");
    expect(age?.years).toBe(5);
    expect(age?.months).toBe(3);
    expect(age?.estimated_remaining_label).toContain("estimate");

    const mfgAge = computeAge(null, "2024-06-15", null, today);
    expect(mfgAge?.source).toBe("manufactured");
    expect(mfgAge?.years).toBe(2);
    expect(mfgAge?.estimated_remaining_label).toBeNull();

    expect(computeWarranty("2027-01-01", today)?.label).toBe("under warranty until 2027-01-01");
    expect(computeWarranty("2025-12-31", today)?.label).toBe("warranty expired 2025-12-31");
    expect(computeWarranty(null, today)).toBeNull();
  });

  it("parses dollar strings to integer cents and rejects >2 decimal places", () => {
    expect(parseDollarsToCents("1234.56")).toBe(123456);
    expect(parseDollarsToCents("$45")).toBe(4500);
    expect(parseDollarsToCents("")).toBeNull();
    expect(() => parseDollarsToCents("12.345")).toThrow();
    expect(() => parseDollarsToCents("-5.00")).toThrow();
  });
});
