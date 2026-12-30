export function ExportPage() {
  return (
    <div className="stack-lg">
      <section className="card stack-md">
        <h1>Export &amp; Backup</h1>
        <p className="muted">
          Download a complete copy of your home maintenance data at any time. Exports include only your home records
          (never OAuth tokens or secrets).
        </p>

        <div className="export-grid">
          <div className="sub-panel stack-sm">
            <h2>Full JSON Backup</h2>
            <p className="muted-sm">
              All assets, maintenance rules, service history, and watch items with full fidelity and schema version.
            </p>
            <div>
              <a className="btn btn-primary" href="/api/export.json" download>
                Download JSON backup
              </a>
            </div>
          </div>

          <div className="sub-panel stack-sm">
            <h2>Service History CSV</h2>
            <p className="muted-sm">
              Spreadsheet-friendly CSV of all service history joined with asset names and USD costs.
            </p>
            <div>
              <a className="btn btn-primary" href="/api/export.csv" download>
                Download CSV history
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
