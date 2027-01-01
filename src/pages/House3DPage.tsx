import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AlertTriangle, ArrowLeft, Clock3, Eye, Footprints, History as HistoryIcon, Home, Layers, Moon, Pause, Pencil, Play, Search,
  Siren, SkipForward, Sun, X,
} from "lucide-react";
import * as THREE from "three";
import { ApiClientError, deleteHouseLayout, fetchAssets, fetchHistory, fetchHouseLayout, patchAssetApi, putHouseLayout } from "../api";
import { Asset3DPanel } from "../components/Asset3DPanel";
import { ConfirmModal } from "../components/ConfirmModal";
import { ErrorBanner } from "../components/Feedback";
import { StatusBadge, formatRelativeDueDate } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { todayChicago } from "../../shared/status";
import type { AssetListItem, HistoryListItem } from "../../shared/types";
import { defaultHouseConfig, parseHouseConfig } from "../house3d/config";
import type { HouseConfig, InstancePlacement, Side } from "../house3d/config";
import { HouseScene } from "../house3d/engine/HouseScene";
import type { AssetLook, BlindsMode, SceneCallbacks, ViewMode } from "../house3d/engine/HouseScene";
import type { SceneLabel } from "../house3d/engine/labels";
import { getSpace, matchRoom, nudgeRoomWall, spaceAt } from "../house3d/layout";
import { placementFromDrop, resolvePlacements, specFor } from "../house3d/placement";
import { clearDeviceLayout, loadDeviceLayout } from "../house3d/storage";
import { EditPanel } from "../house3d/ui/EditPanel";
import { Joystick } from "../house3d/ui/Joystick";
import {
  ageVisual, attentionItems, dayOfYear, formatHour, lowSunHour, matchesQuery, heatScore, rampColor, statusVisual, timelineDates, AGE_NO_LIFE_COLOR, STATUS_COLORS,
} from "../house3d/visuals";

type Panel = "find" | "views" | "show" | "attention" | "time" | "timeline" | "edit";
type ColorMode = "none" | "status" | "heat" | "age";

const TABS: Array<{ id: Panel; label: string; Icon: typeof Eye }> = [
  { id: "find", label: "Find", Icon: Search },
  { id: "views", label: "Views", Icon: Eye },
  { id: "show", label: "Show", Icon: Layers },
  { id: "attention", label: "To do", Icon: AlertTriangle },
  { id: "time", label: "Time", Icon: Sun },
  { id: "timeline", label: "History", Icon: HistoryIcon },
  { id: "edit", label: "Edit", Icon: Pencil },
];
const EMERGENCY = ["main-water-shutoff", "breaker-panel"];

function queryAsset(): string | null {
  return new URLSearchParams(window.location.search).get("asset")?.trim() || null;
}
function writeQueryAsset(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("asset", id);
  else url.searchParams.delete("asset");
  window.history.replaceState(null, "", url.pathname + url.search);
}
async function fetchAllHistory(): Promise<HistoryListItem[]> {
  const all: HistoryListItem[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await fetchHistory({ limit: 200, offset });
    all.push(...page.entries);
    if (page.entries.length < 200 || all.length >= page.total_count) return all;
  }
}

