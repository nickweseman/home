import { useEffect, useState, type FormEvent } from "react";
import {
  createRuleApi,
  createServiceApi,
  createWatchApi,
  deleteAssetApi,
  deleteRuleApi,
  deleteServiceApi,
  deleteWatchApi,
  fetchAssetDetail,
  patchAssetApi,
  patchRuleApi,
  patchWatchApi,
} from "../api";
import { StatusBadge, formatDaysRemaining } from "../components/StatusBadge";
import { formatCents, parseDollarsToCents, todayChicago } from "../../shared/status";
import type { AssetCategory, AssetDetail, ComputedRule, WatchSeverity } from "../../shared/types";

interface AssetDetailPageProps {
  assetId: string;
  navigate: (to: string) => void;
}

export function AssetDetailPage({ assetId, navigate }: AssetDetailPageProps) {
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "info" | "warn" | "error"; text: string } | null>(null);

  // Edit asset state
  const [editingAsset, setEditingAsset] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    category: "system" as AssetCategory,
    room: "",
    manufacturer: "",
    model: "",
    serial: "",
    install_date: "",
    manufacture_date: "",
    expected_life_years: "",
    warranty_until: "",
    warranty_notes: "",
    manual_url: "",
    notes: "",
    model_object_name: "",
  });

  // Baseline inline editor per rule
  const [baselineRuleId, setBaselineRuleId] = useState<string | null>(null);
  const [baselineDateInput, setBaselineDateInput] = useState("");

  // Edit rule inline
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editRuleTitle, setEditRuleTitle] = useState("");
  const [editRuleKey, setEditRuleKey] = useState("");
  const [editRuleMonths, setEditRuleMonths] = useState("12");
  const [editRuleNotes, setEditRuleNotes] = useState("");

  // Add rule state
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRuleTitle, setNewRuleTitle] = useState("");
  const [newRuleKey, setNewRuleKey] = useState("");
  const [newRuleMonths, setNewRuleMonths] = useState("12");
  const [newRuleBaseline, setNewRuleBaseline] = useState("");
  const [newRuleNotes, setNewRuleNotes] = useState("");

  // Log service state
  const [showServiceForm, setShowServiceForm] = useState(false);
  const [svcTask, setSvcTask] = useState("");
  const [svcDate, setSvcDate] = useState(() => todayChicago());
  const [svcCategoryKey, setSvcCategoryKey] = useState("");
  const [svcCostDollars, setSvcCostDollars] = useState("");
  const [svcProvider, setSvcProvider] = useState("");
  const [svcComments, setSvcComments] = useState("");

  // Add watch item state
  const [showWatchForm, setShowWatchForm] = useState(false);
  const [watchTitle, setWatchTitle] = useState("");
  const [watchSeverity, setWatchSeverity] = useState<WatchSeverity>("medium");
  const [watchNotes, setWatchNotes] = useState("");
  const [watchFirstNoted, setWatchFirstNoted] = useState(() => todayChicago());

  async function loadAsset() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAssetDetail(assetId);
      setAsset(data);
      setEditForm({
        name: data.name,
        category: data.category,
        room: data.room ?? "",
        manufacturer: data.manufacturer ?? "",
        model: data.model ?? "",
        serial: data.serial ?? "",
        install_date: data.install_date ?? "",
        manufacture_date: data.manufacture_date ?? "",
        expected_life_years: data.expected_life_years ? String(data.expected_life_years) : "",
        warranty_until: data.warranty_until ?? "",
        warranty_notes: data.warranty_notes ?? "",
        manual_url: data.manual_url ?? "",
        notes: data.notes ?? "",
        model_object_name: data.model_object_name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load asset");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAsset();
  }, [assetId]);

  async function handleSaveAsset(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const expectedLife = editForm.expected_life_years.trim()
        ? Number(editForm.expected_life_years.trim())
        : null;
      await patchAssetApi(assetId, {
        name: editForm.name,
        category: editForm.category,
        room: editForm.room || null,
        manufacturer: editForm.manufacturer || null,
        model: editForm.model || null,
        serial: editForm.serial || null,
        install_date: editForm.install_date || null,
        manufacture_date: editForm.manufacture_date || null,
        expected_life_years: expectedLife,
        warranty_until: editForm.warranty_until || null,
        warranty_notes: editForm.warranty_notes || null,
        manual_url: editForm.manual_url || null,
        notes: editForm.notes || null,
        model_object_name: editForm.model_object_name || assetId,
      });
      setEditingAsset(false);
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to update asset" });
    }
  }

  async function handleToggleArchive() {
    if (!asset) return;
    setBanner(null);
    try {
      await patchAssetApi(asset.id, { archived: !asset.archived });
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to update archive state" });
    }
  }

  async function handlePermanentDelete() {
    if (!asset || !asset.archived) return;
    const ok = window.confirm(
      `Permanently delete "${asset.name}"?\n\nThis will permanently delete ${asset.rules.length} rule(s), ${asset.history_total_count} service history entry(ies), and ${asset.watch_total_count} watch item(s). This cannot be undone.`
    );
    if (!ok) return;
    try {
      await deleteAssetApi(asset.id);
      navigate("/");
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to delete asset" });
    }
  }

  async function handleSaveBaseline(rule: ComputedRule) {
    setBanner(null);
    try {
      await patchRuleApi(rule.id, { baseline_date: baselineDateInput || null });
      setBaselineRuleId(null);
      setBaselineDateInput("");
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to set baseline" });
    }
  }

  async function handleCreateRule(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await createRuleApi(assetId, {
        title: newRuleTitle,
        category_key: newRuleKey,
        interval_months: Number(newRuleMonths),
        baseline_date: newRuleBaseline || null,
        notes: newRuleNotes || null,
      });
      setShowAddRule(false);
      setNewRuleTitle("");
      setNewRuleKey("");
      setNewRuleMonths("12");
      setNewRuleBaseline("");
      setNewRuleNotes("");
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to create rule" });
    }
  }

  async function handleSaveRuleEdit(ruleId: string, e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await patchRuleApi(ruleId, {
        title: editRuleTitle,
        category_key: editRuleKey,
        interval_months: Number(editRuleMonths),
        notes: editRuleNotes || null,
      });
      setEditingRuleId(null);
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to update rule" });
    }
  }

  async function handleDeleteRule(rule: ComputedRule) {
    if (!window.confirm(`Delete maintenance rule "${rule.title}"? Service history rows are kept.`)) return;
    setBanner(null);
    try {
      await deleteRuleApi(rule.id);
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to delete rule" });
    }
  }

  function openLogServiceForRule(rule?: ComputedRule) {
    setSvcTask(rule ? rule.title : "");
    setSvcCategoryKey(rule ? rule.category_key : "");
    setSvcDate(todayChicago());
    setSvcCostDollars("");
    setSvcProvider("");
    setSvcComments("");
    setShowServiceForm(true);
    setBanner(null);
  }

  async function handleLogService(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const cost_cents = parseDollarsToCents(svcCostDollars);
      const res = await createServiceApi(assetId, {
        task: svcTask,
        service_date: svcDate || undefined,
        category_key: svcCategoryKey.trim() || null,
        cost_cents,
        provider: svcProvider.trim() || null,
        comments: svcComments.trim() || null,
      });
      setShowServiceForm(false);
      if (res.warning) {
        setBanner({ kind: "warn", text: res.warning });
      }
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to log service" });
    }
  }

  async function handleDeleteService(entryId: string, task: string) {
    if (!window.confirm(`Delete service entry "${task}"?`)) return;
    setBanner(null);
    try {
      await deleteServiceApi(entryId);
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to delete service entry" });
    }
  }

  async function handleCreateWatch(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await createWatchApi(assetId, {
        title: watchTitle,
        severity: watchSeverity,
        notes: watchNotes || null,
        first_noted_date: watchFirstNoted || undefined,
      });
      setShowWatchForm(false);
      setWatchTitle("");
      setWatchNotes("");
      setWatchSeverity("medium");
      setWatchFirstNoted(todayChicago());
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to add watch item" });
    }
  }

  async function handleWatchStatus(watchId: string, nextStatus: "open" | "monitoring" | "resolved") {
    setBanner(null);
    try {
      await patchWatchApi(watchId, { status: nextStatus });
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to update watch item" });
    }
  }

  async function handleDeleteWatch(watchId: string, title: string) {
    if (!window.confirm(`Delete watch item "${title}"?`)) return;
    setBanner(null);
    try {
      await deleteWatchApi(watchId);
      await loadAsset();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Failed to delete watch item" });
    }
  }

  if (loading) return <p className="empty-state">Loading asset...</p>;
  if (error || !asset) {
    return (
      <div className="card stack-sm">
        <div className="alert alert-error">{error ?? "Asset not found"}</div>
        <button type="button" className="btn" onClick={() => navigate("/")}>
          ← Back to dashboard
        </button>
      </div>
    );
  }

  const ruleKeys = new Set(asset.rules.map((r) => r.category_key));
  const liveCategoryWarning =
    svcCategoryKey.trim().length > 0 && !ruleKeys.has(svcCategoryKey.trim())
      ? `Category "${svcCategoryKey.trim()}" does not match any maintenance rule on this asset — it will be saved as a free label and will not advance any rule.`
      : null;

  return (
    <div className="stack-lg">
      <div>
        <a
          href="/"
          className="back-link"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          ← All assets
        </a>
      </div>

      {banner && <div className={`alert alert-${banner.kind}`}>{banner.text}</div>}

      {/* Header + Facts */}
      <section className="card stack-md">
        <div className="detail-header">
          <div>
            <h1 className="detail-title">{asset.name}</h1>
            <div className="meta-chips">
              <span className="tag cap">{asset.category}</span>
              {asset.room && <span className="tag">{asset.room}</span>}
              {asset.archived && <span className="tag tag-warn">Archived</span>}
            </div>
          </div>
          {asset.show_status_badge && <StatusBadge status={asset.status} />}
        </div>

        <dl className="facts-grid">
          <div>
            <dt>Manufacturer</dt>
            <dd>{asset.manufacturer ?? "—"}</dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>{asset.model ?? "—"}</dd>
          </div>
          <div>
            <dt>Serial</dt>
            <dd>{asset.serial ?? "—"}</dd>
          </div>
          <div>
            <dt>Age</dt>
            <dd>{asset.age ? asset.age.label : "Unknown"}</dd>
          </div>
          {asset.age?.estimated_remaining_label && (
            <div>
              <dt>Expected life ({asset.expected_life_years} yrs)</dt>
              <dd>{asset.age.estimated_remaining_label}</dd>
            </div>
          )}
          {asset.warranty && (
            <div>
              <dt>Warranty</dt>
              <dd>
                {asset.warranty.label}
                {asset.warranty_notes ? ` — ${asset.warranty_notes}` : ""}
              </dd>
            </div>
          )}
          {!asset.warranty && asset.warranty_notes && (
            <div>
              <dt>Warranty notes</dt>
              <dd>{asset.warranty_notes}</dd>
            </div>
          )}
          {asset.manual_url && (
            <div>
              <dt>Manual / Link</dt>
              <dd>
                <a href={asset.manual_url} target="_blank" rel="noopener noreferrer">
                  Open link ↗
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>Asset ID</dt>
            <dd className="mono">{asset.id}</dd>
          </div>
          <div>
            <dt>Model object name</dt>
            <dd className="mono">{asset.model_object_name}</dd>
          </div>
        </dl>

        {asset.notes && (
          <div className="notes-box">
            <strong>Notes:</strong> {asset.notes}
          </div>
        )}

        <div className="actions-row">
          <a
            href={`/3d?asset=${encodeURIComponent(asset.id)}`}
            className="btn btn-primary"
            onClick={(e) => {
              e.preventDefault();
              navigate(`/3d?asset=${encodeURIComponent(asset.id)}`);
            }}
          >
            View in 3D
          </a>
          <button type="button" className="btn" onClick={() => setEditingAsset((v) => !v)}>
            {editingAsset ? "Close edit" : "Edit asset"}
          </button>
          <button type="button" className="btn" onClick={handleToggleArchive}>
            {asset.archived ? "Unarchive" : "Archive"}
          </button>
          {asset.archived && (
            <button type="button" className="btn btn-danger" onClick={handlePermanentDelete}>
              Delete permanently
            </button>
          )}
        </div>

        {editingAsset && (
          <form className="sub-panel stack-sm" onSubmit={handleSaveAsset}>
            <h3>Edit asset</h3>
            <div className="form-grid">
              <label className="field">
                <span>Asset ID (read-only)</span>
                <input type="text" value={asset.id} readOnly disabled />
              </label>
              <label className="field">
                <span>Name *</span>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Category *</span>
                <select
                  value={editForm.category}
                  onChange={(e) => setEditForm({ ...editForm, category: e.target.value as AssetCategory })}
                >
                  <option value="system">System</option>
                  <option value="appliance">Appliance</option>
                  <option value="smart">Smart device</option>
                  <option value="location">Location</option>
                </select>
              </label>
              <label className="field">
                <span>Room</span>
                <input
                  type="text"
                  value={editForm.room}
                  onChange={(e) => setEditForm({ ...editForm, room: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Manufacturer</span>
                <input
                  type="text"
                  value={editForm.manufacturer}
                  onChange={(e) => setEditForm({ ...editForm, manufacturer: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Model</span>
                <input
                  type="text"
                  value={editForm.model}
                  onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Serial</span>
                <input
                  type="text"
                  value={editForm.serial}
                  onChange={(e) => setEditForm({ ...editForm, serial: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Install date</span>
                <input
                  type="date"
                  value={editForm.install_date}
                  onChange={(e) => setEditForm({ ...editForm, install_date: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Manufacture date</span>
                <input
                  type="date"
                  value={editForm.manufacture_date}
                  onChange={(e) => setEditForm({ ...editForm, manufacture_date: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Expected life (years)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={editForm.expected_life_years}
                  onChange={(e) => setEditForm({ ...editForm, expected_life_years: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Warranty until</span>
                <input
                  type="date"
                  value={editForm.warranty_until}
                  onChange={(e) => setEditForm({ ...editForm, warranty_until: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Manual / receipt URL</span>
                <input
                  type="url"
                  placeholder="https://..."
                  value={editForm.manual_url}
                  onChange={(e) => setEditForm({ ...editForm, manual_url: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Model object name (future 3D name)</span>
                <input
                  type="text"
                  value={editForm.model_object_name}
                  onChange={(e) => setEditForm({ ...editForm, model_object_name: e.target.value })}
                />
                <small className="muted-sm">Does not rename the immutable asset ID.</small>
              </label>
            </div>
            <label className="field">
              <span>Warranty notes</span>
              <textarea
                rows={2}
                value={editForm.warranty_notes}
                onChange={(e) => setEditForm({ ...editForm, warranty_notes: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Notes</span>
              <textarea
                rows={3}
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
              />
            </label>
            <div className="actions-row">
              <button type="submit" className="btn btn-primary">
                Save changes
              </button>
              <button type="button" className="btn" onClick={() => setEditingAsset(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Maintenance Rules */}
      <section className="card stack-sm">
        <div className="section-header">
          <h2>Maintenance rules ({asset.rules.length})</h2>
          <button type="button" className="btn" onClick={() => setShowAddRule((v) => !v)}>
            {showAddRule ? "Cancel" : "+ Add rule"}
          </button>
        </div>

        {showAddRule && (
          <form className="sub-panel stack-sm" onSubmit={handleCreateRule}>
            <div className="form-grid">
              <label className="field">
                <span>Title *</span>
                <input
                  type="text"
                  required
                  value={newRuleTitle}
                  onChange={(e) => setNewRuleTitle(e.target.value)}
                  placeholder="e.g. Filter change"
                />
              </label>
              <label className="field">
                <span>Category key *</span>
                <input
                  type="text"
                  required
                  value={newRuleKey}
                  onChange={(e) => setNewRuleKey(e.target.value)}
                  placeholder="e.g. filter_change"
                />
              </label>
              <label className="field">
                <span>Interval (months) *</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={newRuleMonths}
                  onChange={(e) => setNewRuleMonths(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Baseline date (optional)</span>
                <input
                  type="date"
                  value={newRuleBaseline}
                  onChange={(e) => setNewRuleBaseline(e.target.value)}
                />
              </label>
            </div>
            <label className="field">
              <span>Notes</span>
              <input type="text" value={newRuleNotes} onChange={(e) => setNewRuleNotes(e.target.value)} />
            </label>
            <div className="actions-row">
              <button type="submit" className="btn btn-primary">
                Add rule
              </button>
            </div>
          </form>
        )}

        {asset.rules.length === 0 ? (
          <p className="empty-state">No maintenance rules yet. Tap "+ Add rule" to track a recurring task.</p>
        ) : (
          <ul className="list-reset divide-y">
            {asset.rules.map((rule) => (
              <li key={rule.id} className="item-block stack-xs">
                <div className="item-top">
                  <div>
                    <div className="row-title">{rule.title}</div>
                    <div className="row-sub">
                      Every {rule.interval_months} mo · <span className="mono">{rule.category_key}</span>
                    </div>
                  </div>
                  <StatusBadge status={rule.status} />
                </div>
                <div className="row-sub">
                  Last done: {rule.last_done ?? <strong>unknown — set a baseline</strong>}
                  {rule.next_due && (
                    <>
                      {" "}
                      · Next due: <strong>{rule.next_due}</strong> ({formatDaysRemaining(rule.days_remaining)})
                    </>
                  )}
                </div>
                {rule.notes && <div className="row-sub">{rule.notes}</div>}

                <div className="actions-row">
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => openLogServiceForRule(rule)}>
                    Log service
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setBaselineRuleId(baselineRuleId === rule.id ? null : rule.id);
                      setBaselineDateInput(rule.baseline_date ?? "");
                    }}
                  >
                    Set baseline
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setEditingRuleId(editingRuleId === rule.id ? null : rule.id);
                      setEditRuleTitle(rule.title);
                      setEditRuleKey(rule.category_key);
                      setEditRuleMonths(String(rule.interval_months));
                      setEditRuleNotes(rule.notes ?? "");
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" className="btn btn-sm btn-danger-outline" onClick={() => handleDeleteRule(rule)}>
                    Delete
                  </button>
                </div>

                {baselineRuleId === rule.id && (
                  <div className="sub-panel inline-form">
                    <label className="field">
                      <span>Baseline date (last done)</span>
                      <input
                        type="date"
                        value={baselineDateInput}
                        onChange={(e) => setBaselineDateInput(e.target.value)}
                      />
                    </label>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSaveBaseline(rule)}>
                      Save baseline
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setBaselineRuleId(null)}>
                      Cancel
                    </button>
                  </div>
                )}

                {editingRuleId === rule.id && (
                  <form className="sub-panel stack-sm" onSubmit={(e) => handleSaveRuleEdit(rule.id, e)}>
                    <div className="form-grid">
                      <label className="field">
                        <span>Title</span>
                        <input
                          type="text"
                          required
                          value={editRuleTitle}
                          onChange={(e) => setEditRuleTitle(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span>Category key</span>
                        <input
                          type="text"
                          required
                          value={editRuleKey}
                          onChange={(e) => setEditRuleKey(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span>Interval (months)</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          required
                          value={editRuleMonths}
                          onChange={(e) => setEditRuleMonths(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span>Notes</span>
                        <input
                          type="text"
                          value={editRuleNotes}
                          onChange={(e) => setEditRuleNotes(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="actions-row">
                      <button type="submit" className="btn btn-primary btn-sm">
                        Save rule
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setEditingRuleId(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Watch items */}
      <section className="card stack-sm">
        <div className="section-header">
          <h2>Watch items ({asset.watch_items.length})</h2>
          <button type="button" className="btn" onClick={() => setShowWatchForm((v) => !v)}>
            {showWatchForm ? "Cancel" : "+ Add watch item"}
          </button>
        </div>

        {showWatchForm && (
          <form className="sub-panel stack-sm" onSubmit={handleCreateWatch}>
            <div className="form-grid">
              <label className="field">
                <span>Title *</span>
                <input
                  type="text"
                  required
                  value={watchTitle}
                  onChange={(e) => setWatchTitle(e.target.value)}
                  placeholder="e.g. Slight drip near valve"
                />
              </label>
              <label className="field">
                <span>Severity</span>
                <select value={watchSeverity} onChange={(e) => setWatchSeverity(e.target.value as WatchSeverity)}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <label className="field">
                <span>First noted</span>
                <input
                  type="date"
                  value={watchFirstNoted}
                  onChange={(e) => setWatchFirstNoted(e.target.value)}
                />
              </label>
            </div>
            <label className="field">
              <span>Notes</span>
              <textarea rows={2} value={watchNotes} onChange={(e) => setWatchNotes(e.target.value)} />
            </label>
            <div className="actions-row">
              <button type="submit" className="btn btn-primary">
                Save watch item
              </button>
            </div>
          </form>
        )}

        {asset.watch_items.length === 0 ? (
          <p className="empty-state">No watch items for this asset. Tap "+ Add watch item" to note something to keep an eye on.</p>
        ) : (
          <ul className="list-reset divide-y">
            {asset.watch_items.map((w) => (
              <li key={w.id} className="item-block stack-xs">
                <div className="item-top">
                  <div className="row-title">{w.title}</div>
                  <div className="meta-chips">
                    <span className={`tag sev-${w.severity}`}>{w.severity}</span>
                    <span className={`tag status-${w.status}`}>{w.status}</span>
                  </div>
                </div>
                <div className="row-sub">
                  Noted {w.first_noted_date}
                  {w.resolved_date ? ` · Resolved ${w.resolved_date}` : ""}
                </div>
                {w.notes && <div className="row-sub">{w.notes}</div>}
                <div className="actions-row">
                  {w.status !== "resolved" ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => handleWatchStatus(w.id, "resolved")}
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleWatchStatus(w.id, w.status === "open" ? "monitoring" : "open")}
                      >
                        {w.status === "open" ? "Mark monitoring" : "Mark open"}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm" onClick={() => handleWatchStatus(w.id, "open")}>
                      Reopen
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    onClick={() => handleDeleteWatch(w.id, w.title)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Service history */}
      <section className="card stack-sm">
        <div className="section-header">
          <h2>Service history ({asset.history_total_count})</h2>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => (showServiceForm ? setShowServiceForm(false) : openLogServiceForRule())}
          >
            {showServiceForm ? "Cancel" : "+ Log service"}
          </button>
        </div>

        {showServiceForm && (
          <form className="sub-panel stack-sm" onSubmit={handleLogService}>
            <h3>Log service entry</h3>
            {liveCategoryWarning && <div className="alert alert-warn">{liveCategoryWarning}</div>}
            <div className="form-grid">
              <label className="field">
                <span>Task *</span>
                <input
                  type="text"
                  required
                  value={svcTask}
                  onChange={(e) => setSvcTask(e.target.value)}
                  placeholder="e.g. Flushed tank"
                />
              </label>
              <label className="field">
                <span>Service date *</span>
                <input type="date" required value={svcDate} onChange={(e) => setSvcDate(e.target.value)} />
              </label>
              <label className="field">
                <span>Category key (links to rule)</span>
                <input
                  type="text"
                  list="asset-rule-keys"
                  value={svcCategoryKey}
                  onChange={(e) => setSvcCategoryKey(e.target.value)}
                  placeholder="Optional"
                />
                <datalist id="asset-rule-keys">
                  {asset.rules.map((r) => (
                    <option key={r.id} value={r.category_key}>
                      {r.title}
                    </option>
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>Cost (USD)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={svcCostDollars}
                  onChange={(e) => setSvcCostDollars(e.target.value)}
                  placeholder="e.g. 125.00"
                />
              </label>
              <label className="field">
                <span>Provider</span>
                <input
                  type="text"
                  value={svcProvider}
                  onChange={(e) => setSvcProvider(e.target.value)}
                  placeholder="DIY or contractor name"
                />
              </label>
            </div>
            <label className="field">
              <span>Comments (parts, part numbers, observations)</span>
              <textarea rows={2} value={svcComments} onChange={(e) => setSvcComments(e.target.value)} />
            </label>
            <div className="actions-row">
              <button type="submit" className="btn btn-primary">
                Save service entry
              </button>
              <button type="button" className="btn" onClick={() => setShowServiceForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {asset.service_history.length === 0 ? (
          <p className="empty-state">No service history logged yet. Tap "+ Log service" to record work done.</p>
        ) : (
          <ul className="list-reset divide-y">
            {asset.service_history.map((h) => (
              <li key={h.id} className="item-block stack-xs">
                <div className="item-top">
                  <div>
                    <div className="row-title">{h.task}</div>
                    <div className="row-sub">
                      {h.service_date}
                      {h.provider ? ` · ${h.provider}` : ""}
                      {h.category_key ? (
                        <>
                          {" "}
                          · <span className="mono">{h.category_key}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="row-right">
                    <strong>{formatCents(h.cost_cents)}</strong>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-outline"
                      onClick={() => handleDeleteService(h.id, h.task)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {h.comments && <div className="row-sub">{h.comments}</div>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
