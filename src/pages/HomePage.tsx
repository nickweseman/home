import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  HelpCircle,
  Inbox,
  Plus,
  Search,
  X,
} from "lucide-react";
import { createAssetApi, fetchAssets, fetchSummary } from "../api";
import { EmptyState, ErrorBanner, HomeSkeleton } from "../components/Feedback";
import { CategoryTile } from "../components/Icons";
import { StatusBadge, formatDaysRemaining, formatRelativeDueDate } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { slugify } from "../../shared/validation";
import type { AssetCategory, AssetListItem, SummaryResponse } from "../../shared/types";

interface HomePageProps {
  navigate: (to: string) => void;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "overdue", label: "Overdue" },
  { value: "due_soon", label: "Due soon" },
  { value: "unknown", label: "Unknown" },
  { value: "ok", label: "OK" },
];

const CATEGORY_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All types" },
  { value: "system", label: "Systems" },
  { value: "appliance", label: "Appliances" },
  { value: "smart", label: "Smart" },
  { value: "location", label: "Locations" },
];

export function HomePage({ navigate }: HomePageProps) {
  const toast = useToast();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [initialLoad, setInitialLoad] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newId, setNewId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [newCategory, setNewCategory] = useState<AssetCategory>("system");
  const [newRoom, setNewRoom] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const [sum, list] = await Promise.all([
        fetchSummary(),
        fetchAssets({
          status: statusFilter || undefined,
          category: categoryFilter || undefined,
          q: search.trim() || undefined,
          include_archived: includeArchived,
        }),
      ]);
      setSummary(sum);
      setAssets(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoadingList(false);
      setInitialLoad(false);
    }
  }, [statusFilter, categoryFilter, search, includeArchived]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateAsset(e: FormEvent) {
    e.preventDefault();
    setAddError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: newName,
        category: newCategory,
      };
      if (newId.trim()) payload.id = newId.trim();
      if (newRoom.trim()) payload.room = newRoom.trim();
      if (newNotes.trim()) payload.notes = newNotes.trim();

      const created = await createAssetApi(payload);
      setShowAddForm(false);
      setNewName("");
      setNewId("");
      setIdTouched(false);
      setNewRoom("");
      setNewNotes("");
      toast.success(`Added "${created.name}"`);
      navigate(`/assets/${created.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create asset";
      setAddError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const hasActiveFilters = Boolean(statusFilter || categoryFilter || search.trim() || includeArchived);

  function clearFilters() {
    setStatusFilter("");
    setCategoryFilter("");
    setSearch("");
    setIncludeArchived(false);
  }

  if (initialLoad && loadingList) {
    return <HomeSkeleton />;
  }

  const attentionRules = summary ? [...summary.overdue_rules, ...summary.due_soon_rules] : [];
  const overdueRuleCount = summary?.overdue_rules.length ?? 0;
  const nextDueSoonDays = summary?.due_soon_rules[0]?.days_remaining ?? null;
  const totalAssets = summary?.counts.total_assets ?? assets.length;

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1>Home Maintenance</h1>
          <p className="page-subtitle">Systems, major appliances, and smart devices</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setShowAddForm((v) => !v);
            setAddError(null);
          }}
        >
          {showAddForm ? (
            <>
              <X size={16} aria-hidden="true" />
              Close form
            </>
          ) : (
            <>
              <Plus size={16} aria-hidden="true" />
              Add asset
            </>
          )}
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

      {/* KPI Summary Strip */}
      <section aria-label="Maintenance summary">
        <div className="kpi-grid">
          <button
            type="button"
            className={`kpi-card kpi-overdue ${statusFilter === "overdue" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "overdue" ? "" : "overdue")}
            aria-pressed={statusFilter === "overdue"}
          >
            <div className="kpi-top">
              <span className="kpi-label">Overdue</span>
              <span className="kpi-icon kpi-icon-overdue" aria-hidden="true">
                <AlertCircle size={17} />
              </span>
            </div>
            <span className="kpi-value">{summary?.counts.overdue ?? "–"}</span>
            <span className="kpi-context">
              {overdueRuleCount > 0
                ? `${overdueRuleCount} rule${overdueRuleCount === 1 ? "" : "s"} overdue`
                : "No overdue rules"}
            </span>
          </button>

          <button
            type="button"
            className={`kpi-card kpi-due_soon ${statusFilter === "due_soon" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "due_soon" ? "" : "due_soon")}
            aria-pressed={statusFilter === "due_soon"}
          >
            <div className="kpi-top">
              <span className="kpi-label">Due soon</span>
              <span className="kpi-icon kpi-icon-due_soon" aria-hidden="true">
                <Clock size={17} />
              </span>
            </div>
            <span className="kpi-value">{summary?.counts.due_soon ?? "–"}</span>
            <span className="kpi-context">
              {nextDueSoonDays !== null
                ? `Next due ${formatDaysRemaining(nextDueSoonDays)}`
                : "None in next 30 days"}
            </span>
          </button>

          <button
            type="button"
            className={`kpi-card kpi-unknown ${statusFilter === "unknown" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "unknown" ? "" : "unknown")}
            aria-pressed={statusFilter === "unknown"}
          >
            <div className="kpi-top">
              <span className="kpi-label">Unknown</span>
              <span className="kpi-icon kpi-icon-unknown" aria-hidden="true">
                <HelpCircle size={17} />
              </span>
            </div>
            <span className="kpi-value">{summary?.counts.unknown ?? "–"}</span>
            <span className="kpi-context">Needs baseline date</span>
          </button>

          <div className="kpi-card">
            <div className="kpi-top">
              <span className="kpi-label">Watch items</span>
              <span className="kpi-icon kpi-icon-watch" aria-hidden="true">
                <Eye size={17} />
              </span>
            </div>
            <span className="kpi-value">{summary?.open_watch_count ?? "–"}</span>
            <span className="kpi-context">Open &amp; monitoring</span>
          </div>
        </div>
      </section>

      {/* Needs Attention */}
      <section className="card stack-sm" aria-label="Needs attention">
        <div className="section-header">
          <div className="section-title-group">
            <h2>Needs attention</h2>
            <span className="count-pill">
              {attentionRules.length} rule{attentionRules.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {attentionRules.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 size={22} />}
            title="All caught up"
            description="Nothing is overdue or due in the next 30 days. Open any asset below to set a baseline date or log service."
          />
        ) : (
          <ul className="list-reset divide-y">
            {attentionRules.map((item) => (
              <li key={item.rule_id}>
                <a
                  href={`/assets/${item.asset_id}`}
                  className={`attention-row rail-${item.status}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/assets/${item.asset_id}`);
                  }}
                >
                  <div className="row-main">
                    <div className="row-title">
                      <span>{item.asset_name}</span>
                      <span className="muted-sm">— {item.rule_title}</span>
                    </div>
                    <div className="row-sub tabular">
                      <strong>{formatDaysRemaining(item.days_remaining)}</strong>
                      {item.next_due ? ` · Due ${item.next_due}` : ""}
                    </div>
                  </div>
                  <div className="row-right">
                    <StatusBadge status={item.status} />
                    <ChevronRight size={17} className="row-chevron" aria-hidden="true" />
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Assets */}
      <section className="card stack-md" aria-label="Assets list">
        <div className="section-header">
          <div className="section-title-group">
            <h2>Assets</h2>
            <span className="count-pill">
              {hasActiveFilters ? `${assets.length} of ${totalAssets}` : `${assets.length}`}
            </span>
          </div>
          {hasActiveFilters && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>

        {showAddForm && (
          <form className="sub-panel stack-md" onSubmit={handleCreateAsset}>
            <h3>Add new asset</h3>
            {addError && <div className="alert alert-error">{addError}</div>}
            <div className="form-grid">
              <label className="field">
                <span>Name *</span>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewName(val);
                    if (!idTouched) setNewId(slugify(val));
                  }}
                  placeholder="e.g. Sump pump"
                />
              </label>
              <label className="field">
                <span>Slug ID</span>
                <input
                  type="text"
                  value={newId}
                  onChange={(e) => {
                    setIdTouched(true);
                    setNewId(e.target.value);
                  }}
                  placeholder="auto-generated-from-name"
                />
                <span className="field-help">Immutable after save; used as the 3D object name.</span>
              </label>
              <label className="field">
                <span>Category *</span>
                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as AssetCategory)}>
                  <option value="system">System</option>
                  <option value="appliance">Appliance</option>
                  <option value="smart">Smart device</option>
                  <option value="location">Location / shutoff</option>
                </select>
              </label>
              <label className="field">
                <span>Room</span>
                <input
                  type="text"
                  value={newRoom}
                  onChange={(e) => setNewRoom(e.target.value)}
                  placeholder="e.g. Garage, Attic, Kitchen"
                />
              </label>
            </div>
            <label className="field">
              <span>Notes</span>
              <textarea rows={2} value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
            </label>
            <div className="actions-row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving..." : "Create asset"}
              </button>
              <button type="button" className="btn" onClick={() => setShowAddForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="filters-block">
          <div className="search-wrap">
            <Search size={17} className="search-icon" aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              placeholder="Search assets by name, room, brand, model..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search assets"
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="chip-row" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value || "all"}
                type="button"
                className={`chip ${statusFilter === f.value ? "chip-active" : ""}`}
                aria-pressed={statusFilter === f.value}
                onClick={() => setStatusFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="chip-row" role="group" aria-label="Filter by category">
            {CATEGORY_FILTERS.map((f) => (
              <button
                key={f.value || "all-cat"}
                type="button"
                className={`chip ${categoryFilter === f.value ? "chip-active" : ""}`}
                aria-pressed={categoryFilter === f.value}
                onClick={() => setCategoryFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
            <label className="inline-check">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />
              <span>Show archived</span>
            </label>
          </div>
        </div>

        {loadingList ? (
          <div className="stack-xs" aria-busy="true" aria-label="Updating asset list">
            <span className="skeleton skeleton-row" />
            <span className="skeleton skeleton-row" />
            <span className="skeleton skeleton-row" />
          </div>
        ) : assets.length === 0 ? (
          <EmptyState
            icon={<Inbox size={22} />}
            title="No matching assets"
            description={
              hasActiveFilters
                ? "Try adjusting your search or filter chips to see more assets."
                : "Start tracking your home by adding your first system, appliance, or smart device."
            }
            action={
              hasActiveFilters ? (
                <button type="button" className="btn btn-primary" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setShowAddForm(true)}>
                  <Plus size={16} aria-hidden="true" />
                  Add asset
                </button>
              )
            }
          />
        ) : (
          <ul className="list-reset divide-y">
            {assets.map((asset) => {
              const relDue = asset.next_due ? formatRelativeDueDate(asset.next_due) : "";
              return (
                <li key={asset.id}>
                  <a
                    href={`/assets/${asset.id}`}
                    className="asset-row"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/assets/${asset.id}`);
                    }}
                  >
                    <div className="asset-row-left">
                      <CategoryTile category={asset.category} />
                      <div className="row-main">
                        <div className="row-title">
                          <span>{asset.name}</span>
                          {asset.archived && <span className="tag tag-warn">Archived</span>}
                        </div>
                        <div className="row-sub">
                          <span className="cap">{asset.category}</span>
                          {asset.room ? ` · ${asset.room}` : ""}
                          {!asset.archived && asset.show_status_badge && (
                            <span className="tabular">
                              {" · "}
                              {asset.next_due ? `${relDue} (${asset.next_due})` : "Next due unknown"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="row-right">
                      {!asset.archived && asset.next_due && (
                        <div className="row-due">
                          <span className="row-due-rel">{relDue}</span>
                          <span className="row-due-abs">{asset.next_due}</span>
                        </div>
                      )}
                      {asset.open_watch_count > 0 && (
                        <span className="watch-pill" title="Open watch items">
                          <Eye size={13} aria-hidden="true" />
                          {asset.open_watch_count}
                        </span>
                      )}
                      {asset.show_status_badge && <StatusBadge status={asset.status} />}
                      <ChevronRight size={17} className="row-chevron" aria-hidden="true" />
                    </div>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
