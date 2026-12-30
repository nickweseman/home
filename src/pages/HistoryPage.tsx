import { useEffect, useState } from "react";
import { fetchAssets, fetchHistory } from "../api";
import { formatCents } from "../../shared/status";
import type { AssetListItem, HistoryResponse } from "../../shared/types";

interface HistoryPageProps {
  navigate: (to: string) => void;
}

export function HistoryPage({ navigate }: HistoryPageProps) {
  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [assetId, setAssetId] = useState("");
  const [year, setYear] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    fetchAssets({ include_archived: true })
      .then(setAssets)
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchHistory({
      asset_id: assetId || undefined,
      year: year.trim() || undefined,
      q: q.trim() || undefined,
      limit: 100,
    })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load history"))
      .finally(() => setLoading(false));
  }, [assetId, year, q]);

  return (
    <div className="stack-lg">
      <section className="card stack-md">
        <h1>Service history</h1>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="form-grid">
          <label className="field">
            <span>Asset</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              <option value="">All assets</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Year</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              placeholder="e.g. 2026"
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
            />
          </label>
          <label className="field">
            <span>Search</span>
            <input
              type="search"
              placeholder="Task, provider, comments..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        </div>

        <div className="summary-grid summary-grid-2">
          <div className="summary-card">
            <span className="summary-value">{formatCents(data?.total_cost_cents ?? 0)}</span>
            <span className="summary-label">Filtered total ({data?.total_count ?? 0} entries)</span>
          </div>
          <div className="summary-card">
            <div className="year-breakdown">
              {data && data.cost_by_year.length > 0 ? (
                data.cost_by_year.map((y) => (
                  <div key={y.year} className="year-row">
                    <span>{y.year}</span>
                    <strong>{formatCents(y.total_cost_cents)}</strong>
                  </div>
                ))
              ) : (
                <span className="muted-sm">No cost data yet</span>
              )}
            </div>
            <span className="summary-label">Cost by year</span>
          </div>
        </div>

        {loading ? (
          <p className="empty-state">Loading history...</p>
        ) : !data || data.entries.length === 0 ? (
          <p className="empty-state">
            No service entries match these filters. Open any asset to log your first service entry.
          </p>
        ) : (
          <ul className="list-reset divide-y">
            {data.entries.map((entry) => (
              <li key={entry.id}>
                <a
                  href={`/assets/${entry.asset_id}`}
                  className="row-link"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/assets/${entry.asset_id}`);
                  }}
                >
                  <div className="row-main">
                    <div className="row-title">
                      {entry.asset_name} — {entry.task}
                    </div>
                    <div className="row-sub">
                      {entry.service_date}
                      {entry.provider ? ` · ${entry.provider}` : ""}
                      {entry.category_key ? ` · ${entry.category_key}` : ""}
                    </div>
                    {entry.comments && <div className="row-sub">{entry.comments}</div>}
                  </div>
                  <div className="row-right">
                    <strong>{formatCents(entry.cost_cents)}</strong>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
