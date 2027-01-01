import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, Check, QrCode, ShieldCheck, X } from "lucide-react";
import { fetchAssetDetail, patchWatchApi } from "../api";
import { ErrorBanner } from "./Feedback";
import { CategoryTile } from "./Icons";
import { StatusBadge, formatDaysRemaining, formatRelativeDueDate } from "./StatusBadge";
import { useToast } from "./Toast";
import { formatCents } from "../../shared/status";
import type { AssetDetail } from "../../shared/types";

interface Asset3DPanelProps {
  assetId: string;
  onClose: () => void;
  navigate: (to: string) => void;
  onAssetMutated?: () => void;
  /** When false the panel is read-only: no control in it can change tracker data. */
  allowWrites?: boolean;
  /** Extra line about where the object sits in the 3D model. */
  placementNote?: ReactNode;
}

export function Asset3DPanel({
  assetId,
  onClose,
  navigate,
  onAssetMutated,
  allowWrites = true,
  placementNote,
}: Asset3DPanelProps) {
  const toast = useToast();
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAssetDetail(assetId);
      setAsset(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load asset details");
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleResolveWatch(watchId: string, title: string) {
    try {
      await patchWatchApi(watchId, { status: "resolved" });
      toast.success(`Resolved "${title}"`);
      await load();
      onAssetMutated?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to resolve watch item";
      setError(msg);
      toast.error(msg);
    }
  }

  return (
    <aside className="viewer-panel" aria-label="Selected asset details">
      <div className="viewer-panel-header">
        <div className="viewer-panel-title-wrap">
          {asset && <CategoryTile category={asset.category} size="sm" />}
          <div className="stack-xs">
            <h2>{asset ? asset.name : "Asset details"}</h2>
            {asset?.show_status_badge && <StatusBadge status={asset.status} />}
          </div>
        </div>
        <button type="button" className="btn btn-icon-sm btn-ghost" onClick={onClose} aria-label="Close panel">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {loading && (
        <div className="stack-sm" aria-busy="true">
          <span className="skeleton skeleton-line" style={{ width: "60%" }} />
          <span className="skeleton skeleton-row" />
          <span className="skeleton skeleton-row" />
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      {!loading && asset && (
        <div className="viewer-panel-body stack-md">
          <div className="meta-chips">
            <span className="tag cap">{asset.category}</span>
            {asset.room && <span className="tag">{asset.room}</span>}
            {asset.archived && <span className="tag tag-warn">Archived</span>}
          </div>

          <dl className="h3d-facts">
            <div>
              <dt>Next due</dt>
              <dd>{asset.next_due ? `${asset.next_due} (${formatRelativeDueDate(asset.next_due)})` : "Unknown"}</dd>
            </div>
            <div>
              <dt>Last service</dt>
              <dd>
                {asset.service_history[0]
                  ? `${asset.service_history[0].service_date}: ${asset.service_history[0].task}`
                  : "None logged"}
              </dd>
            </div>
            <div>
              <dt>Age</dt>
              <dd>
                {asset.age?.label ?? "Unknown"}
                {asset.age?.estimated_remaining_label ? `, ${asset.age.estimated_remaining_label}` : ""}
              </dd>
            </div>
            <div>
              <dt>Warranty</dt>
              <dd>{asset.warranty?.label ?? "Unknown"}</dd>
            </div>
            <div>
              <dt>Open watch items</dt>
              <dd>{asset.open_watch_count}</dd>
            </div>
          </dl>
          {placementNote}

          <div className="actions-row">
            <a
              href={`/assets/${encodeURIComponent(asset.id)}`}
              className="btn btn-primary btn-sm"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/assets/${encodeURIComponent(asset.id)}`);
              }}
            >
              Open full record
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <a
              href={`/labels?asset=${encodeURIComponent(asset.id)}`}
              className="btn btn-sm"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/labels?asset=${encodeURIComponent(asset.id)}`);
              }}
            >
              <QrCode size={14} aria-hidden="true" />
              QR label
            </a>
          </div>

          {asset.warranty?.label && asset.warranty_notes && (
            <div className="panel-section stack-xs">
              <h3 className="section-title-group">
                <ShieldCheck size={15} aria-hidden="true" />
                Warranty
              </h3>
              <p className="row-sub">
                {asset.warranty.label}
                {asset.warranty_notes ? ` — ${asset.warranty_notes}` : ""}
              </p>
            </div>
          )}

          <div className="panel-section stack-xs">
            <div className="section-title-group">
              <h3>Maintenance rules</h3>
              <span className="count-pill">{asset.rules.length}</span>
            </div>
            {asset.rules.length === 0 ? (
              <p className="row-sub">No maintenance rules configured.</p>
            ) : (
              <ul className="list-reset divide-y">
                {asset.rules.map((r) => (
                  <li key={r.id} className="panel-list-item">
                    <div className="item-top">
                      <span className="row-title">{r.title}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="row-sub tabular">
                      Every {r.interval_months} mo ·{" "}
                      {r.next_due ? `Due ${r.next_due} (${formatDaysRemaining(r.days_remaining)})` : "Next due unknown"}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel-section stack-xs">
            <div className="section-title-group">
              <h3>Watch items</h3>
              <span className="count-pill">{asset.watch_items.length}</span>
            </div>
            {asset.watch_items.length === 0 ? (
              <p className="row-sub">No watch items.</p>
            ) : (
              <ul className="list-reset divide-y">
                {asset.watch_items.map((w) => (
                  <li key={w.id} className="panel-list-item stack-xs">
                    <div className="item-top">
                      <span className="row-title">{w.title}</span>
                      <span className={`tag sev-${w.severity}`}>{w.severity}</span>
                    </div>
                    <div className="item-top">
                      <span className="row-sub tabular">
                        {w.status} · Noted {w.first_noted_date}
                      </span>
                      {allowWrites && w.status !== "resolved" && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleResolveWatch(w.id, w.title)}
                        >
                          <Check size={13} aria-hidden="true" />
                          Resolve
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel-section stack-xs">
            <div className="section-title-group">
              <h3>Recent history</h3>
              <span className="count-pill">{asset.history_total_count}</span>
            </div>
            {asset.service_history.length === 0 ? (
              <p className="row-sub">No service history logged yet.</p>
            ) : (
              <ul className="list-reset divide-y">
                {asset.service_history.slice(0, 5).map((h) => (
                  <li key={h.id} className="panel-list-item">
                    <div className="item-top">
                      <span className="row-title">{h.task}</span>
                      <span className="money">{formatCents(h.cost_cents)}</span>
                    </div>
                    <div className="row-sub tabular">
                      {h.service_date}
                      {h.provider ? ` · ${h.provider}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
