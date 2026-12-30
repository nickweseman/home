import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Box,
  Calendar,
  Check,
  ClipboardList,
  ExternalLink,
  Eye,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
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
import { ConfirmModal } from "../components/ConfirmModal";
import { DetailSkeleton, EmptyState, ErrorBanner } from "../components/Feedback";
import { CategoryTile } from "../components/Icons";
import { StatusBadge, formatDaysRemaining } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { diffDays, formatCents, parseDollarsToCents, todayChicago } from "../../shared/status";
import type { AssetCategory, AssetDetail, ComputedRule, WatchSeverity } from "../../shared/types";

interface AssetDetailPageProps {
  assetId: string;
  navigate: (to: string) => void;
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  variant: "danger" | "warn";
  action: () => Promise<void>;
}

function computeRuleProgressPercent(rule: ComputedRule, today: string): number | null {
  if (rule.status === "unknown" || !rule.last_done || !rule.next_due) {
    return null;
  }
  if (rule.status === "overdue") {
    return 100;
  }
  try {
    const totalDays = Math.max(1, diffDays(rule.next_due, rule.last_done));
    const elapsedDays = diffDays(today, rule.last_done);
    const ratio = elapsedDays / totalDays;
    return Math.max(4, Math.min(100, Math.round(ratio * 100)));
  } catch {
    return null;
  }
}

