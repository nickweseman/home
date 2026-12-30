import { BUILD_SHA } from "../shared/buildMeta";

export function App() {
  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1>Home Maintenance Tracker</h1>
      </header>
      <main className="main-content">
        <p>Scaffold active. Dashboard screens are implemented in Phase 2.</p>
      </main>
      <footer className="build-footer">Build {BUILD_SHA}</footer>
    </div>
  );
}
