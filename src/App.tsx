import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { BUILD_SHA } from "../shared/buildMeta";
import { AssetDetailPage } from "./pages/AssetDetailPage";
import { ExportPage } from "./pages/ExportPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";

const House3DPage = lazy(() =>
  import("./pages/House3DPage").then((m) => ({ default: m.House3DPage }))
);

function matchRoute(
  pathname: string
): { kind: "home" } | { kind: "asset"; id: string } | { kind: "history" } | { kind: "export" } | { kind: "3d" } {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/3d") return { kind: "3d" };
  if (clean === "/history") return { kind: "history" };
  if (clean === "/export") return { kind: "export" };
  const assetMatch = /^\/assets\/([^/]+)$/.exec(clean);
  if (assetMatch) return { kind: "asset", id: decodeURIComponent(assetMatch[1]) };
  return { kind: "home" };
}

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

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            Home
          </a>
          <nav className="top-nav" aria-label="Main navigation">
            <a
              href="/"
              className={`nav-link ${route.kind === "home" || route.kind === "asset" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            >
              Assets
            </a>
            <a
              href="/3d"
              className={`nav-link ${route.kind === "3d" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("/3d");
              }}
            >
              3D
            </a>
            <a
              href="/history"
              className={`nav-link ${route.kind === "history" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("/history");
              }}
            >
              History
            </a>
            <a
              href="/export"
              className={`nav-link ${route.kind === "export" ? "active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("/export");
              }}
            >
              Export
            </a>
          </nav>
        </div>
      </header>

      <main className={`main-content ${route.kind === "3d" ? "main-content-wide" : ""}`}>
        {route.kind === "home" && <HomePage navigate={navigate} />}
        {route.kind === "asset" && <AssetDetailPage assetId={route.id} navigate={navigate} />}
        {route.kind === "3d" && (
          <Suspense fallback={<p className="empty-state">Loading 3D viewer...</p>}>
            <House3DPage navigate={navigate} />
          </Suspense>
        )}
        {route.kind === "history" && <HistoryPage navigate={navigate} />}
        {route.kind === "export" && <ExportPage />}
      </main>

      <footer className="build-footer">
        <span>Build {BUILD_SHA}</span>
        {" · "}
        <a
          href="/export"
          onClick={(e) => {
            e.preventDefault();
            navigate("/export");
          }}
        >
          Export
        </a>
      </footer>
    </div>
  );
}
