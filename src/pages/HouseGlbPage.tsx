import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Info, Layers, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fetchAssets } from "../api";
import { Asset3DPanel } from "../components/Asset3DPanel";
import { ErrorBanner } from "../components/Feedback";
import { CategoryTile } from "../components/Icons";
import { StatusBadge } from "../components/StatusBadge";
import type { AssetListItem, MaintenanceStatus } from "../../shared/types";

interface HouseGlbPageProps {
  navigate: (to: string) => void;
}

const STATUS_HEX: Record<MaintenanceStatus, number> = {
  overdue: 0xdc2626,
  due_soon: 0xd97706,
  ok: 0x16a34a,
  unknown: 0x64748b,
};

const DEFAULT_CAMERA_POS = new THREE.Vector3(10.5, 9.5, 11.5);
const DEFAULT_TARGET = new THREE.Vector3(0, 0.5, 0);

function getQueryAssetId(): string | null {
  const params = new URLSearchParams(window.location.search);
  const val = params.get("asset")?.trim();
  return val || null;
}

function setQueryAssetId(assetId: string | null) {
  const url = new URL(window.location.href);
  if (assetId) {
    url.searchParams.set("asset", assetId);
  } else {
    url.searchParams.delete("asset");
  }
  window.history.replaceState(null, "", url.pathname + url.search);
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")));
  } catch {
    return false;
  }
}