export function House3DPage({ navigate }: { navigate: (to: string) => void }) {
  const toast = useToast();
  const today = useMemo(() => todayChicago(), []);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<HouseScene | null>(null);
  const callbacks = useRef<SceneCallbacks | null>(null);
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);

  /* Layout */
  const [cfg, setCfg] = useState<HouseConfig>(() => structuredClone(defaultHouseConfig()));
  const [notice, setNotice] = useState<string | null>(null);
  // null while loading. "error" blocks saving, because what is stored is not known.
  const [layoutState, setLayoutState] = useState<"ok" | "error" | "stale" | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [deviceLayout, setDeviceLayout] = useState(loadDeviceLayout);
  const [savingLayout, setSavingLayout] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [undo, setUndo] = useState<Array<{ cfg: HouseConfig; rooms: Record<string, string> }>>([]);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<"rooms" | "reset" | null>(null);
  const [savingRooms, setSavingRooms] = useState(false);
  const cfgRef = useRef(cfg);
  const deviceOpened = useRef(false);
  const [editRoom, setEditRoom] = useState("");

  /* Tracker data */
  const [assets, setAssets] = useState<AssetListItem[] | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryListItem[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [customGlb, setCustomGlb] = useState(false);

  /* View */
  const [panel, setPanel] = useState<Panel | null>(null);
  const [view, setViewState] = useState<ViewMode>("exterior");
  const [walkSpace, setWalkSpace] = useState("");
  const [selected, setSelected] = useState<string | null>(queryAsset);
  const [colorMode, setColorMode] = useState<ColorMode>("status");
  const [roomLabels, setRoomLabels] = useState(false);
  const [assetLabels, setAssetLabels] = useState(false);
  const [overlays, setOverlays] = useState({ sprinklers: false, airflow: false, wifi: false, stringLights: false });
  const [emergency, setEmergency] = useState(false);
  const [blinds, setBlinds] = useState<BlindsMode>("auto");
  const [hour, setHour] = useState(13);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [tour, setTour] = useState(-1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const editing = panel === "edit";

  const loadAssets = useCallback(async () => {
    try {
      setAssets(await fetchAssets({}));
      setDataError(null);
    } catch (e) {
      setAssets(null);
      setDataError(e instanceof Error ? e.message : "Request failed");
    }
  }, []);
  const refreshAssets = useCallback(async () => {
    try { setAssets(await fetchAssets({})); } catch { /* keep showing what is already loaded */ }
  }, []);
  useEffect(() => { void loadAssets(); }, [loadAssets]);
  /** Replaces what is on screen with the saved layout, dropping unsaved edits. */
  const loadLayout = useCallback(async () => {
    try {
      const saved = await fetchHouseLayout();
      const parsed = saved && parseHouseConfig(saved.config), device = loadDeviceLayout();
      // A layout from before syncing existed is shown, unsaved, until the owner saves it.
      const unsynced = saved ? null : device;
      setCfg(parsed?.ok ? parsed.config : unsynced ?? structuredClone(defaultHouseConfig()));
      setRevision(saved?.revision ?? null);
      setPending({}); setUndo([]); setEditRoom("");
      setDirty(unsynced !== null);
      setNotice(parsed && !parsed.ok ? "Your saved layout does not fit this version, so the built-in one is showing. Saving would replace it."
        : unsynced ? "This layout is saved only on this device. Save it in Edit to sync it." : null);
      setLayoutState("ok");
    } catch {
      setLayoutState("error");
    }
  }, []);
  useEffect(() => { void loadLayout(); }, [loadLayout]);
  useEffect(() => {
    // A hand-made model in the private bucket is optional; 404 is the normal answer.
    const ac = new AbortController();
    fetch("/api/model.glb", { cache: "no-store", signal: ac.signal })
      .then((r) => { if (r.headers.get("X-Model-Source") === "r2" && r.ok) setCustomGlb(true); ac.abort(); })
      .catch(() => undefined);
    return () => ac.abort();
  }, []);
  const loadHistory = useCallback(() => {
    setHistoryError(null);
    fetchAllHistory().then(setHistory).catch((e) => setHistoryError(e instanceof Error ? e.message : "Request failed"));
  }, []);
  useEffect(() => { if (panel === "timeline" && history === null) loadHistory(); }, [panel, history, loadHistory]);

  /* Placement: unsaved room changes preview as if the tracker already had them. */
  const shown = useMemo(
    () => (assets ?? []).map((a) => (pending[a.id] ? { ...a, room: getSpace(cfg, pending[a.id])?.name ?? a.room } : a)),
    [assets, pending, cfg]
  );
  // Only ids, rooms and names affect geometry, so a status refresh does not rebuild the house.
  const placeKey = shown.map((a) => [a.id, a.room, a.category, a.model_object_name, a.name].join("|")).join("\n");
  const placed = useMemo(() => resolvePlacements(cfg, shown), [cfg, placeKey]); // eslint-disable-line
  const byId = useMemo(() => new Map(shown.map((a) => [a.id, a])), [shown]);
  const selectedAsset = selected ? byId.get(selected) ?? null : null;

  /* Scene lifetime. Waits for the layout, so the built-in house does not flash first. */
  const layoutKnown = layoutState !== null;
  useEffect(() => {
    if (!hostRef.current || !layoutKnown) return;
    let scene: HouseScene;
    try {
      scene = new HouseScene(hostRef.current, cfg, {
        onSelect: (id) => callbacks.current?.onSelect(id),
        onDrop: (...a) => callbacks.current?.onDrop(...a),
        onWalkSpace: (n) => callbacks.current?.onWalkSpace(n),
      });
    } catch {
      setFatal("This browser could not start 3D graphics (WebGL). The rest of the tracker works without it.");
      return;
    }
    sceneRef.current = scene;
    setReady(true);
    return () => { scene.dispose(); sceneRef.current = null; setReady(false); };
  }, [layoutKnown]); // eslint-disable-line

  const first = useRef(true);
  useEffect(() => {
    sceneRef.current?.setConfig(cfg, [...placed.values()], new Map([...byId].map(([id, a]) => [id, a.name])));
    if (flyAfterMove.current) { sceneRef.current?.flyToAsset(flyAfterMove.current); flyAfterMove.current = null; }
    if (ready && assets && first.current) {
      first.current = false;
      const id = queryAsset();
      if (id && placed.has(id)) focusAsset(id);
    }
  }, [ready, cfg, placed]); // eslint-disable-line

  const setView = useCallback((v: ViewMode) => { sceneRef.current?.setView(v); setViewState(v); }, []);
  const select = useCallback((id: string | null) => { setSelected(id); writeQueryAsset(id); }, []);

  /** Selects an asset, switches to a view where it can be seen, and flies there. */
  const flyAfterMove = useRef<string | null>(null);
  const focusAsset = useCallback((id: string) => {
    const r = placed.get(id);
    select(id);
    if (!r) return;
    const { level, outdoor } = r.anchor, cur = view;
    const cut = /^(floor|plan)-(\d+)$/.exec(cur);
    if (r.structure === "roof" || r.structure === "gutters") setView("exterior");
    else if (outdoor) { if (cur === "walk" || (cut && cut[2] !== "1")) setView("exterior"); }
    else if (level > cfg.levels.length) setView("xray");
    else if (!cut || Number(cut[2]) !== level) setView(cut?.[1] === "plan" ? `plan-${level}` : `floor-${level}`);
    sceneRef.current?.flyToAsset(id);
  }, [placed, view, cfg, select, setView]);

  /* Filters */
  const filtering = Boolean(query.trim() || category || status || roomFilter);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shown.filter((a) => {
      const r = placed.get(a.id);
      if (category && a.category !== category) return false;
      if (status && statusVisual(a).key !== status) return false;
      if (roomFilter && r?.spaceId !== roomFilter && !r?.instances.some((i) => i.spaceId === roomFilter)) return false;
      return !q || matchesQuery(a, r?.spaceName, q);
    });
  }, [shown, placed, query, category, status, roomFilter]);
  const matchIds = useMemo(() => (filtering ? new Set(matches.map((a) => a.id)) : null), [filtering, matches]);
  const onlyMatch = query.trim().length > 1 && matches.length === 1 ? matches[0].id : null;
  const focusRef = useRef(focusAsset);
  focusRef.current = focusAsset;
  useEffect(() => {
    if (!onlyMatch) return;
    const t = window.setTimeout(() => focusRef.current(onlyMatch), 450);
    return () => window.clearTimeout(t);
  }, [onlyMatch]);

  /* Timeline */
  const dates = useMemo(() => timelineDates((history ?? []).filter((h) => byId.has(h.asset_id))), [history, byId]);
  const timelineOn = panel === "timeline" && dates.length > 0;
  const asOf = timelineOn ? dates[Math.min(step, dates.length - 1)] : today;
  const onDate = useMemo(() => (timelineOn ? (history ?? []).filter((h) => h.service_date === asOf && byId.has(h.asset_id)) : []), [timelineOn, history, asOf, byId]);
  useEffect(() => { setStep(Math.max(0, dates.length - 1)); }, [dates.length]);
  useEffect(() => {
    const grouped = new Map<string, HistoryListItem[]>();
    for (const h of onDate) grouped.set(h.asset_id, [...(grouped.get(h.asset_id) ?? []), h]);
    sceneRef.current?.flash([...grouped].map(([assetId, list]) => ({ assetId, text: list[0].task + (list.length > 1 ? ` +${list.length - 1}` : ""), sub: `${list[0].asset_name} · ${list[0].service_date}` })));
  }, [onDate, ready, placed]);
  useEffect(() => {
    if (!playing || !timelineOn) return;
    if (step >= dates.length - 1) { setPlaying(false); return; }
    const t = window.setTimeout(() => setStep((s) => s + 1), 1500);
    return () => window.clearTimeout(t);
  }, [playing, timelineOn, step, dates.length]);

  /* Colors */
  useEffect(() => {
    const looks = new Map<string, AssetLook>();
    for (const a of shown) {
      const v = statusVisual(a), dim = (matchIds ? !matchIds.has(a.id) : false) || (emergency && !EMERGENCY.includes(a.model_object_name));
      let look: AssetLook = { color: null, strength: 0, pulse: false, pin: false, dim };
      if (colorMode === "status" && v.color) look = { ...look, color: v.color, strength: v.glow, pulse: v.pulse, pin: v.key === "overdue" || v.key === "due_soon" };
      else if (colorMode === "heat" && v.key !== "none") { const s = heatScore(a, today); look = { ...look, color: rampColor(s), strength: s === null ? 0.5 : 0.9 }; }
      else if (colorMode === "age") { const g = ageVisual(a, asOf); look = { ...look, color: g.color, strength: g.state === "known" ? 1 : 0.7 }; }
      looks.set(a.id, look);
    }
    sceneRef.current?.setLooks(looks);
  }, [shown, matchIds, emergency, colorMode, asOf, today, ready, placed]);
  useEffect(() => {
    const heat = new Map<string, string | null>();
    if (colorMode === "heat") {
      const best = new Map<string, number | null>();
      for (const a of shown) {
        const r = placed.get(a.id);
        if (!r?.spaceId || r.structure === "roof" || r.structure === "gutters" || statusVisual(a).key === "none") continue;
        const s = heatScore(a, today), prev = best.get(r.spaceId);
        best.set(r.spaceId, prev === undefined || prev === null ? s : s === null ? prev : Math.max(prev, s));
      }
      for (const [id, s] of best) heat.set(id, s === null ? null : rampColor(s));
    }
    sceneRef.current?.setHeat(heat);
  }, [colorMode, shown, placed, today, ready, cfg]);

  /* Labels */
  useEffect(() => {
    const out: SceneLabel[] = [], plan = view.startsWith("plan-"), only = /-(\d+)$/.exec(view)?.[1];
    if (roomLabels || plan) {
      for (const r of cfg.rooms) {
        if (only ? r.level !== Number(only) : view === "roofless" && cfg.rooms.some((o) => o.level > r.level && o.x < r.x + r.w && o.x + o.w > r.x && o.z < r.z + r.d && o.z + o.d > r.z)) continue;
        const s = getSpace(cfg, r.id);
        if (s) out.push({ id: `room-${r.id}`, kind: "room", text: r.name, sub: plan ? `${r.w} × ${r.d} ft` : undefined, at: new THREE.Vector3(r.x + r.w / 2, s.y + (plan ? 0 : 3), r.z + r.d / 2), priority: 20 + (r.w * r.d) / 100, fade: 2 });
      }
    }
    if (assetLabels || (filtering && matches.length <= 8)) {
      for (const a of filtering ? matches : shown) {
        const r = placed.get(a.id);
        if (!r || (only && r.anchor.level !== Number(only))) continue;
        out.push({ id: `asset-${a.id}`, kind: "asset", text: a.name, at: new THREE.Vector3(r.anchor.x, r.anchor.y + 1.6, r.anchor.z), priority: 50, fade: 1.7 });
      }
    }
    if (emergency) for (const a of shown) {
      if (!EMERGENCY.includes(a.model_object_name)) continue;
      const r = placed.get(a.id);
      if (r) out.push({ id: `em-${a.id}`, kind: "emergency", text: a.name, sub: r.source === "db-room" ? r.spaceName : `${r.spaceName}: assumed, not confirmed`, at: new THREE.Vector3(r.anchor.x, r.anchor.y + 3.4, r.anchor.z), priority: 100 });
    }
    sceneRef.current?.setLabels(out);
  }, [roomLabels, assetLabels, view, cfg, shown, placed, filtering, matches, emergency, ready]);

  useEffect(() => { sceneRef.current?.select(selected); }, [selected, ready, placed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || confirm) return;
      if (selected) select(null);
      else if (panel) { setPanel(null); setPlaying(false); }
      else if (view === "walk") setView("exterior");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, selected, panel, view, select, setView]);
  // On a phone the sheets would cover the joystick, so walking starts with them closed.
  useEffect(() => { if (view === "walk" && window.innerWidth < 960) { select(null); setPanel(null); } }, [view, select]);
  useEffect(() => { sceneRef.current?.setCovered(panel !== null, selected !== null); }, [panel, selected, ready]);
  useEffect(() => { sceneRef.current?.setOverlays(overlays); }, [overlays, ready, cfg, placed]);
  useEffect(() => { sceneRef.current?.setEmergency(emergency ? shown.filter((a) => EMERGENCY.includes(a.model_object_name)).sort((a) => (a.model_object_name === EMERGENCY[0] ? -1 : 1)).map((a) => a.id) : []); }, [emergency, ready, placed]); // eslint-disable-line
  useEffect(() => { sceneRef.current?.setBlinds(blinds); }, [blinds, ready]);
  useEffect(() => { sceneRef.current?.setTime(hour, dayOfYear(today)); }, [hour, today, ready]);
  useEffect(() => { sceneRef.current?.setEditing(editing); }, [editing, ready]);
  useEffect(() => { sceneRef.current?.highlightRoom(editing && editRoom ? editRoom : null); }, [editing, editRoom, cfg, ready, placed]);

  /* Editing. Nothing here reaches the tracker until "Update tracker rooms" is confirmed. */
  const commit = useCallback((next: HouseConfig, rooms: Record<string, string> = pending) => {
    setUndo((u) => [...u.slice(-29), { cfg, rooms: pending }]);
    setCfg(next);
    setPending(rooms);
    setDirty(true);
  }, [cfg, pending]);
  const moveTo = useCallback((assetId: string, x: number, z: number, level: number, opts: { lift?: number; turn?: boolean; spaceId?: string } = {}) => {
    const r = placed.get(assetId), inst = r?.instances[0], asset = assets?.find((a) => a.id === assetId);
    const space = opts.spaceId ? getSpace(cfg, opts.spaceId) : spaceAt(cfg, x, z, level) ?? (inst?.spaceId === "attic" ? getSpace(cfg, "attic") : null);
    if (!r || !inst || !asset || !space) {
      if (!space) toast.error("That spot is not in a room or the yard.");
      setCfg((c) => ({ ...c }));
      return;
    }
    const spec = specFor(inst.kind), from = getSpace(cfg, inst.spaceId);
    const height = spec.mount === "wall" ? Math.max(0, Math.min(space.height - spec.h, inst.y - (from?.y ?? 0) + (opts.lift ?? 0))) : undefined;
    let entry: InstancePlacement = placementFromDrop(space, inst.kind, x, z, height, inst.rotY + (opts.turn ? Math.PI / 2 : 0));
    if (opts.turn) {
      const { wall: _wall, at: _at, ...rest } = entry;
      const deg = (Math.round((inst.rotY * 180) / Math.PI) + 90) % 360;
      entry = { ...rest, x: Math.round((x - space.x) * 100) / 100, z: Math.round((z - space.z) * 100) / 100, rot: deg };
    }
    const old = cfg.placements[asset.model_object_name];
    const next: HouseConfig = { ...cfg, placements: { ...cfg.placements, [asset.model_object_name]: { ...entry, ...(old?.kind ? { kind: old.kind } : {}), ...(old?.extras ? { extras: old.extras } : {}) } } };
    const rooms = { ...pending };
    if (matchRoom(cfg, asset.room) === space.id) delete rooms[assetId];
    else if (space.id !== r.spaceId || rooms[assetId]) rooms[assetId] = space.id;
    commit(next, rooms);
  }, [placed, assets, cfg, pending, commit, toast]);

  const nudge = (dx: number, dz: number, opts: { lift?: number; turn?: boolean } = {}) => {
    const i = selected ? placed.get(selected)?.instances[0] : undefined;
    if (selected && i) moveTo(selected, i.x + dx, i.z + dz, i.level, opts);
  };
  const sendTo = (spaceId: string) => {
    const s = getSpace(cfg, spaceId);
    if (selected && s) {
      // Let automatic placement find a free spot, then keep it as the explicit position.
      const a = byId.get(selected);
      const spot = a && resolvePlacements({ ...cfg, placements: { ...cfg.placements, [a.model_object_name]: { ...cfg.placements[a.model_object_name], room: "attic", wall: undefined, door: undefined } } }, shown.map((o) => (o.id === a.id ? { ...o, room: s.name } : o))).get(a.id)?.instances[0];
      flyAfterMove.current = selected;
      moveTo(selected, spot?.x ?? s.x + s.w / 2, spot?.z ?? s.z + s.d / 2, s.level, { spaceId });
      if (!s.outdoor && s.level <= cfg.levels.length) setView(`floor-${s.level}`);
    }
  };
  const resetAsset = () => {
    const a = selected ? byId.get(selected) : null;
    if (!a) return;
    const placements = { ...cfg.placements }, base = defaultHouseConfig().placements[a.model_object_name];
    if (base) placements[a.model_object_name] = structuredClone(base);
    else delete placements[a.model_object_name];
    const { [a.id]: _dropped, ...rooms } = pending;
    commit({ ...cfg, placements }, rooms);
  };
  const nudgeWall = (side: Side, outward: number) => {
    const r = nudgeRoomWall(cfg, editRoom, side, outward);
    if (r.ok) commit(r.config);
    else toast.error(r.reason);
  };
  const pendingRooms = Object.entries(pending).flatMap(([id, to]) => {
    const a = assets?.find((x) => x.id === id);
    return a ? [{ id, name: a.name, from: a.room, to: getSpace(cfg, to)?.name ?? to }] : [];
  });
  const saveRooms = async () => {
    setSavingRooms(true);
    const left = { ...pending };
    try {
      for (const r of pendingRooms) { await patchAssetApi(r.id, { room: r.to }); delete left[r.id]; }
      toast.success(`Updated ${pendingRooms.length} room${pendingRooms.length === 1 ? "" : "s"} in the tracker`);
    } catch (e) {
      toast.error(`Some rooms were not saved: ${e instanceof Error ? e.message : "request failed"}`);
    }
    await refreshAssets();
    setPending(left);
    setUndo([]);
    setSavingRooms(false);
    setConfirm(null);
  };
  const layoutFailed = (e: unknown) => {
    if (e instanceof ApiClientError && e.status === 409) setLayoutState("stale");
    else toast.error(`Layout not saved: ${e instanceof Error ? e.message : "request failed"}`);
  };
  const saveLayout = async () => {
    setSavingLayout(true);
    const sent = cfg, fromDevice = deviceOpened.current || revision === null;
    try {
      setRevision((await putHouseLayout(sent, revision)).revision);
      setDirty(cfgRef.current !== sent);
      setNotice(null);
      // The browser copy is removed only once its content is safely stored.
      if (fromDevice) { deviceOpened.current = false; clearDeviceLayout(); setDeviceLayout(null); }
      toast.success("Layout saved for all your devices");
    } catch (e) { layoutFailed(e); }
    setSavingLayout(false);
  };
  const resetAll = async () => {
    setSavingLayout(true);
    try {
      if (revision) await deleteHouseLayout(revision);
      clearDeviceLayout(); setDeviceLayout(null);
      setCfg(structuredClone(defaultHouseConfig()));
      setRevision(null); setPending({}); setUndo([]); setDirty(false); setNotice(null); setEditRoom("");
    } catch (e) { layoutFailed(e); }
    setSavingLayout(false);
    setConfirm(null);
  };
  const copyConfig = async () => {
    try { await navigator.clipboard.writeText(`${JSON.stringify(cfg, null, 2)}\n`); toast.success("House config copied"); }
    catch { toast.error("The browser blocked copying. Allow clipboard access and try again."); }
  };

  cfgRef.current = cfg;
  callbacks.current = { onSelect: select, onDrop: (id, x, z, level) => { select(id); moveTo(id, x, z, level); }, onWalkSpace: setWalkSpace };

  const openPanel = (id: Panel) => {
    const next = panel === id ? null : id;
    setPanel(next);
    setPlaying(false);
    if (next === "edit" && !/^(floor|plan)-/.test(view)) setView("floor-1");
  };
  const interior = (on: boolean) => { if (on && (view === "exterior" || view === "walk")) { setView("roofless"); } };
  const goHome = () => { if (view !== "exterior") setView("exterior"); sceneRef.current?.home(); };

  const { act, needBaseline } = useMemo(() => attentionItems(shown, today), [shown, today]);
  const tourTo = (i: number) => { const a = act[i % act.length]; if (a) { setTour(i % act.length); focusAsset(a.id); } };
  const resolved = selected ? placed.get(selected) ?? null : null;
  const placementNote = resolved && (
    <p className="row-sub">
      {resolved.unmatchedRoom
        ? `The tracker says "${resolved.unmatchedRoom}", which is not a room in the house config, so it is shown in the default spot${resolved.spaceName ? ` (${resolved.spaceName})` : ""}.`
        : resolved.source === "db-room" ? (pending[resolved.assetId] ? `Moved to ${resolved.spaceName}. Not saved to the tracker yet.` : `Shown in the tracker's room: ${resolved.spaceName || selectedAsset?.room}.`)
        : `3D position is a placeholder${resolved.spaceName ? ` (${resolved.spaceName})` : ""}. The tracker has no room set.`}
    </p>
  );
  const unhistoried = panel === "timeline" && history !== null && dates.length === 0;

  const check = (label: string, on: boolean, set: (v: boolean) => void, hint?: string): ReactNode => (
    <label className="h3d-check">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
  const choice = <T extends string>(legend: string, value: T, options: Array<[T, string]>, set: (v: T) => void): ReactNode => (
    <div className="h3d-seg" role="group" aria-label={legend}>
      {options.map(([v, label]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => set(v)}>{label}</button>)}
    </div>
  );
  const legend: Array<[string, string]> = colorMode === "status"
    ? [[STATUS_COLORS.overdue, "Overdue"], [STATUS_COLORS.due_soon, "Due soon"], [STATUS_COLORS.ok, "OK"], [STATUS_COLORS.unknown, "Unknown"]]
    : colorMode === "heat" ? [[rampColor(0), "Calm"], [rampColor(0.5), "Soon"], [rampColor(1), "Urgent"], [STATUS_COLORS.unknown, "No data"]]
    : colorMode === "age" ? [[rampColor(0), "New"], [rampColor(0.5), "Mid-life"], [rampColor(1), "End of life"], [rampColor(1.5), "Past it"], [AGE_NO_LIFE_COLOR, "No life set"], [STATUS_COLORS.unknown, "No date"]] : [];

  if (fatal) {
    return (
      <div className="stack-md">
        <ErrorBanner message={fatal} />
        <div><button type="button" className="btn" onClick={() => navigate("/")}><ArrowLeft size={16} aria-hidden="true" />Back to assets</button></div>
      </div>
    );
  }

  return (
    <div className="h3d-page">
      <h1 className="h3d-title">3D House View</h1>
      <div className={`h3d-stage ${selected ? "has-card" : ""} ${panel ? "has-panel" : ""}`}>
        <div ref={hostRef} className="h3d-host" data-view={view} data-ready={ready && (assets !== null || dataError !== null)} />

        <div className="h3d-top">
          <div className="h3d-bar">
            <button type="button" className="h3d-iconbtn" onClick={goHome} aria-label="Reset view" title="Reset view"><Home size={17} aria-hidden="true" /></button>
            <button type="button" className="h3d-iconbtn" onClick={() => setHour((h) => (h >= 7 && h < 19 ? 21 : 13))} aria-label={hour >= 7 && hour < 19 ? "Switch to night" : "Switch to day"} title="Day or night">
              {hour >= 7 && hour < 19 ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
            </button>
            <button type="button" className="h3d-iconbtn" aria-pressed={view === "walk"} onClick={() => setView(view === "walk" ? "exterior" : "walk")} aria-label="Walk through" title="Walk through"><Footprints size={17} aria-hidden="true" /></button>
            <button type="button" className="h3d-iconbtn is-alarm" aria-pressed={emergency} disabled={!assets} onClick={() => {
              const on = !emergency;
              setEmergency(on);
              if (!on) return;
              const both = shown.filter((x) => EMERGENCY.includes(x.model_object_name));
              if (both[0]) focusAsset(both[0].id);
              select(null);
              // Show the two together when they share a floor, otherwise the first one found.
              if (new Set(both.map((x) => placed.get(x.id)?.anchor.level)).size === 1) sceneRef.current?.flyToAssets(both.map((x) => x.id));
            }} aria-label="Emergency: show water shutoff and breaker panel" title="Emergency shutoffs"><Siren size={17} aria-hidden="true" /></button>
          </div>
          {legend.length > 0 && assets && view !== "walk" && (
            <div className="h3d-bar h3d-legend" aria-label="Color legend">
              {legend.map(([c, l]) => <span key={l}><i style={{ background: c }} />{l}</span>)}
            </div>
          )}
          {view === "walk" && <div className="h3d-bar h3d-legend"><span><strong>{walkSpace}</strong></span><span className="h3d-keys">WASD to move, drag to look, Shift to run</span></div>}
        </div>

        {(dataError || notice || layoutState === "error" || layoutState === "stale" || (!cfg.verified && assets)) && (
          <div className="h3d-notices">
            {dataError && <div className="h3d-unavailable" role="alert"><strong>Tracker data unavailable</strong><span>The house is shown without assets. {dataError}</span><button type="button" className="btn btn-sm" onClick={() => void loadAssets()}>Retry</button></div>}
            {layoutState === "error" && <div className="h3d-unavailable" role="alert"><strong>Saved layout unavailable</strong><span>The built-in house is showing, and layout saving is off.</span><button type="button" className="btn btn-sm" onClick={() => void loadLayout()}>Retry</button></div>}
            {layoutState === "stale" && <div className="h3d-unavailable" role="alert"><strong>Layout changed on another device</strong><span>Nothing was saved. Loading it drops your unsaved edits here; copy the config first to keep them.</span><button type="button" className="btn btn-sm" onClick={() => void loadLayout()}>Load it</button></div>}
            {notice && <div className="viewer-pill viewer-pill-warn" role="status"><span>{notice}</span><button type="button" className="h3d-iconbtn" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={13} /></button></div>}
            {!cfg.verified && !dataError && !notice && layoutState === "ok" && !selected && !panel && <div className="viewer-pill" role="status">Invented layout, not your real floor plan</div>}
          </div>
        )}
        {assets === null && !dataError && <div className="h3d-notices"><div className="viewer-pill" role="status">Loading tracker data</div></div>}

        {panel && (
          <section className="h3d-panel" aria-label={TABS.find((t) => t.id === panel)?.label}>
            <header><h2>{TABS.find((t) => t.id === panel)?.label}</h2><button type="button" className="h3d-iconbtn" onClick={() => openPanel(panel)} aria-label="Close"><X size={16} aria-hidden="true" /></button></header>
            <div className="h3d-panel-body">
              {panel === "find" && (
                <div className="stack-sm">
                  <form className="field" onSubmit={(e) => { e.preventDefault(); if (matches[0]) focusAsset(matches[0].id); }}>
                    <label htmlFor="h3d-q">Find an asset</label>
                    <input id="h3d-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Water heater" autoComplete="off" />
                  </form>
                  <div className="h3d-filters">
                    <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Any category</option><option value="system">System</option><option value="appliance">Appliance</option><option value="smart">Smart</option><option value="location">Location</option></select>
                    <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option value="overdue">Overdue</option><option value="due_soon">Due soon</option><option value="ok">OK</option><option value="unknown">Unknown</option></select>
                    <select aria-label="Room" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}><option value="">Any room</option>{[...new Map([...placed.values()].flatMap((r) => [[r.spaceId, r.spaceName] as const, ...r.instances.map((i) => [i.spaceId, getSpace(cfg, i.spaceId)?.name ?? ""] as const)])).entries()].filter(([id, n]) => id && n).sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => <option key={id} value={id ?? ""}>{n}</option>)}</select>
                  </div>
                  {filtering && <div className="item-top"><span className="row-sub">{matches.length} of {shown.length} shown</span><button type="button" className="btn btn-sm" onClick={() => { setQuery(""); setCategory(""); setStatus(""); setRoomFilter(""); }}>Clear</button></div>}
                  <ul className="list-reset h3d-list">{matches.map((a) => <li key={a.id}><button type="button" aria-current={selected === a.id} onClick={() => focusAsset(a.id)}><span>{a.name}<small>{placed.get(a.id)?.spaceName}</small></span>{a.show_status_badge && <StatusBadge status={a.status} />}</button></li>)}</ul>
                </div>
              )}
              {panel === "views" && (
                <div className="stack-md">
                  <section className="stack-sm"><h3>House</h3>{choice<ViewMode>("House view", view, [["exterior", "Outside"], ["xray", "X-ray"], ["roofless", "Roof off"], ["walk", "Walk"]], setView)}</section>
                  <section className="stack-sm"><h3>One floor</h3>{choice<ViewMode>("Single floor", view, cfg.levels.map((l, i): [ViewMode, string] => [`floor-${i + 1}`, l.name]), setView)}</section>
                  <section className="stack-sm"><h3>Floor plan</h3>{choice<ViewMode>("Floor plan", view, cfg.levels.map((l, i): [ViewMode, string] => [`plan-${i + 1}`, l.name]), setView)}</section>
                  <section className="stack-sm"><h3>Go to</h3><div className="actions-row">{cfg.bookmarks.map((b) => <button key={b.id} type="button" className="btn btn-sm" onClick={() => { setView(b.view as ViewMode); sceneRef.current?.flyBookmark(b.target, b.azimuth, b.elevation, b.distance); }}>{b.label}</button>)}</div></section>
                  {customGlb && <button type="button" className="btn btn-sm" onClick={() => navigate("/3d?source=glb")}>Open your custom GLB model</button>}
                </div>
              )}
              {panel === "show" && (
                <div className="stack-md">
                  <section className="stack-sm"><h3>Color assets by</h3>{choice<ColorMode>("Color mode", colorMode, [["status", "Status"], ["heat", "Heatmap"], ["age", "Age"], ["none", "Off"]], (m) => { setColorMode(m); interior(m === "heat" || m === "age"); })}
                    {colorMode === "heat" && <p className="row-sub">Rooms take the color of their most urgent asset. Gray means no maintenance dates yet.</p>}
                    {colorMode === "age" && <p className="row-sub">Age against expected life. Assets without an install or manufacture date stay gray.</p>}</section>
                  <section className="stack-xs"><h3>Labels</h3>{check("Room names", roomLabels, (v) => { setRoomLabels(v); interior(v); })}{check("Asset names", assetLabels, (v) => { setAssetLabels(v); interior(v); })}</section>
                  <section className="stack-xs"><h3>Utilities</h3><p className="row-sub">Illustrations, not live device readings.</p>
                    {check("Sprinklers", overlays.sprinklers, (v) => { setOverlays((o) => ({ ...o, sprinklers: v })); if (v) goHome(); })}
                    {check("HVAC airflow", overlays.airflow, (v) => { setOverlays((o) => ({ ...o, airflow: v })); interior(v); })}
                    {check("Wi-Fi coverage", overlays.wifi, (v) => { setOverlays((o) => ({ ...o, wifi: v })); interior(v); }, `assumes ${cfg.wifiRadius} ft per Deco`)}
                    {check("String lights", overlays.stringLights, (v) => { setOverlays((o) => ({ ...o, stringLights: v })); if (v) { setHour(20.5); if (view !== "exterior" && view !== "walk") goHome(); } })}</section>
                </div>
              )}
              {panel === "attention" && (
                <div className="stack-md">
                  {!assets && <p className="row-sub">Tracker data is not loaded.</p>}
                  {assets && act.length === 0 && <p className="row-sub">Nothing is overdue, due soon or being watched.</p>}
                  {act.length > 0 && <>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => tourTo(tour + 1)}><SkipForward size={14} aria-hidden="true" />{tour < 0 ? "Fly to each one" : `Next (${(tour % act.length) + 1} of ${act.length})`}</button>
                    <ul className="list-reset h3d-list">{act.map((a, i) => <li key={a.id}><button type="button" aria-current={selected === a.id} onClick={() => { setTour(i); focusAsset(a.id); }}><span>{a.name}<small>{[a.next_due && (a.status === "overdue" || a.status === "due_soon") ? formatRelativeDueDate(a.next_due) : "", a.open_watch_count ? `${a.open_watch_count} open watch item${a.open_watch_count === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</small></span>{a.show_status_badge && <StatusBadge status={a.status} />}</button></li>)}</ul>
                  </>}
                  {needBaseline.length > 0 && <details><summary>{needBaseline.length} with unknown status</summary><ul className="list-reset h3d-list">{needBaseline.map((a) => <li key={a.id}><button type="button" onClick={() => focusAsset(a.id)}><span>{a.name}</span></button></li>)}</ul></details>}
                </div>
              )}
              {panel === "time" && (
                <div className="stack-md">
                  <section className="stack-sm"><div className="item-top"><h3><Clock3 size={14} aria-hidden="true" /> {formatHour(hour)}</h3></div>
                    <input type="range" min={0} max={24} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-label="Time of day" aria-valuetext={formatHour(hour)} />
                    <div className="actions-row">{([["Sunrise", lowSunHour(dayOfYear(today), cfg.site.latitude, false)], ["Noon", 12], ["Sunset", lowSunHour(dayOfYear(today), cfg.site.latitude, true)], ["Night", 21]] as const).map(([l, h]) => <button key={l} type="button" className="btn btn-sm" onClick={() => setHour(h)}>{l}</button>)}<button type="button" className="btn btn-sm" onClick={() => { const d = new Date(); setHour(d.getHours() + d.getMinutes() / 60); }}>Now</button></div></section>
                  {assets && <section className="stack-sm"><h3>Blinds</h3>{choice<BlindsMode>("Blinds", blinds, [["auto", "Follow time"], ["open", "Open"], ["closed", "Closed"]], setBlinds)}<p className="row-sub">Simulated. Opens at {formatHour(cfg.blindsSchedule.open)} and closes at {formatHour(cfg.blindsSchedule.close)} in this view only.</p></section>}
                </div>
              )}
              {panel === "timeline" && (
                <div className="stack-sm">
                  {historyError && <ErrorBanner message={`Service history unavailable: ${historyError}`} onRetry={loadHistory} />}
                  {!historyError && history === null && <p className="row-sub">Loading service history</p>}
                  {unhistoried && <p className="row-sub">No service is logged yet. Entries you log will play back here at each asset.</p>}
                  {dates.length > 0 && <>
                    <div className="item-top"><strong className="tabular">{asOf}</strong><button type="button" className="btn btn-sm" onClick={() => { if (!playing && step >= dates.length - 1) setStep(0); setPlaying((p) => !p); }}>{playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{playing ? "Pause" : "Play"}</button></div>
                    <input type="range" min={0} max={Math.max(0, dates.length - 1)} step={1} value={step} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} aria-label="Service date" aria-valuetext={asOf} />
                    {check("Color by age on this date", colorMode === "age", (v) => { setColorMode(v ? "age" : "status"); interior(v); })}
                    <ul className="list-reset h3d-list">{(history ?? []).filter((h) => h.service_date <= asOf && byId.has(h.asset_id)).slice(0, 30).map((h) => <li key={h.id}><button type="button" aria-current={h.service_date === asOf} onClick={() => { setPlaying(false); setStep(dates.indexOf(h.service_date)); focusAsset(h.asset_id); }}><span>{h.task}<small>{h.asset_name} · {h.service_date}</small></span></button></li>)}</ul>
                  </>}
                </div>
              )}
              {panel === "edit" && (assets ? (
                <EditPanel cfg={cfg} dirty={dirty} hasSaved={revision !== null || deviceLayout !== null} canSave={layoutState === "ok" && !savingLayout} deviceCopy={revision !== null && deviceLayout !== null} canUndo={undo.length > 0} selected={selectedAsset} placed={resolved} roomId={editRoom} pendingRooms={pendingRooms} savingRooms={savingRooms}
                  onRoom={(id) => { setEditRoom(id); const r = cfg.rooms.find((x) => x.id === id); if (r) setView(view.startsWith("plan-") ? `plan-${r.level}` : `floor-${r.level}`); }}
                  onNudgeWall={nudgeWall} onMoveAsset={(dx, dz) => nudge(dx, dz)} onLift={(lift) => nudge(0, 0, { lift })} onRotate={() => nudge(0, 0, { turn: true })} onSendTo={sendTo} onResetAsset={resetAsset}
                  onUndo={() => { const last = undo[undo.length - 1]; if (last) { setCfg(last.cfg); setPending(last.rooms); setUndo((u) => u.slice(0, -1)); setDirty(true); } }}
                  onSaveLayout={() => void saveLayout()} onOpenDeviceCopy={() => { if (deviceLayout) { commit(deviceLayout); deviceOpened.current = true; } }}
                  onSaveRooms={() => setConfirm("rooms")} onResetAll={() => setConfirm("reset")} onCopy={() => void copyConfig()} onImport={(next) => { commit(next); toast.success("Config applied. Save to keep it."); }} />
              ) : <p className="row-sub">Editing needs tracker data. Retry when it is available.</p>)}
            </div>
          </section>
        )}

        {selected && assets && !(editing && window.innerWidth < 960) && (
          <div className="h3d-card">
            <Asset3DPanel assetId={selected} onClose={() => select(null)} navigate={navigate} onAssetMutated={refreshAssets} allowWrites={editing} placementNote={placementNote} />
          </div>
        )}

        {view === "walk" && <Joystick onMove={(x, y) => sceneRef.current?.setJoystick(x, y)} />}

        <nav className="h3d-dock" aria-label="3D tools">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-pressed={panel === id} onClick={() => openPanel(id)}>
              <Icon size={18} aria-hidden="true" /><span>{label}</span>
              {id === "attention" && act.length > 0 && <b>{act.length}</b>}
              {id === "edit" && (dirty || pendingRooms.length > 0) && <b aria-label="Unsaved changes">•</b>}
            </button>
          ))}
        </nav>
      </div>

      <ConfirmModal open={confirm === "rooms"} variant="warn" title="Update rooms in the tracker?" busy={savingRooms}
        description={`This changes the room on ${pendingRooms.length} asset${pendingRooms.length === 1 ? "" : "s"}: ${pendingRooms.map((r) => `${r.name} to ${r.to}`).join(", ")}.`}
        confirmLabel="Update rooms" onConfirm={() => void saveRooms()} onCancel={() => setConfirm(null)} />
      <ConfirmModal open={confirm === "reset"} title="Reset to the built-in layout?" busy={savingLayout} description="This deletes your saved layout on every device and drops unsaved moves. Copy the config first to keep it. Tracker data is not touched."
        confirmLabel="Reset layout" onConfirm={() => void resetAll()} onCancel={() => setConfirm(null)} />
    </div>
  );
}
