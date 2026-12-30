import type {
  AssetCategory,
  ComputedAge,
  ComputedRule,
  ComputedWarranty,
  MaintenanceRuleRow,
  MaintenanceStatus,
} from "./types";

export const DUE_SOON_DAYS = 30;

export const STATUS_PRECEDENCE: Record<MaintenanceStatus, number> = {
  overdue: 0,
  due_soon: 1,
  unknown: 2,
  ok: 3,
};

export function todayChicago(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addMonthsClamped(isoDate: string, months: number): string {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const zeroBasedMonth = parsed.month - 1 + months;
  const targetYear = parsed.year + Math.floor(zeroBasedMonth / 12);
  const targetMonth = (((zeroBasedMonth % 12) + 12) % 12) + 1;
  const clampedDay = Math.min(parsed.day, daysInMonth(targetYear, targetMonth));
  return formatIsoDate(targetYear, targetMonth, clampedDay);
}

export function diffDays(targetIso: string, baseIso: string): number {
  const t = parseIsoDate(targetIso);
  const b = parseIsoDate(baseIso);
  if (!t || !b) {
    throw new Error(`Invalid ISO date in diffDays: ${targetIso}, ${baseIso}`);
  }
  const tUtc = Date.UTC(t.year, t.month - 1, t.day);
  const bUtc = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((tUtc - bUtc) / 86_400_000);
}

export function maxIsoDate(a: string | null | undefined, b: string | null | undefined): string | null {
  if (a && b) return a >= b ? a : b;
  return a ?? b ?? null;
}

export function computeRuleStatus(
  rule: Pick<MaintenanceRuleRow, "interval_months" | "baseline_date">,
  latestHistoryDate: string | null,
  today: string
): {
  status: MaintenanceStatus;
  last_done: string | null;
  next_due: string | null;
  days_remaining: number | null;
} {
  const lastDone = maxIsoDate(latestHistoryDate, rule.baseline_date);
  if (!lastDone) {
    return {
      status: "unknown",
      last_done: null,
      next_due: null,
      days_remaining: null,
    };
  }
  const nextDue = addMonthsClamped(lastDone, rule.interval_months);
  const daysRemaining = diffDays(nextDue, today);
  let status: MaintenanceStatus;
  if (daysRemaining < 0) {
    status = "overdue";
  } else if (daysRemaining <= DUE_SOON_DAYS) {
    status = "due_soon";
  } else {
    status = "ok";
  }
  return {
    status,
    last_done: lastDone,
    next_due: nextDue,
    days_remaining: daysRemaining,
  };
}

export function attachComputedRule(
  rule: MaintenanceRuleRow,
  latestHistoryDate: string | null,
  today: string
): ComputedRule {
  return {
    ...rule,
    ...computeRuleStatus(rule, latestHistoryDate, today),
  };
}

export function computeAssetStatus(
  category: AssetCategory,
  archived: boolean,
  ruleStatuses: MaintenanceStatus[]
): { status: MaintenanceStatus | null; show_status_badge: boolean } {
  if (archived) {
    return { status: null, show_status_badge: false };
  }
  if (ruleStatuses.length === 0) {
    if (category === "location") {
      return { status: "ok", show_status_badge: false };
    }
    return { status: "unknown", show_status_badge: true };
  }
  let worst: MaintenanceStatus = "ok";
  for (const s of ruleStatuses) {
    if (STATUS_PRECEDENCE[s] < STATUS_PRECEDENCE[worst]) {
      worst = s;
    }
  }
  return { status: worst, show_status_badge: true };
}

export function earliestNextDue(rules: Array<{ next_due: string | null }>): string | null {
  let earliest: string | null = null;
  for (const r of rules) {
    if (r.next_due && (!earliest || r.next_due < earliest)) {
      earliest = r.next_due;
    }
  }
  return earliest;
}

export function compareAssetsForList(
  a: { status: MaintenanceStatus | null; name: string },
  b: { status: MaintenanceStatus | null; name: string }
): number {
  const rankA = a.status ? STATUS_PRECEDENCE[a.status] : 99;
  const rankB = b.status ? STATUS_PRECEDENCE[b.status] : 99;
  if (rankA !== rankB) return rankA - rankB;
  return a.name.localeCompare(b.name, "en-US", { sensitivity: "base" });
}

export function computeAge(
  installDate: string | null,
  manufactureDate: string | null,
  expectedLifeYears: number | null,
  today: string
): ComputedAge | null {
  const sourceDate = installDate ?? manufactureDate;
  if (!sourceDate) return null;
  const source: "installed" | "manufactured" = installDate ? "installed" : "manufactured";
  const start = parseIsoDate(sourceDate);
  const now = parseIsoDate(today);
  if (!start || !now) return null;

  let totalMonths = (now.year - start.year) * 12 + (now.month - start.month);
  if (now.day < start.day) {
    totalMonths -= 1;
  }
  if (totalMonths < 0) totalMonths = 0;

  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const ageParts: string[] = [];
  if (years > 0 || months === 0) ageParts.push(`${years} yr${years === 1 ? "" : "s"}`);
  if (months > 0) ageParts.push(`${months} mo`);
  const label = `${ageParts.join(" ")} (${source} ${sourceDate})`;

  let estimated_remaining_years: number | null = null;
  let estimated_remaining_months: number | null = null;
  let estimated_remaining_label: string | null = null;

  if (expectedLifeYears !== null && expectedLifeYears > 0) {
    const remainingMonths = expectedLifeYears * 12 - totalMonths;
    if (remainingMonths <= 0) {
      estimated_remaining_years = 0;
      estimated_remaining_months = 0;
      estimated_remaining_label = "0 yrs remaining (past expected life — estimate)";
    } else {
      estimated_remaining_years = Math.floor(remainingMonths / 12);
      estimated_remaining_months = remainingMonths % 12;
      const remParts: string[] = [];
      if (estimated_remaining_years > 0 || estimated_remaining_months === 0) {
        remParts.push(`${estimated_remaining_years} yr${estimated_remaining_years === 1 ? "" : "s"}`);
      }
      if (estimated_remaining_months > 0) {
        remParts.push(`${estimated_remaining_months} mo`);
      }
      estimated_remaining_label = `~${remParts.join(" ")} remaining (estimate)`;
    }
  }

  return {
    source,
    source_date: sourceDate,
    years,
    months,
    label,
    estimated_remaining_years,
    estimated_remaining_months,
    estimated_remaining_label,
  };
}

export function computeWarranty(warrantyUntil: string | null, today: string): ComputedWarranty | null {
  if (!warrantyUntil) return null;
  if (warrantyUntil >= today) {
    return {
      state: "active",
      until: warrantyUntil,
      label: `under warranty until ${warrantyUntil}`,
    };
  }
  return {
    state: "expired",
    until: warrantyUntil,
    label: `warranty expired ${warrantyUntil}`,
  };
}

export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars.toLocaleString("en-US")}.${rem}`;
}

export function parseDollarsToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  if (trimmed === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error("Amount must be a non-negative USD amount with at most 2 decimal places");
  }
  const [whole, frac = ""] = trimmed.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
