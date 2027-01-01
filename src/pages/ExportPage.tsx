import { Download, FileJson, FileSpreadsheet, Printer, QrCode } from "lucide-react";

interface ExportPageProps {
  navigate: (to: string) => void;
}

export function ExportPage({ navigate }: ExportPageProps) {
  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1>Export &amp; Backup</h1>
          <p className="page-subtitle">
            Download a complete copy of your home maintenance records at any time. Never includes OAuth tokens or secrets.
          </p>
        </div>
      </div>

      <section className="card">
        <div className="export-grid">
          <div className="export-card">
            <div className="stack-sm">
              <span className="icon-tile tile-system" aria-hidden="true">
                <FileJson size={20} />
              </span>
              <div className="stack-xs">
                <h2>Full JSON Backup</h2>
                <p className="muted-sm">
                  All assets, maintenance rules, service history, watch items, and your saved 3D layout with full fidelity and schema version
                  for disaster recovery.
                </p>
              </div>
            </div>
            <div>
              <a className="btn btn-primary" href="/api/export.json" download>
                <Download size={16} aria-hidden="true" />
                Download JSON backup
              </a>
            </div>
          </div>

          <div className="export-card">
            <div className="stack-sm">
              <span className="icon-tile tile-appliance" aria-hidden="true">
                <FileSpreadsheet size={20} />
              </span>
              <div className="stack-xs">
                <h2>Service History CSV</h2>
                <p className="muted-sm">
                  Spreadsheet-friendly CSV of every service entry joined with asset names, providers, and USD costs.
                </p>
              </div>
            </div>
            <div>
              <a className="btn btn-primary" href="/api/export.csv" download>
                <Download size={16} aria-hidden="true" />
                Download CSV history
              </a>
            </div>
          </div>

          <div className="export-card">
            <div className="stack-sm">
              <span className="icon-tile tile-location" aria-hidden="true">
                <QrCode size={20} />
              </span>
              <div className="stack-xs">
                <h2>Print QR Labels</h2>
                <p className="muted-sm">
                  Generate printable Avery 5160, Avery 5163, or plain-paper QR stickers to put on physical equipment,
                  shutoffs, and panels.
                </p>
              </div>
            </div>
            <div>
              <a
                className="btn btn-primary"
                href="/labels"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/labels");
                }}
              >
                <Printer size={16} aria-hidden="true" />
                Print QR labels
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
