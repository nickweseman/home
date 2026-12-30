import { useCallback, useEffect, useState } from "react";
import { BarChart3, ChevronRight, ClipboardList, DollarSign, Search, X } from "lucide-react";
import { fetchAssets, fetchHistory } from "../api";
import { EmptyState, ErrorBanner, HistorySkeleton } from "../components/Feedback";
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

  const loadHistory = useCallback(() => {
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

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const hasFilters = Boolean(assetId || year.trim() || q.trim());
  const maxYearCost = Math.max(1, ...(data?.cost_by_year.map((y) => y.total_cost_cents) ?? [0]));

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1>Service History</h1>
          <p className="page-subtitle">All logged repairs, maintenance tasks, and costs across the house</p>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadHistory} />}

      {/* Summary Header: Filtered Total + Cost by Year Bar Chart */}
      <section className="kpi-grid kpi-grid-2" aria-label="Cost summary">
        <div className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">Filtered total</span>
            <span className="kpi-icon kpi-icon-accent" aria-hidden="true">
              <DollarSign size={17} />
            </span>
          </div>
          <span className="kpi-value">{formatCents(data?.total_cost_cents ?? 0)}</span>
          <span className="kpi-context tabular">
            {data?.total_count ?? 0} service entr{(data?.total_count ?? 0) === 1 ? "y" : "ies"}
          </span>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">Cost by year</span>
            <span className="kpi-icon kpi-icon-unknown" aria-hidden="true">
              <BarChart3 size={17} />
            </span>
          </div>
          {data && data.cost_by_year.length > 0 ? (
            <div className="year-chart" aria-label="Cost by year chart">
              {data.cost_by_year.map((y) => {
                const pct = Math.max(4, Math.round((y.total_cost_cents / maxYearCost) * 100));
                return (
                  <div key={y.year} className="year-bar-row">
                    <strong>{y.year}</strong>
                    <div className="year-bar-track" aria-hidden="true">
                      <div className="year-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="money">{formatCents(y.total_cost_cents)}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <span className="kpi-context">No cost data logged yet</span>
          )}
        </div>
      </section>

      {/* Sticky Filter Bar */}
      <section className="sticky-filter-bar stack-sm" aria-label="Filter service history">
        <div className="form-grid form-grid-3">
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
            <div className="search-wrap">
              <Search size={16} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                placeholder="Task, provider, comments..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {q && (
                <button type="button" className="search-clear" onClick={() => setQ("")} aria-label="Clear search">
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          </label>
        </div>

        {hasFilters && (
          <div className="actions-row">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setAssetId("");
                setYear("");
                setQ("");
              }}
            >
              <X size={14} aria-hidden="true" />
              Clear filters
            </button>
          </div>
        )}
      </section>

      {/* Entries */}
      <section className="card">
        {loading ? (
          <HistorySkeleton />
        ) : !data || data.entries.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={22} />}
            title={hasFilters ? "No matching service entries" : "No service history yet"}
            description={
              hasFilters
                ? "Try clearing your asset, year, or search filters."
                : "Open any asset to log your first repair or maintenance entry."
            }
            action={
              hasFilters ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setAssetId("");
                    setYear("");
                    setQ("");
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => navigate("/")}>
                  Browse assets
                </button>
              )
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="history-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Asset</th>
                    <th>Task</th>
                    <th>Provider</th>
                    <th>Category</th>
                    <th className="num">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="tabular">{entry.service_date}</td>
                      <td>
                        <a
                          href={`/assets/${entry.asset_id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/assets/${entry.asset_id}`);
                          }}
                        >
                          <strong>{entry.asset_name}</strong>
                        </a>
                      </td>
                      <td>
                        <div>{entry.task}</div>
                        {entry.comments && <div className="muted-sm">{entry.comments}</div>}
                      </td>
                      <td>{entry.provider ?? "—"}</td>
                      <td>{entry.category_key ? <span className="tag mono">{entry.category_key}</span> : "—"}</td>
                      <td className="num">
                        <span className="money">{formatCents(entry.cost_cents)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="history-cards">
              <ul className="list-reset divide-y">
                {data.entries.map((entry) => (
                  <li key={entry.id}>
                    <a
                      href={`/assets/${entry.asset_id}`}
                      className="asset-row"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(`/assets/${entry.asset_id}`);
                      }}
                    >
                      <div className="row-main">
                        <div className="row-title">
                          <span>{entry.asset_name}</span>
                          <span className="muted-sm">— {entry.task}</span>
                        </div>
                        <div className="row-sub tabular">
                          {entry.service_date}
                          {entry.provider ? ` · ${entry.provider}` : ""}
                          {entry.category_key ? ` · ${entry.category_key}` : ""}
                        </div>
                        {entry.comments && <div className="row-sub">{entry.comments}</div>}
                      </div>
                      <div className="row-right">
                        <span className="money">{formatCents(entry.cost_cents)}</span>
                        <ChevronRight size={16} className="row-chevron" aria-hidden="true" />
                      </div>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
