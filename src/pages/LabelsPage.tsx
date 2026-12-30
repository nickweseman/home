import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, CheckSquare, Info, Printer, QrCode, Search, Square } from "lucide-react";
import QRCode from "qrcode";
import { fetchAssets } from "../api";
import { EmptyState, ErrorBanner } from "../components/Feedback";
import { StatusBadge } from "../components/StatusBadge";
import {
  LABEL_PRESETS,
  MAX_COPIES,
  MIN_COPIES,
  buildAssetLabelUrl,
  buildAssetShortUrl,
  buildPageStyleCss,
  clampCopies,
  getLabelPreset,
  paginateLabels,
  type LabelPreset,
  type LabelPresetId,
} from "../lib/labels";
import type { AssetListItem } from "../../shared/types";

interface LabelsPageProps {
  navigate: (to: string) => void;
}

const SHEET_CSS_PX_PER_IN = 96;

function readRequestedAssetId(): string | null {
  const sp = new URLSearchParams(window.location.search);
  const raw = sp.get("asset");
  return raw && raw.trim() ? raw.trim() : null;
}

function LabelCard({
  asset,
  preset,
  qrDataUrl,
}: {
  asset: AssetListItem;
  preset: LabelPreset;
  qrDataUrl: string | undefined;
}) {
  const shortUrl = buildAssetShortUrl(asset.id);
  const isSquare = preset.layout === "square";
  const isLarge = preset.id === "avery-5163";

  return (
    <div
      className={`label-cell ${isSquare ? "label-cell-square" : "label-cell-horizontal"} ${
        isLarge ? "label-cell-large" : ""
      } ${preset.cutLines ? "label-cell-cut" : ""}`}
      data-asset-id={asset.id}
    >
      <div className="label-qr-box">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`QR code for ${asset.name}`}
            className="label-qr-img"
          />
        ) : (
          <div className="label-qr-placeholder" aria-hidden="true" />
        )}
      </div>
      <div className="label-meta">
        <div className="label-name">{asset.name}</div>
        {asset.room && <div className="label-room">{asset.room}</div>}
        <div className="label-url">{shortUrl}</div>
      </div>
    </div>
  );
}

