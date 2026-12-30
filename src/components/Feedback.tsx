import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="error-banner" role="alert">
      <div className="error-banner-body">
        <AlertCircle size={18} aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-sm" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state-box">
      <div className="empty-state-icon" aria-hidden="true">
        {icon}
      </div>
      <div className="empty-state-title">{title}</div>
      <p className="empty-state-desc">{description}</p>
      {action && <div>{action}</div>}
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div className="stack-lg" aria-busy="true" aria-label="Loading dashboard">
      <div className="kpi-grid">
        <span className="skeleton skeleton-kpi" />
        <span className="skeleton skeleton-kpi" />
        <span className="skeleton skeleton-kpi" />
        <span className="skeleton skeleton-kpi" />
      </div>
      <div className="card stack-sm">
        <span className="skeleton skeleton-title" style={{ width: "36%" }} />
        <span className="skeleton skeleton-row" />
        <span className="skeleton skeleton-row" />
      </div>
      <div className="card stack-sm">
        <span className="skeleton skeleton-title" style={{ width: "28%" }} />
        <span className="skeleton skeleton-row" />
        <span className="skeleton skeleton-row" />
        <span className="skeleton skeleton-row" />
        <span className="skeleton skeleton-row" />
      </div>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="stack-lg" aria-busy="true" aria-label="Loading asset details">
      <div className="card stack-md">
        <span className="skeleton skeleton-title" style={{ width: "45%" }} />
        <div className="facts-grid">
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
        </div>
      </div>
      <div className="card stack-sm">
        <span className="skeleton skeleton-title" style={{ width: "34%" }} />
        <span className="skeleton skeleton-row" />
        <span className="skeleton skeleton-row" />
      </div>
    </div>
  );
}

export function HistorySkeleton() {
  return (
    <div className="stack-sm" aria-busy="true" aria-label="Loading service history">
      <span className="skeleton skeleton-row" />
      <span className="skeleton skeleton-row" />
      <span className="skeleton skeleton-row" />
      <span className="skeleton skeleton-row" />
    </div>
  );
}
