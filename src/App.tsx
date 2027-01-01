import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Box, Clock, Download, LayoutGrid } from "lucide-react";
import { BUILD_SHA } from "../shared/buildMeta";
import { BrandMark } from "./components/Icons";
import { ToastProvider } from "./components/Toast";
import { AssetDetailPage } from "./pages/AssetDetailPage";
import { ExportPage } from "./pages/ExportPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";

const House3DPage = lazy(() =>
  import("./pages/House3DPage").then((m) => ({ default: m.House3DPage }))
);

// Viewer for a hand-made house.glb in the private R2 bucket (/3d?source=glb).
const HouseGlbPage = lazy(() =>
  import("./pages/HouseGlbPage").then((m) => ({ default: m.HouseGlbPage }))
);

const LabelsPage = lazy(() =>
  import("./pages/LabelsPage").then((m) => ({ default: m.LabelsPage }))
);

type Route =
  | { kind: "home" }
  | { kind: "asset"; id: string }
  | { kind: "history" }
  | { kind: "export" }
  | { kind: "labels" }
  | { kind: "3d" };

function matchRoute(pathname: string): Route {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/3d") return { kind: "3d" };
  if (clean === "/history") return { kind: "history" };
  if (clean === "/export") return { kind: "export" };
  if (clean === "/labels") return { kind: "labels" };
  const assetMatch = /^\/assets\/([^/]+)$/.exec(clean);
  if (assetMatch) return { kind: "asset", id: decodeURIComponent(assetMatch[1]) };
  return { kind: "home" };
}

function pageTitleForRoute(route: Route): string {
  switch (route.kind) {
    case "home":
      return "Assets";
    case "asset":
      return "Asset Detail";
    case "3d":
      return "3D House View";
    case "history":
      return "Service History";
    case "export":
      return "Export & Backup";
    case "labels":
      return "Print QR Labels";
  }
}

const NAV_ITEMS = [
  { href: "/", label: "Assets", match: (r: Route) => r.kind === "home" || r.kind === "asset", Icon: LayoutGrid },
  { href: "/3d", label: "3D", match: (r: Route) => r.kind === "3d", Icon: Box },
  { href: "/history", label: "History", match: (r: Route) => r.kind === "history", Icon: Clock },
  { href: "/export", label: "Export", match: (r: Route) => r.kind === "export", Icon: Download },
] as const;

export function App() {
  const [locationKey, setLocationKey] = useState(() => window.location.pathname + window.location.search);

  useEffect(() => {
    const onPop = () => setLocationKey(window.location.pathname + window.location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    const current = window.location.pathname + window.location.search;
    if (to === current) return;
    window.history.pushState(null, "", to);
    setLocationKey(to);
    window.scrollTo(0, 0);
  }, []);

  const pathname = locationKey.split("?")[0] || "/";
  const route = matchRoute(pathname);
  const mobileTitle = pageTitleForRoute(route);

  return (
    <ToastProvider>
      <div className="app-shell">
        {/* Desktop left sidebar */}
        <aside className="sidebar" aria-label="Sidebar navigation">
          <div className="sidebar-brand">
            <a
              href="/"
              className="brand-link"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            >
              <BrandMark size={32} />
              <span>
                Home
                <span className="brand-subtitle">Maintenance Tracker</span>
              </span>
            </a>
          </div>

          <nav className="sidebar-nav" aria-label="Main navigation">
            {NAV_ITEMS.map(({ href, label, match, Icon }) => {
              const active = match(route);
              return (
                <a
                  key={href}
                  href={href}
                  className={`sidebar-link ${active ? "active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(href);
                  }}
                >
                  <Icon size={19} aria-hidden="true" />
                  <span>{label}</span>
                </a>
              );
            })}
          </nav>

          <footer className="sidebar-footer">
            <span className="tabular">Build {BUILD_SHA}</span>
          </footer>
        </aside>

        {/* Mobile slim top bar */}
        <header className="mobile-topbar">
          <a
            href="/"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            <BrandMark size={26} />
            <span>Home</span>
          </a>
          <span className="mobile-page-title">{mobileTitle}</span>
        </header>

        <div className="app-body">
          <main className="main-content">
            {route.kind === "home" && <HomePage navigate={navigate} />}
            {route.kind === "asset" && <AssetDetailPage assetId={route.id} navigate={navigate} />}
            {route.kind === "3d" && (
              <Suspense
                fallback={
                  <div className="card stack-md" aria-busy="true" aria-label="Loading 3D viewer">
                    <span className="skeleton skeleton-title" style={{ width: "30%" }} />
                    <span className="skeleton" style={{ height: "420px", borderRadius: "var(--radius-lg)" }} />
                  </div>
                }
              >
                {new URLSearchParams(locationKey.split("?")[1]).get("source") === "glb" ? (
                  <HouseGlbPage navigate={navigate} />
                ) : (
                  <House3DPage navigate={navigate} />
                )}
              </Suspense>
            )}
            {route.kind === "history" && <HistoryPage navigate={navigate} />}
            {route.kind === "export" && <ExportPage navigate={navigate} />}
            {route.kind === "labels" && (
              <Suspense
                fallback={
                  <div className="card stack-md" aria-busy="true" aria-label="Loading QR label printer">
                    <span className="skeleton skeleton-title" style={{ width: "30%" }} />
                    <span className="skeleton" style={{ height: "360px", borderRadius: "var(--radius-lg)" }} />
                  </div>
                }
              >
                <LabelsPage navigate={navigate} />
              </Suspense>
            )}
          </main>

          <footer className="mobile-footer">
            <span className="tabular">Build {BUILD_SHA}</span>
          </footer>
        </div>

        {/* Mobile bottom tab bar */}
        <nav className="mobile-tabbar" aria-label="Mobile navigation">
          {NAV_ITEMS.map(({ href, label, match, Icon }) => {
            const active = match(route);
            return (
              <a
                key={href}
                href={href}
                className={`tab-item ${active ? "active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(href);
                }}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{label}</span>
              </a>
            );
          })}
        </nav>
      </div>
    </ToastProvider>
  );
}