function LabelSheetPreview({
  sheetAssets,
  sheetIndex,
  totalSheets,
  preset,
  qrMap,
  previewScale,
}: {
  sheetAssets: AssetListItem[];
  sheetIndex: number;
  totalSheets: number;
  preset: LabelPreset;
  qrMap: Record<string, string>;
  previewScale: number;
}) {
  const sheetStyle = {
    "--sheet-w": `${preset.pageWidthIn}in`,
    "--sheet-h": `${preset.pageHeightIn}in`,
    "--margin-top": `${preset.marginTopIn}in`,
    "--margin-right": `${preset.marginRightIn}in`,
    "--margin-bottom": `${preset.marginBottomIn}in`,
    "--margin-left": `${preset.marginLeftIn}in`,
    "--cols": String(preset.columns),
    "--label-w": `${preset.labelWidthIn}in`,
    "--label-h": `${preset.labelHeightIn}in`,
    "--gap-x": `${preset.gapXIn}in`,
    "--gap-y": `${preset.gapYIn}in`,
    "--qr-size": `${preset.qrSizeIn}in`,
    "--preview-scale": String(previewScale),
  } as CSSProperties;

  const frameStyle = {
    "--preview-frame-w": `${Math.round(preset.pageWidthIn * SHEET_CSS_PX_PER_IN * previewScale)}px`,
    "--preview-frame-h": `${Math.round(preset.pageHeightIn * SHEET_CSS_PX_PER_IN * previewScale)}px`,
  } as CSSProperties;

  return (
    <div className="label-sheet-block">
      <div className="label-sheet-caption no-print">
        <span>
          Sheet {sheetIndex + 1} of {totalSheets}
        </span>
        <span className="muted-sm tabular">
          {sheetAssets.length} / {preset.labelsPerSheet} labels
        </span>
      </div>
      <div className="label-sheet-preview-frame" style={frameStyle}>
        <section
          className={`label-sheet ${preset.cutLines ? "label-sheet-cut" : ""}`}
          style={sheetStyle}
          aria-label={`Label sheet ${sheetIndex + 1} of ${totalSheets}`}
          data-preset={preset.id}
        >
          <div className="label-grid">
            {sheetAssets.map((asset, idx) => (
              <LabelCard
                key={`${asset.id}-${sheetIndex}-${idx}`}
                asset={asset}
                preset={preset}
                qrDataUrl={qrMap[asset.id]}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function LabelsPage({ navigate }: LabelsPageProps) {
  const requestedAssetId = useMemo(() => readRequestedAssetId(), []);

  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [presetId, setPresetId] = useState<LabelPresetId>("avery-5160");
  const [copiesInput, setCopiesInput] = useState("1");
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [previewScale, setPreviewScale] = useState(0.7);

  const initializedSelectionRef = useRef(false);
  const checkedArchivedForParamRef = useRef(false);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  const preset = useMemo(() => getLabelPreset(presetId), [presetId]);
  const copies = useMemo(() => clampCopies(Number(copiesInput || "1")), [copiesInput]);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAssets({ include_archived: includeArchived });

      if (
        requestedAssetId &&
        !includeArchived &&
        !checkedArchivedForParamRef.current &&
        !list.some((a) => a.id === requestedAssetId)
      ) {
        checkedArchivedForParamRef.current = true;
        setIncludeArchived(true);
        return;
      }

      setAssets(list);

      if (!initializedSelectionRef.current) {
        initializedSelectionRef.current = true;
        if (requestedAssetId) {
          const match = list.find((a) => a.id === requestedAssetId);
          setSelectedIds(match ? new Set([match.id]) : new Set());
        } else {
          setSelectedIds(new Set(list.filter((a) => !a.archived).map((a) => a.id)));
        }
      } else {
        const validIds = new Set(list.map((a) => a.id));
        setSelectedIds((prev) => {
          const next = new Set<string>();
          for (const id of prev) {
            if (validIds.has(id)) next.add(id);
          }
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load assets");
    } finally {
      setLoading(false);
    }
  }, [includeArchived, requestedAssetId]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  // Measure preview column width so the 8.5"x11" sheet scales cleanly on both desktop and mobile
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el) return;

    const updateScale = () => {
      const available = el.clientWidth;
      if (available <= 0) return;
      const sheetPx = preset.pageWidthIn * SHEET_CSS_PX_PER_IN;
      const next = Math.min(0.82, Math.max(0.28, (available - 4) / sheetPx));
      setPreviewScale(Number(next.toFixed(4)));
    };

    updateScale();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [preset.pageWidthIn]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter((a) => {
      const hay = `${a.name} ${a.room ?? ""} ${a.id} ${a.category}`.toLowerCase();
      return hay.includes(q);
    });
  }, [assets, search]);

  const selectedAssets = useMemo(
    () => assets.filter((a) => selectedIds.has(a.id)),
    [assets, selectedIds]
  );

  // Generate crisp SVG QR data URLs client-side for selected assets (cached by asset.id)
  useEffect(() => {
    const missing = selectedAssets.filter((a) => !qrMap[a.id]);
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        missing.map(async (asset) => {
          const url = buildAssetLabelUrl(asset.id);
          const svg = await QRCode.toString(url, {
            type: "svg",
            margin: 4,
            errorCorrectionLevel: "M",
            color: {
              dark: "#000000",
              light: "#ffffff",
            },
          });
          return [asset.id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`] as const;
        })
      );
      if (cancelled) return;
      setQrMap((prev) => {
        const next = { ...prev };
        for (const [id, dataUrl] of entries) {
          next[id] = dataUrl;
        }
        return next;
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedAssets, qrMap]);

  const sheets = useMemo(
    () => paginateLabels(selectedAssets, copies, preset),
    [selectedAssets, copies, preset]
  );

  const totalLabels = selectedAssets.length * copies;
  const pageStyleCss = useMemo(() => buildPageStyleCss(preset), [preset]);

  function toggleAsset(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSelectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const a of filteredAssets) {
        next.add(a.id);
      }
      return next;
    });
  }

  function handleSelectNone() {
    setSelectedIds(new Set());
  }

  function handleCopiesChange(raw: string) {
    if (raw === "") {
      setCopiesInput("");
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    setCopiesInput(String(clampCopies(parsed)));
  }

  function handleCopiesBlur() {
    if (copiesInput === "") {
      setCopiesInput(String(MIN_COPIES));
    } else {
      setCopiesInput(String(clampCopies(Number(copiesInput))));
    }
  }

  return (
    <div className="labels-page stack-lg">
      <style>{pageStyleCss}</style>

      <div className="no-print stack-md">
        <div>
          <a
            href={requestedAssetId ? `/assets/${encodeURIComponent(requestedAssetId)}` : "/export"}
            className="back-link"
            onClick={(e) => {
              e.preventDefault();
              navigate(requestedAssetId ? `/assets/${encodeURIComponent(requestedAssetId)}` : "/export");
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {requestedAssetId ? "Back to asset" : "Back to Export & Backup"}
          </a>
        </div>

        <div className="page-header">
          <div>
            <h1>Print QR Labels</h1>
            <p className="page-subtitle">
              Generate printable black-on-white QR stickers pointing to{" "}
              <span className="mono">home.nickweseman.com/assets/&lt;id&gt;</span>.
            </p>
          </div>
          <div className="actions-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={totalLabels === 0}
              onClick={() => window.print()}
            >
              <Printer size={16} aria-hidden="true" />
              Print {totalLabels > 0 ? `(${totalLabels})` : "labels"}
            </button>
          </div>
        </div>

        <p className="labels-print-hint">
          <Info size={15} aria-hidden="true" />
          <span>
            Print one test sheet on plain paper and hold it over the label sheet to check alignment before printing on
            labels; disable browser &ldquo;fit to page&rdquo; scaling (100% / Actual size).
          </span>
        </p>

        {error && <ErrorBanner message={error} onRetry={() => void loadAssets()} />}
      </div>

      <div className="labels-workspace">
        {/* Controls & Asset Picker (hidden when printing) */}
        <aside className="labels-controls no-print stack-md" aria-label="Label sheet options">
          <section className="card stack-md">
            <div className="section-header">
              <h2>Sheet preset</h2>
              <span className="tag">US Letter</span>
            </div>
            <div className="preset-list" role="radiogroup" aria-label="Label sheet preset">
              {LABEL_PRESETS.map((p) => {
                const active = p.id === preset.id;
                return (
                  <label
                    key={p.id}
                    className={`preset-option ${active ? "preset-option-active" : ""}`}
                  >
                    <input
                      type="radio"
                      name="label-preset"
                      value={p.id}
                      checked={active}
                      onChange={() => setPresetId(p.id)}
                    />
                    <span className="preset-option-text">
                      <strong>{p.name}</strong>
                      <span className="muted-sm">{p.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="labels-copies-row">
              <label className="field labels-copies-field">
                <span>Copies per asset</span>
                <input
                  type="number"
                  min={MIN_COPIES}
                  max={MAX_COPIES}
                  step={1}
                  inputMode="numeric"
                  value={copiesInput}
                  onChange={(e) => handleCopiesChange(e.target.value)}
                  onBlur={handleCopiesBlur}
                />
              </label>
              <div className="labels-count-summary" aria-live="polite">
                <span className="labels-count-big tabular">{totalLabels}</span>
                <span className="muted-sm tabular">
                  {totalLabels === 1 ? "label" : "labels"} · {sheets.length}{" "}
                  {sheets.length === 1 ? "sheet" : "sheets"}
                </span>
              </div>
            </div>
          </section>

          <section className="card stack-sm">
            <div className="section-header">
              <div className="section-title-group">
                <h2>Assets</h2>
                <span className="count-pill tabular">
                  {selectedAssets.length} / {assets.length}
                </span>
              </div>
              <div className="labels-picker-actions">
                <button type="button" className="btn btn-sm" onClick={handleSelectAllVisible}>
                  <CheckSquare size={14} aria-hidden="true" />
                  Select all
                </button>
                <button type="button" className="btn btn-sm" onClick={handleSelectNone}>
                  <Square size={14} aria-hidden="true" />
                  Select none
                </button>
              </div>
            </div>

            <div className="search-wrap">
              <Search size={15} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                placeholder="Filter assets by name or room..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filter assets"
              />
            </div>

            <label className="labels-archived-toggle">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />
              <span>Include archived assets</span>
            </label>

            {loading && assets.length === 0 ? (
              <div className="stack-xs" aria-busy="true">
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-line" />
              </div>
            ) : filteredAssets.length === 0 ? (
              <p className="muted-sm">No assets match that filter.</p>
            ) : (
              <ul className="labels-asset-list" aria-label="Assets to print">
                {filteredAssets.map((asset) => {
                  const checked = selectedIds.has(asset.id);
                  return (
                    <li key={asset.id}>
                      <label className={`labels-asset-row ${checked ? "labels-asset-row-selected" : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAsset(asset.id)}
                        />
                        <span className="labels-asset-info">
                          <span className="labels-asset-name">{asset.name}</span>
                          {asset.room && <span className="labels-asset-room">{asset.room}</span>}
                        </span>
                        <span className="labels-asset-badge">
                          {asset.archived ? (
                            <span className="tag tag-warn">Archived</span>
                          ) : asset.show_status_badge ? (
                            <StatusBadge status={asset.status} />
                          ) : (
                            <span className="tag cap">{asset.category}</span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>

        {/* Sheet Preview (and the ONLY content printed) */}
        <div className="labels-preview-col" ref={previewContainerRef}>
          {sheets.length === 0 ? (
            <div className="no-print">
              <EmptyState
                icon={<QrCode size={24} aria-hidden="true" />}
                title="No labels selected"
                description="Select one or more assets from the list to preview and print QR stickers."
                action={
                  assets.length > 0 ? (
                    <button type="button" className="btn btn-primary" onClick={handleSelectAllVisible}>
                      Select all assets
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="labels-sheets-stack">
              {sheets.map((sheetAssets, idx) => (
                <LabelSheetPreview
                  key={`${preset.id}-${idx}`}
                  sheetAssets={sheetAssets}
                  sheetIndex={idx}
                  totalSheets={sheets.length}
                  preset={preset}
                  qrMap={qrMap}
                  previewScale={previewScale}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
