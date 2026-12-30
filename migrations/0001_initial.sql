-- Phase 1 initial schema for home repair/maintenance tracker
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY CHECK (length(id) >= 1 AND length(id) <= 64),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL CHECK (category IN ('system', 'appliance', 'smart', 'location')),
  room TEXT NULL,
  manufacturer TEXT NULL,
  model TEXT NULL,
  serial TEXT NULL,
  install_date TEXT NULL CHECK (install_date IS NULL OR (length(install_date) = 10 AND install_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  manufacture_date TEXT NULL CHECK (manufacture_date IS NULL OR (length(manufacture_date) = 10 AND manufacture_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  expected_life_years INTEGER NULL CHECK (expected_life_years IS NULL OR expected_life_years > 0),
  warranty_until TEXT NULL CHECK (warranty_until IS NULL OR (length(warranty_until) = 10 AND warranty_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  warranty_notes TEXT NULL,
  manual_url TEXT NULL,
  notes TEXT NULL,
  model_object_name TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS maintenance_rules (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  category_key TEXT NOT NULL CHECK (length(trim(category_key)) > 0),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  interval_months INTEGER NOT NULL CHECK (interval_months > 0),
  baseline_date TEXT NULL CHECK (baseline_date IS NULL OR (length(baseline_date) = 10 AND baseline_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  notes TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(asset_id, category_key)
);

CREATE INDEX IF NOT EXISTS idx_maintenance_rules_asset ON maintenance_rules(asset_id);

CREATE TABLE IF NOT EXISTS service_history (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  task TEXT NOT NULL CHECK (length(trim(task)) > 0),
  service_date TEXT NOT NULL CHECK (length(service_date) = 10 AND service_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  category_key TEXT NULL,
  cost_cents INTEGER NULL CHECK (cost_cents IS NULL OR cost_cents >= 0),
  provider TEXT NULL,
  comments TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_service_history_asset_date ON service_history(asset_id, service_date DESC);
CREATE INDEX IF NOT EXISTS idx_service_history_date ON service_history(service_date DESC);

CREATE TABLE IF NOT EXISTS watch_items (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'monitoring', 'resolved')),
  notes TEXT NULL,
  first_noted_date TEXT NOT NULL CHECK (length(first_noted_date) = 10 AND first_noted_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  resolved_date TEXT NULL CHECK (resolved_date IS NULL OR (length(resolved_date) = 10 AND resolved_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_watch_items_asset_status ON watch_items(asset_id, status);