export function HouseGlbPage({ navigate }: HouseGlbPageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneControlRef = useRef<{
    focusAsset: (assetId: string) => void;
    resetView: () => void;
    highlightAsset: (assetId: string | null) => void;
  } | null>(null);

  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(() => getQueryAssetId());
  const [modelSource, setModelSource] = useState<"r2" | "placeholder" | null>(null);
  const [matchedAssetIds, setMatchedAssetIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const selectedRef = useRef<string | null>(selectedAssetId);
  selectedRef.current = selectedAssetId;

  const selectAsset = useCallback((assetId: string | null, shouldFocus = false) => {
    setSelectedAssetId(assetId);
    setQueryAssetId(assetId);
    sceneControlRef.current?.highlightAsset(assetId);
    if (assetId && shouldFocus) {
      sceneControlRef.current?.focusAsset(assetId);
    }
  }, []);

  const refreshAssets = useCallback(async () => {
    try {
      const list = await fetchAssets({});
      setAssets(list);
      setReloadTick((t) => t + 1);
    } catch {
      // ignore background refresh error
    }
  }, []);

  const loadAssets = useCallback(() => {
    setError(null);
    fetchAssets({})
      .then((list) => setAssets(list))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load assets"));
  }, []);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  // Build & manage Three.js scene
  useEffect(() => {
    if (assets.length === 0) return;
    const container = containerRef.current;
    if (!container) return;
    const hostEl: HTMLDivElement = container;

    if (!isWebGLAvailable()) {
      setLoading(false);
      setError("WebGL is unavailable in this browser. Use the flat dashboard to view and manage assets.");
      return;
    }

    let disposed = false;
    let rafId = 0;

    const isDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? 0x162033 : 0xeae7e0);

    const width = container.clientWidth || 360;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.copy(DEFAULT_CAMERA_POS);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default" });
    } catch {
      setLoading(false);
      setError("Could not initialize WebGL renderer. Use the flat dashboard instead.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.2;
    controls.maxDistance = 30;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.target.copy(DEFAULT_TARGET);
    controls.update();

    const hemi = new THREE.HemisphereLight(0xffffff, isDark ? 0x334155 : 0xcbd5e1, 1.0);
    hemi.position.set(0, 12, 0);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(8, 14, 10);
    scene.add(dir);

    const fill = new THREE.DirectionalLight(0xfde8d7, 0.4);
    fill.position.set(-10, 6, -8);
    scene.add(fill);

    const assetByModelName = new Map<string, AssetListItem>();
    for (const a of assets) {
      assetByModelName.set(a.model_object_name, a);
    }

    const clickableObjects: THREE.Object3D[] = [];
    const objectBoxByAssetId = new Map<string, THREE.Box3>();
    let selectionHelper: THREE.Box3Helper | null = null;

    function highlightAsset(assetId: string | null) {
      if (selectionHelper) {
        scene.remove(selectionHelper);
        selectionHelper.dispose();
        selectionHelper = null;
      }
      if (!assetId) return;
      const box = objectBoxByAssetId.get(assetId);
      if (!box) return;
      const expanded = box.clone().expandByScalar(0.08);
      selectionHelper = new THREE.Box3Helper(expanded, 0xe07a38);
      scene.add(selectionHelper);
    }

    function focusAsset(assetId: string) {
      const box = objectBoxByAssetId.get(assetId);
      if (!box) return;
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const radius = Math.max(size.length() * 0.5, 0.6);
      const offset = new THREE.Vector3(2.4, 2.2, 2.8).normalize().multiplyScalar(Math.max(radius * 3.2, 3.2));
      controls.target.copy(center);
      camera.position.copy(center).add(offset);
      camera.position.y = Math.max(camera.position.y, 1.0);
      controls.update();
    }

    function resetView() {
      controls.target.copy(DEFAULT_TARGET);
      camera.position.copy(DEFAULT_CAMERA_POS);
      controls.update();
    }

    sceneControlRef.current = { focusAsset, resetView, highlightAsset };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    function onPointerDown(e: PointerEvent) {
      downX = e.clientX;
      downY = e.clientY;
    }

    function onPointerUp(e: PointerEvent) {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableObjects, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        let hitAssetId: string | null = null;
        while (obj) {
          if (typeof obj.userData?.assetId === "string") {
            hitAssetId = obj.userData.assetId;
            break;
          }
          obj = obj.parent;
        }
        if (hitAssetId) {
          selectAsset(hitAssetId, false);
          return;
        }
      }
      selectAsset(null, false);
    }

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    async function loadModel() {
      setLoading(true);
      setError(null);
      try {
        let source: "r2" | "placeholder" = "placeholder";
        let arrayBuffer: ArrayBuffer;

        const apiRes = await fetch("/api/model.glb", { cache: "no-store" });
        if (apiRes.ok) {
          source = "r2";
          arrayBuffer = await apiRes.arrayBuffer();
        } else if (apiRes.status === 404) {
          const fallbackRes = await fetch("/models/house.glb", { cache: "no-store" });
          if (!fallbackRes.ok) {
            throw new Error(`Placeholder 3D model could not be loaded (HTTP ${fallbackRes.status}).`);
          }
          source = "placeholder";
          arrayBuffer = await fallbackRes.arrayBuffer();
        } else {
          throw new Error(`Custom model request failed (HTTP ${apiRes.status}).`);
        }

        if (disposed) return;

        const loader = new GLTFLoader();
        const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
          loader.parse(arrayBuffer, "", resolve, reject);
        });

        if (disposed) return;

        scene.add(gltf.scene);
        gltf.scene.updateMatrixWorld(true);

        const matched = new Set<string>();
        const markerGroup = new THREE.Group();
        markerGroup.name = "__status_markers";
        const markerGeo = new THREE.SphereGeometry(0.17, 16, 12);
        const ringGeo = new THREE.TorusGeometry(0.22, 0.03, 8, 24);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

        gltf.scene.traverse((node) => {
          if (!node.name) return;
          const asset = assetByModelName.get(node.name);
          if (!asset) return;

          matched.add(asset.id);
          node.userData.assetId = asset.id;
          node.traverse((child) => {
            child.userData.assetId = asset.id;
          });
          clickableObjects.push(node);

          const box = new THREE.Box3().setFromObject(node);
          if (!box.isEmpty()) {
            objectBoxByAssetId.set(asset.id, box);
            const center = new THREE.Vector3();
            box.getCenter(center);

            const statusKey: MaintenanceStatus = asset.status ?? "unknown";
            const dotMat = new THREE.MeshBasicMaterial({ color: STATUS_HEX[statusKey] });
            const dot = new THREE.Mesh(markerGeo, dotMat);
            dot.position.set(center.x, box.max.y + 0.34, center.z);
            dot.userData.assetId = asset.id;
            dot.name = `__marker_${asset.id}`;

            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = Math.PI / 2;
            dot.add(ring);

            markerGroup.add(dot);
            clickableObjects.push(dot);
          }
        });

        scene.add(markerGroup);
        setModelSource(source);
        setMatchedAssetIds(matched);
        setLoading(false);

        const colorMap: Record<string, string> = {};
        for (const id of matched) {
          const a = assets.find((item) => item.id === id);
          const s: MaintenanceStatus = a?.status ?? "unknown";
          colorMap[id] = `#${STATUS_HEX[s].toString(16).padStart(6, "0")}`;
        }
        hostEl.dataset.markerColors = JSON.stringify(colorMap);
        hostEl.dataset.modelSource = source;

        if (selectedRef.current) {
          highlightAsset(selectedRef.current);
          if (objectBoxByAssetId.has(selectedRef.current)) {
            focusAsset(selectedRef.current);
          }
        }

        const whBox = objectBoxByAssetId.get("water-heater");
        if (whBox) {
          const whCenter = new THREE.Vector3();
          whBox.getCenter(whCenter);
          camera.updateMatrixWorld();
          const ndc = whCenter.clone().project(camera);
          const px = Math.round(((ndc.x + 1) / 2) * renderer.domElement.clientWidth);
          const py = Math.round(((-ndc.y + 1) / 2) * renderer.domElement.clientHeight);
          hostEl.dataset.waterHeaterXy = `${px},${py}`;
        }
      } catch (err) {
        if (!disposed) {
          setLoading(false);
          setError(
            err instanceof Error
              ? `Could not load 3D model: ${err.message}`
              : "Could not load 3D model."
          );
        }
      }
    }

    void loadModel();

    function animate() {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      if (selectionHelper) {
        selectionHelper.dispose();
      }
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) m.dispose();
        }
      });
      renderer.dispose();
      sceneControlRef.current = null;
    };
  }, [assets, reloadTick, selectAsset]);

  const notInModelAssets = useMemo(() => {
    if (modelSource === null) return [];
    return assets.filter((a) => !matchedAssetIds.has(a.id));
  }, [assets, matchedAssetIds, modelSource]);

  const selectedAsset = useMemo(
    () => (selectedAssetId ? assets.find((a) => a.id === selectedAssetId) ?? null : null),
    [assets, selectedAssetId]
  );

  return (
    <div className="viewer-page stack-md">
      <div className="page-header">
        <div>
          <h1>Custom GLB model</h1>
          <p className="page-subtitle">Tap any asset or status marker to inspect rules, watch items, and history</p>
        </div>
      </div>

      {error && (
        <div className="stack-sm">
          <ErrorBanner message={error} onRetry={loadAssets} />
          <div>
            <button type="button" className="btn" onClick={() => navigate("/")}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to flat dashboard
            </button>
          </div>
        </div>
      )}

      {!error && (
        <div className={`viewer-layout ${selectedAssetId ? "has-panel" : ""}`}>
          <div className="viewer-stage-card">
            <div className="viewer-canvas-wrap">
              {/* Integrated glass toolbar overlay */}
              <div className="viewer-overlay-top">
                <div className="viewer-glass-bar">
                  <div className="viewer-legend" aria-label="Status color legend">
                    <span className="legend-item">
                      <span className="legend-dot dot-overdue" aria-hidden="true" /> Overdue
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot dot-due_soon" aria-hidden="true" /> Due soon
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot dot-ok" aria-hidden="true" /> OK
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot dot-unknown" aria-hidden="true" /> Unknown
                    </span>
                  </div>
                </div>

                <div className="viewer-glass-bar">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => sceneControlRef.current?.resetView()}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Reset view
                  </button>
                </div>
              </div>

              <div ref={containerRef} className="viewer-canvas-host" aria-label="3D house model viewport" />

              {/* Bottom integrated pills: selected object label + placeholder notice */}
              <div className="viewer-overlay-bottom">
                {selectedAsset ? (
                  <div className="viewer-pill" role="status">
                    <span>Selected: {selectedAsset.name}</span>
                    {selectedAsset.show_status_badge && <StatusBadge status={selectedAsset.status} />}
                  </div>
                ) : (
                  <span />
                )}

                {modelSource === "placeholder" && (
                  <div className="viewer-pill viewer-pill-warn" role="status">
                    <Info size={14} aria-hidden="true" />
                    <span>Placeholder house — not your real floor plan</span>
                  </div>
                )}
              </div>

              {loading && (
                <div className="viewer-loading" role="status" aria-busy="true">
                  <Layers size={24} aria-hidden="true" />
                  <span>Loading 3D house model...</span>
                </div>
              )}
            </div>
          </div>

          {selectedAssetId && (
            <Asset3DPanel
              assetId={selectedAssetId}
              onClose={() => selectAsset(null, false)}
              navigate={navigate}
              onAssetMutated={refreshAssets}
            />
          )}
        </div>
      )}

      {notInModelAssets.length > 0 && (
        <section className="card stack-sm" aria-label="Assets not in 3D model">
          <div className="section-header">
            <div className="section-title-group">
              <h2>Not in model</h2>
              <span className="count-pill">{notInModelAssets.length}</span>
            </div>
            <span className="muted-sm">Tap an asset to open its panel</span>
          </div>
          <ul className="list-reset divide-y">
            {notInModelAssets.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="asset-row row-button"
                  onClick={() => selectAsset(a.id, false)}
                >
                  <div className="asset-row-left">
                    <CategoryTile category={a.category} size="sm" />
                    <div className="row-main">
                      <div className="row-title">{a.name}</div>
                      <div className="row-sub">
                        <span className="cap">{a.category}</span>
                        {a.room ? ` · ${a.room}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="row-right">
                    {a.show_status_badge && <StatusBadge status={a.status} />}
                    <ChevronRight size={16} className="row-chevron" aria-hidden="true" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
