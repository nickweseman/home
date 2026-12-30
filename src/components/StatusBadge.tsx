import { diffDays, todayChicago } from "../../shared/status";
import type { MaintenanceStatus } from "../../shared/types";

const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  ok: "OK",
  unknown: "Unknown",
};

export function StatusBadge({ status }: { status: MaintenanceStatus | null }) {
  if (!status) return null;
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" aria-hidden="true" />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
}

export function formatDaysRemaining(days: number | null): string {
  if (days === null) return "";
  if (days < 0) {
    const abs = Math.abs(days);
    return `${abs} day${abs === 1 ? "" : "s"} overdue`;
  }
  if (days === 0) return "due today";
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

export function formatRelativeDueDate(nextDue: string | null): string {
  if (!nextDue) return "";
  try {
    const days = diffDays(nextDue, todayChicago());
    return formatDaysRemaining(days);
  } catch {
    return "";
  }
}
