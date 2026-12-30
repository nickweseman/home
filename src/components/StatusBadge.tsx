import type { MaintenanceStatus } from "../../shared/types";

const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  ok: "OK",
  unknown: "Unknown",
};

export function StatusBadge({ status }: { status: MaintenanceStatus | null }) {
  if (!status) return null;
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>;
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
