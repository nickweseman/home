-- Phase 9: the owner's private 3D house layout. One row at most; no row means the built-in layout.
CREATE TABLE IF NOT EXISTS house_layout (
  id TEXT PRIMARY KEY CHECK (id = 'main'),
  config TEXT NOT NULL,
  revision TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