export function AssetDetailPage({ assetId, navigate }: AssetDetailPageProps) {
  const toast = useToast();
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "info" | "warn" | "error"; text: string } | null>(null);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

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

  const loadAsset = useCallback(async () => {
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
  }, [assetId]);

  useEffect(() => {
    void loadAsset();
  }, [loadAsset]);

  async function runConfirmedAction() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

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
      toast.success("Asset changes saved");
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update asset";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
    }
  }

  function requestToggleArchive() {
    if (!asset) return;
    if (!asset.archived) {
      setConfirmState({
        title: `Archive "${asset.name}"?`,
        description:
          "Archived assets are hidden from the main dashboard and summary counts. History and rules are preserved, and you can unarchive anytime.",
        confirmLabel: "Archive asset",
        variant: "warn",
        action: async () => {
          try {
            await patchAssetApi(asset.id, { archived: true });
            toast.success(`Archived "${asset.name}"`);
            await loadAsset();
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to archive asset";
            setBanner({ kind: "error", text: msg });
            toast.error(msg);
          }
        },
      });
    } else {
      void (async () => {
        try {
          await patchAssetApi(asset.id, { archived: false });
          toast.success(`Restored "${asset.name}"`);
          await loadAsset();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to unarchive asset";
          setBanner({ kind: "error", text: msg });
          toast.error(msg);
        }
      })();
    }
  }

  function requestPermanentDelete() {
    if (!asset || !asset.archived) return;
    setConfirmState({
      title: `Permanently delete "${asset.name}"?`,
      description: `This will permanently delete ${asset.rules.length} rule(s), ${asset.history_total_count} service history entry(ies), and ${asset.watch_total_count} watch item(s). This cannot be undone.`,
      confirmLabel: "Delete permanently",
      variant: "danger",
      action: async () => {
        try {
          await deleteAssetApi(asset.id);
          toast.success(`Deleted "${asset.name}"`);
          navigate("/");
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to delete asset";
          setBanner({ kind: "error", text: msg });
          toast.error(msg);
        }
      },
    });
  }

  async function handleSaveBaseline(rule: ComputedRule) {
    setBanner(null);
    try {
      await patchRuleApi(rule.id, { baseline_date: baselineDateInput || null });
      setBaselineRuleId(null);
      setBaselineDateInput("");
      toast.success(baselineDateInput ? `Baseline set for "${rule.title}"` : `Baseline cleared for "${rule.title}"`);
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to set baseline";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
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
      toast.success("Maintenance rule added");
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create rule";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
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
      toast.success("Maintenance rule updated");
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update rule";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
    }
  }

  function requestDeleteRule(rule: ComputedRule) {
    setConfirmState({
      title: `Delete rule "${rule.title}"?`,
      description: "Service history rows are preserved, but this recurring schedule will be removed.",
      confirmLabel: "Delete rule",
      variant: "danger",
      action: async () => {
        try {
          await deleteRuleApi(rule.id);
          toast.success(`Deleted rule "${rule.title}"`);
          await loadAsset();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to delete rule";
          setBanner({ kind: "error", text: msg });
          toast.error(msg);
        }
      },
    });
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
        toast.warn("Service logged (category did not match a rule)");
      } else {
        toast.success(`Logged "${svcTask}"`);
      }
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to log service";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
    }
  }

  function requestDeleteService(entryId: string, task: string) {
    setConfirmState({
      title: `Delete service entry "${task}"?`,
      description: "This removes the service history record and recalculates any matching maintenance rule.",
      confirmLabel: "Delete entry",
      variant: "danger",
      action: async () => {
        try {
          await deleteServiceApi(entryId);
          toast.success(`Deleted "${task}"`);
          await loadAsset();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to delete service entry";
          setBanner({ kind: "error", text: msg });
          toast.error(msg);
        }
      },
    });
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
      toast.success("Watch item added");
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add watch item";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
    }
  }

  async function handleWatchStatus(watchId: string, title: string, nextStatus: "open" | "monitoring" | "resolved") {
    setBanner(null);
    try {
      await patchWatchApi(watchId, { status: nextStatus });
      const verb =
        nextStatus === "resolved" ? "Resolved" : nextStatus === "monitoring" ? "Marked monitoring" : "Reopened";
      toast.success(`${verb} "${title}"`);
      await loadAsset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update watch item";
      setBanner({ kind: "error", text: msg });
      toast.error(msg);
    }
  }

  function requestDeleteWatch(watchId: string, title: string) {
    setConfirmState({
      title: `Delete watch item "${title}"?`,
      description: "This watch item will be permanently removed.",
      confirmLabel: "Delete watch item",
      variant: "danger",
      action: async () => {
        try {
          await deleteWatchApi(watchId);
          toast.success(`Deleted "${title}"`);
          await loadAsset();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to delete watch item";
          setBanner({ kind: "error", text: msg });
          toast.error(msg);
        }
      },
    });
  }

  if (loading && !asset) return <DetailSkeleton />;
  if (error || !asset) {
    return (
      <div className="stack-md">
        <ErrorBanner message={error ?? "Asset not found"} onRetry={() => void loadAsset()} />
        <div>
          <button type="button" className="btn" onClick={() => navigate("/")}>
            <ArrowLeft size={16} aria-hidden="true" />
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  const today = todayChicago();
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
          <ArrowLeft size={16} aria-hidden="true" />
          All assets
        </a>
      </div>

      {banner && <div className={`alert alert-${banner.kind}`}>{banner.text}</div>}

      {/* Hero Header + Facts Grid */}
      <section className="card stack-md">
        <div className="hero-header">
          <div className="hero-identity">
            <CategoryTile category={asset.category} size="lg" />
            <div className="stack-xs">
              <div className="hero-title-row">
                <h1>{asset.name}</h1>
                {asset.show_status_badge && <StatusBadge status={asset.status} />}
              </div>
              <div className="meta-chips">
                <span className="tag cap">{asset.category}</span>
                {asset.room && <span className="tag">{asset.room}</span>}
                {asset.archived && <span className="tag tag-warn">Archived</span>}
              </div>
            </div>
          </div>

          <div className="actions-row">
            <a
              href={`/3d?asset=${encodeURIComponent(asset.id)}`}
              className="btn btn-primary"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/3d?asset=${encodeURIComponent(asset.id)}`);
              }}
            >
              <Box size={16} aria-hidden="true" />
              View in 3D
            </a>
            <a
              href={`/labels?asset=${encodeURIComponent(asset.id)}`}
              className="btn"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/labels?asset=${encodeURIComponent(asset.id)}`);
              }}
            >
              <QrCode size={15} aria-hidden="true" />
              Print label
            </a>
            <button type="button" className="btn" onClick={() => setEditingAsset((v) => !v)}>
              {editingAsset ? (
                <>
                  <X size={16} aria-hidden="true" />
                  Close edit
                </>
              ) : (
                <>
                  <Pencil size={15} aria-hidden="true" />
                  Edit
                </>
              )}
            </button>
            <button type="button" className="btn" onClick={requestToggleArchive}>
              {asset.archived ? (
                <>
                  <ArchiveRestore size={15} aria-hidden="true" />
                  Unarchive
                </>
              ) : (
                <>
                  <Archive size={15} aria-hidden="true" />
                  Archive
                </>
              )}
            </button>
            {asset.archived && (
              <button type="button" className="btn btn-danger" onClick={requestPermanentDelete}>
                <Trash2 size={15} aria-hidden="true" />
                Delete permanently
              </button>
            )}
          </div>
        </div>

        <dl className="facts-grid">
          <div className="fact-cell">
            <dt>Manufacturer</dt>
            <dd>{asset.manufacturer ?? "—"}</dd>
          </div>
          <div className="fact-cell">
            <dt>Model</dt>
            <dd>{asset.model ?? "—"}</dd>
          </div>
          <div className="fact-cell">
            <dt>Serial</dt>
            <dd className={asset.serial ? "mono" : undefined}>{asset.serial ?? "—"}</dd>
          </div>
          <div className="fact-cell">
            <dt>Age</dt>
            <dd className="tabular">{asset.age ? asset.age.label : "Unknown"}</dd>
          </div>
          {asset.age?.estimated_remaining_label && (
            <div className="fact-cell">
              <dt>Expected life ({asset.expected_life_years} yrs)</dt>
              <dd className="tabular">{asset.age.estimated_remaining_label}</dd>
            </div>
          )}
          {asset.warranty && (
            <div className="fact-cell">
              <dt>
                <ShieldCheck size={13} aria-hidden="true" />
                Warranty
              </dt>
              <dd className="tabular">
                {asset.warranty.label}
                {asset.warranty_notes ? ` — ${asset.warranty_notes}` : ""}
              </dd>
            </div>
          )}
          {!asset.warranty && asset.warranty_notes && (
            <div className="fact-cell">
              <dt>
                <ShieldCheck size={13} aria-hidden="true" />
                Warranty notes
              </dt>
              <dd>{asset.warranty_notes}</dd>
            </div>
          )}
          {asset.manual_url && (
            <div className="fact-cell">
              <dt>Manual / Link</dt>
              <dd>
                <a href={asset.manual_url} target="_blank" rel="noopener noreferrer" className="section-title-group">
                  Open link
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </dd>
            </div>
          )}
          <div className="fact-cell">
            <dt>Asset ID</dt>
            <dd className="mono">{asset.id}</dd>
          </div>
          <div className="fact-cell">
            <dt>3D Object Name</dt>
            <dd className="mono">{asset.model_object_name}</dd>
          </div>
        </dl>

        {asset.notes && (
          <div className="notes-box">
            <strong>Notes:</strong> {asset.notes}
          </div>
        )}

        {editingAsset && (
          <form className="sub-panel stack-md" onSubmit={handleSaveAsset}>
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
                <span>Model object name</span>
                <input
                  type="text"
                  value={editForm.model_object_name}
                  onChange={(e) => setEditForm({ ...editForm, model_object_name: e.target.value })}
                />
                <span className="field-help">Matches the Blender 3D mesh name without changing the immutable ID.</span>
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

      {/* Maintenance Rules with Interval Progress Bars */}
      <section className="card stack-md">
        <div className="section-header">
          <div className="section-title-group">
            <h2>Maintenance rules</h2>
            <span className="count-pill">{asset.rules.length}</span>
          </div>
          <button type="button" className="btn" onClick={() => setShowAddRule((v) => !v)}>
            {showAddRule ? (
              <>
                <X size={16} aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus size={16} aria-hidden="true" />
                Add rule
              </>
            )}
          </button>
        </div>

        {showAddRule && (
          <form className="sub-panel stack-md" onSubmit={handleCreateRule}>
            <h3>New maintenance rule</h3>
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
                <span className="field-help">Used to link logged service entries to this rule.</span>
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
              <button type="button" className="btn" onClick={() => setShowAddRule(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {asset.rules.length === 0 ? (
          <EmptyState
            icon={<Wrench size={22} />}
            title="No maintenance rules"
            description="Add a recurring maintenance rule to track intervals and upcoming due dates."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setShowAddRule(true)}>
                <Plus size={16} aria-hidden="true" />
                Add rule
              </button>
            }
          />
        ) : (
          <div className="rule-grid">
            {asset.rules.map((rule) => {
              const progressPct = computeRuleProgressPercent(rule, today);
              return (
                <article key={rule.id} className="rule-card" data-rule-status={rule.status}>
                  <div className="rule-card-top">
                    <div>
                      <div className="row-title">{rule.title}</div>
                      <div className="row-sub tabular">
                        Every {rule.interval_months} mo · <span className="mono">{rule.category_key}</span>
                      </div>
                    </div>
                    <StatusBadge status={rule.status} />
                  </div>

                  {/* Interval Progress Bar */}
                  <div className="rule-progress-wrap">
                    <div
                      className="rule-progress-track"
                      role="progressbar"
                      aria-label={`${rule.title} interval progress`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPct ?? 0}
                      aria-valuetext={
                        progressPct === null
                          ? "Unknown — no baseline set"
                          : `${progressPct}% elapsed (${formatDaysRemaining(rule.days_remaining)})`
                      }
                    >
                      <div
                        className={`rule-progress-fill fill-${rule.status}`}
                        style={{ width: progressPct === null ? "0%" : `${progressPct}%` }}
                      />
                    </div>

                    {progressPct === null ? (
                      <div className="rule-baseline-cta">
                        <span>Last done unknown — set a baseline date to start tracking.</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setBaselineRuleId(baselineRuleId === rule.id ? null : rule.id);
                            setBaselineDateInput(rule.baseline_date ?? "");
                          }}
                        >
                          Set a baseline
                        </button>
                      </div>
                    ) : (
                      <div className="rule-progress-meta">
                        <span>Last done {rule.last_done}</span>
                        <span className="rule-progress-due">
                          Due {rule.next_due} ({formatDaysRemaining(rule.days_remaining)})
                        </span>
                      </div>
                    )}
                  </div>

                  {rule.notes && <div className="row-sub">{rule.notes}</div>}

                  <div className="actions-row">
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => openLogServiceForRule(rule)}>
                      <Wrench size={14} aria-hidden="true" />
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
                      <Calendar size={14} aria-hidden="true" />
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
                      <Pencil size={13} aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-outline"
                      onClick={() => requestDeleteRule(rule)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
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
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleSaveBaseline(rule)}
                      >
                        Save baseline
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setBaselineRuleId(null)}>
                        Cancel
                      </button>
                    </div>
                  )}

                  {editingRuleId === rule.id && (
                    <form className="sub-panel stack-sm" onSubmit={(e) => void handleSaveRuleEdit(rule.id, e)}>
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
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Watch Items Timeline */}
      <section className="card stack-md">
        <div className="section-header">
          <div className="section-title-group">
            <h2>Watch items</h2>
            <span className="count-pill">{asset.watch_items.length}</span>
          </div>
          <button type="button" className="btn" onClick={() => setShowWatchForm((v) => !v)}>
            {showWatchForm ? (
              <>
                <X size={16} aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus size={16} aria-hidden="true" />
                Add watch item
              </>
            )}
          </button>
        </div>

        {showWatchForm && (
          <form className="sub-panel stack-md" onSubmit={handleCreateWatch}>
            <h3>New watch item</h3>
            <div className="form-grid form-grid-3">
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
              <button type="button" className="btn" onClick={() => setShowWatchForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {asset.watch_items.length === 0 ? (
          <EmptyState
            icon={<Eye size={22} />}
            title="No watch items"
            description="Note early signs of wear, strange noises, or minor leaks to keep an eye on."
            action={
              <button type="button" className="btn" onClick={() => setShowWatchForm(true)}>
                <Plus size={16} aria-hidden="true" />
                Add watch item
              </button>
            }
          />
        ) : (
          <ul className="timeline">
            {asset.watch_items.map((w) => (
              <li key={w.id} className="timeline-item">
                <span
                  className={`timeline-dot ${
                    w.status === "resolved" ? "timeline-dot-resolved" : `timeline-dot-sev-${w.severity}`
                  }`}
                  aria-hidden="true"
                />
                <div className="timeline-card">
                  <div className="item-top">
                    <div className="stack-xs">
                      <span className="timeline-date">
                        <Calendar size={12} aria-hidden="true" />
                        Noted {w.first_noted_date}
                        {w.resolved_date ? ` · Resolved ${w.resolved_date}` : ""}
                      </span>
                      <div className="row-title">{w.title}</div>
                    </div>
                    <div className="meta-chips">
                      <span className={`tag sev-${w.severity}`}>{w.severity}</span>
                      <span className={`tag status-${w.status}`}>{w.status}</span>
                    </div>
                  </div>
                  {w.notes && <div className="row-sub">{w.notes}</div>}
                  <div className="actions-row">
                    {w.status !== "resolved" ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => void handleWatchStatus(w.id, w.title, "resolved")}
                        >
                          <Check size={14} aria-hidden="true" />
                          Resolve
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            void handleWatchStatus(w.id, w.title, w.status === "open" ? "monitoring" : "open")
                          }
                        >
                          {w.status === "open" ? "Mark monitoring" : "Mark open"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleWatchStatus(w.id, w.title, "open")}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        Reopen
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-outline"
                      onClick={() => requestDeleteWatch(w.id, w.title)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Service History Timeline */}
      <section className="card stack-md">
        <div className="section-header">
          <div className="section-title-group">
            <h2>Service history</h2>
            <span className="count-pill">{asset.history_total_count}</span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => (showServiceForm ? setShowServiceForm(false) : openLogServiceForRule())}
          >
            {showServiceForm ? (
              <>
                <X size={16} aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus size={16} aria-hidden="true" />
                Log service
              </>
            )}
          </button>
        </div>

        {showServiceForm && (
          <form className="sub-panel stack-md" onSubmit={handleLogService}>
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
                <span>Category key</span>
                <input
                  type="text"
                  list="asset-rule-keys"
                  value={svcCategoryKey}
                  onChange={(e) => setSvcCategoryKey(e.target.value)}
                  placeholder="Optional"
                />
                <span className="field-help">Matches a rule key to automatically advance its due date.</span>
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
              <span>Comments</span>
              <textarea
                rows={2}
                value={svcComments}
                onChange={(e) => setSvcComments(e.target.value)}
                placeholder="Parts used, part numbers, observations..."
              />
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
          <EmptyState
            icon={<ClipboardList size={22} />}
            title="No service history logged"
            description="Record completed maintenance, repairs, parts, and costs for this asset."
            action={
              <button type="button" className="btn btn-primary" onClick={() => openLogServiceForRule()}>
                <Plus size={16} aria-hidden="true" />
                Log service
              </button>
            }
          />
        ) : (
          <ul className="timeline">
            {asset.service_history.map((h) => (
              <li key={h.id} className="timeline-item">
                <span className="timeline-dot" aria-hidden="true" />
                <div className="timeline-card">
                  <div className="item-top">
                    <div className="stack-xs">
                      <span className="timeline-date">
                        <Calendar size={12} aria-hidden="true" />
                        {h.service_date}
                        {h.provider ? ` · ${h.provider}` : ""}
                        {h.category_key ? ` · ${h.category_key}` : ""}
                      </span>
                      <div className="row-title">{h.task}</div>
                    </div>
                    <div className="row-right">
                      <span className="money">{formatCents(h.cost_cents)}</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-outline"
                        onClick={() => requestDeleteService(h.id, h.task)}
                        aria-label={`Delete service entry ${h.task}`}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </div>
                  {h.comments && <div className="row-sub">{h.comments}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel ?? "Confirm"}
        variant={confirmState?.variant ?? "danger"}
        busy={confirmBusy}
        onConfirm={() => void runConfirmedAction()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
