import { useEffect, useState, type FormEvent } from "react";
import { createAssetApi, fetchAssets, fetchSummary } from "../api";
import { StatusBadge, formatDaysRemaining } from "../components/StatusBadge";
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
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [loading, setLoading] = useState(true);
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

  async function loadData() {
    setLoading(true);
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
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [statusFilter, categoryFilter, search, includeArchived]);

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
      navigate(`/assets/${created.id}`);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Failed to create asset");
    } finally {
      setSaving(false);
    }
  }

  const attentionRules = summary ? [...summary.overdue_rules, ...summary.due_soon_rules] : [];

  return (
    <div className="stack-lg">
      {error && <div className="alert alert-error">{error}</div>}

      {/* Summary strip */}
      <section aria-label="Maintenance summary">
        <div className="summary-grid">
          <button
            type="button"
            className={`summary-card summary-overdue ${statusFilter === "overdue" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "overdue" ? "" : "overdue")}
          >
            <span className="summary-value">{summary?.counts.overdue ?? "–"}</span>
            <span className="summary-label">Overdue</span>
          </button>
          <button
            type="button"
            className={`summary-card summary-due_soon ${statusFilter === "due_soon" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "due_soon" ? "" : "due_soon")}
          >
            <span className="summary-value">{summary?.counts.due_soon ?? "–"}</span>
            <span className="summary-label">Due soon</span>
          </button>
          <button
            type="button"
            className={`summary-card summary-unknown ${statusFilter === "unknown" ? "active" : ""}`}
            onClick={() => setStatusFilter(statusFilter === "unknown" ? "" : "unknown")}
          >
            <span className="summary-value">{summary?.counts.unknown ?? "–"}</span>
            <span className="summary-label">Unknown</span>
          </button>
          <div className="summary-card summary-watch">
            <span className="summary-value">{summary?.open_watch_count ?? "–"}</span>
            <span className="summary-label">Watch items</span>
          </div>
        </div>
      </section>

      {/* Needs attention */}
      <section className="card">
        <div className="section-header">
          <h2>Needs attention</h2>
          <span className="muted-sm">{attentionRules.length} rule{attentionRules.length === 1 ? "" : "s"}</span>
        </div>
        {attentionRules.length === 0 ? (
          <p className="empty-state">
            Nothing overdue or due in the next 30 days. Open an asset below to set a baseline date or log service.
          </p>
        ) : (
          <ul className="list-reset divide-y">
            {attentionRules.map((item) => (
              <li key={item.rule_id}>
                <a
                  href={`/assets/${item.asset_id}`}
                  className="row-link"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/assets/${item.asset_id}`);
                  }}
                >
                  <div className="row-main">
                    <div className="row-title">
                      {item.asset_name} — {item.rule_title}
                    </div>
                    <div className="row-sub">
                      Due {item.next_due} ({formatDaysRemaining(item.days_remaining)})
                    </div>
                  </div>
                  <StatusBadge status={item.status} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Assets */}
      <section className="card">
        <div className="section-header">
          <h2>Assets ({assets.length})</h2>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
          >
            {showAddForm ? "Cancel" : "+ Add asset"}
          </button>
        </div>

        {showAddForm && (
          <form className="sub-panel stack-sm" onSubmit={handleCreateAsset}>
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
                <span>Slug ID (immutable after save)</span>
                <input
                  type="text"
                  value={newId}
                  onChange={(e) => {
                    setIdTouched(true);
                    setNewId(e.target.value);
                  }}
                  placeholder="auto-generated-from-name"
                />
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
        <div className="filters-block stack-sm">
          <input
            type="search"
            className="search-input"
            placeholder="Search assets by name, room, brand, model..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search assets"
          />
          <div className="chip-row" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value || "all"}
                type="button"
                className={`chip ${statusFilter === f.value ? "chip-active" : ""}`}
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

        {loading ? (
          <p className="empty-state">Loading assets...</p>
        ) : assets.length === 0 ? (
          <p className="empty-state">
            No assets match these filters. Clear the filters or tap "+ Add asset" to add one.
          </p>
        ) : (
          <ul className="list-reset divide-y">
            {assets.map((asset) => (
              <li key={asset.id}>
                <a
                  href={`/assets/${asset.id}`}
                  className="row-link"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/assets/${asset.id}`);
                  }}
                >
                  <div className="row-main">
                    <div className="row-title">
                      {asset.name}
                      {asset.archived && <span className="tag">Archived</span>}
                    </div>
                    <div className="row-sub">
                      <span className="cap">{asset.category}</span>
                      {asset.room ? ` · ${asset.room}` : ""}
                      {!asset.archived && asset.show_status_badge && (
                        <> · Next due: {asset.next_due ?? "unknown"}</>
                      )}
                    </div>
                  </div>
                  <div className="row-right">
                    {asset.open_watch_count > 0 && (
                      <span className="watch-pill" title="Open watch items">
                        {asset.open_watch_count} watch
                      </span>
                    )}
                    {asset.show_status_badge && <StatusBadge status={asset.status} />}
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
