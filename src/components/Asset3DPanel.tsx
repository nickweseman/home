import { useEffect, useState } from "react";
import { fetchAssetDetail, patchWatchApi } from "../api";
import { StatusBadge, formatDaysRemaining } from "./StatusBadge";
import { formatCents } from "../../shared/status";
import type { AssetDetail } from "../../shared/types";

interface Asset3DPanelProps {
  assetId: string;
  onClose: () => void;
  navigate: (to: string) => void;
  onAssetMutated?: () => void;
}

export function Asset3DPanel({ assetId, onClose, navigate, onAssetMutated }: Asset3DPanelProps) {
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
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
  }

  useEffect(() => {
    void load();
  }, [assetId]);

  async function handleResolveWatch(watchId: string) {
    try {
      await patchWatchApi(watchId, { status: "resolved" });
      await load();
      onAssetMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve watch item");
    }
  }

  return (
    <aside className="viewer-panel" aria-label="Selected asset details">
      <div className="viewer-panel-header">
        <div className="viewer-panel-title-wrap">
          <h2>{asset ? asset.name : "Asset details"}</h2>
          {asset?.show_status_badge && <StatusBadge status={asset.status} />}
        </div>
        <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close panel">
          ✕
        </button>
      </div>

      {loading && <p className="empty-state">Loading asset...</p>}
      {error && <div className="alert alert-error">{error}</div>}

      {!loading && asset && (
        <div className="viewer-panel-body stack-md">
          <div className="meta-chips">
            <span className="tag cap">{asset.category}</span>
            {asset.room && <span className="tag">{asset.room}</span>}
            {asset.archived && <span className="tag tag-warn">Archived</span>}
          </div>

          <div>
            <a
              href={`/assets/${encodeURIComponent(asset.id)}`}
              className="btn btn-primary btn-sm"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/assets/${encodeURIComponent(asset.id)}`);
              }}
            >
              Open full record →
            </a>
          </div>

          {asset.warranty && (
            <div className="panel-section">
              <h3>Warranty</h3>
              <p className="row-sub">
                {asset.warranty.label}
                {asset.warranty_notes ? ` — ${asset.warranty_notes}` : ""}
              </p>
            </div>
          )}

          <div className="panel-section stack-xs">
            <h3>Maintenance rules ({asset.rules.length})</h3>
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
                    <div className="row-sub">
                      Every {r.interval_months} mo ·{" "}
                      {r.next_due ? `Due ${r.next_due} (${formatDaysRemaining(r.days_remaining)})` : "Next due: unknown"}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel-section stack-xs">
            <h3>Watch items ({asset.watch_items.length})</h3>
            {asset.watch_items.length === 0 ? (
              <p className="row-sub">No watch items.</p>
            ) : (
              <ul className="list-reset divide-y">
                {asset.watch_items.map((w) => (
                  <li key={w.id} className="panel-list-item">
                    <div className="item-top">
                      <span className="row-title">{w.title}</span>
                      <span className={`tag sev-${w.severity}`}>{w.severity}</span>
                    </div>
                    <div className="item-top">
                      <span className="row-sub">
                        {w.status} · Noted {w.first_noted_date}
                      </span>
                      {w.status !== "resolved" && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleResolveWatch(w.id)}
                        >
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
            <h3>Recent history ({asset.history_total_count})</h3>
            {asset.service_history.length === 0 ? (
              <p className="row-sub">No service history logged yet.</p>
            ) : (
              <ul className="list-reset divide-y">
                {asset.service_history.slice(0, 5).map((h) => (
                  <li key={h.id} className="panel-list-item">
                    <div className="item-top">
                      <span className="row-title">{h.task}</span>
                      <strong>{formatCents(h.cost_cents)}</strong>
                    </div>
                    <div className="row-sub">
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
