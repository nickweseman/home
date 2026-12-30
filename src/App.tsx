import { useCallback, useEffect, useState } from "react";
import { BUILD_SHA } from "../shared/buildMeta";
import { AssetDetailPage } from "./pages/AssetDetailPage";
import { ExportPage } from "./pages/ExportPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";

function matchRoute(pathname: string): { kind: "home" } | { kind: "asset"; id: string } | { kind: "history" } | { kind: "export" } {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/history") return { kind: "history" };
  if (clean === "/export") return { kind: "export" };
  const assetMatch = /^\/assets\/([^/]+)$/.exec(clean);
  if (assetMatch) return { kind: "asset", id: decodeURIComponent(assetMatch[1]) };
  return { kind: "home" };
}

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState(null, "", to);
    setPathname(to);
    window.scrollTo(0, 0);
  }, []);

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

      <main className="main-content">
        {route.kind === "home" && <HomePage navigate={navigate} />}
        {route.kind === "asset" && <AssetDetailPage assetId={route.id} navigate={navigate} />}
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
