-- Idempotent seed data per SPEC.md (22 assets, 13 maintenance rules).
-- All dates/rooms/notes are NULL so seeded rules compute 'unknown' on day one.
-- Re-running changes zero rows and never overwrites user edits.

INSERT OR IGNORE INTO assets (id, name, category, model_object_name, archived, created_at, updated_at) VALUES
  ('hvac-system', 'HVAC system', 'system', 'hvac-system', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('nest-thermostat', 'Nest thermostat', 'smart', 'nest-thermostat', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('water-heater', 'Water heater', 'system', 'water-heater', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('roof', 'Roof', 'system', 'roof', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('gutters', 'Gutters', 'system', 'gutters', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('breaker-panel', 'Breaker panel', 'location', 'breaker-panel', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('main-water-shutoff', 'Main water shutoff', 'location', 'main-water-shutoff', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('garage-door', 'Garage door + myQ opener', 'system', 'garage-door', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('rachio-sprinkler', 'Rachio sprinkler controller', 'smart', 'rachio-sprinkler', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('refrigerator', 'Refrigerator', 'appliance', 'refrigerator', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('dishwasher', 'Dishwasher', 'appliance', 'dishwasher', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('oven-range', 'Oven / range', 'appliance', 'oven-range', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('microwave', 'Microwave', 'appliance', 'microwave', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('washer', 'Washer', 'appliance', 'washer', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('dryer', 'Dryer', 'appliance', 'dryer', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('garbage-disposal', 'Garbage disposal', 'appliance', 'garbage-disposal', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('smoke-co-detectors', 'Smoke / CO detectors', 'system', 'smoke-co-detectors', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('eufy-lock', 'eufy smart lock', 'smart', 'eufy-lock', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('eufy-doorbell', 'eufy E340 doorbell', 'smart', 'eufy-doorbell', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('yolink-water-sensor', 'YoLink water sensor', 'smart', 'yolink-water-sensor', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('yoolax-blinds', 'Yoolax blinds', 'smart', 'yoolax-blinds', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('deco-mesh', 'Deco mesh', 'smart', 'deco-mesh', 0, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z');

INSERT OR IGNORE INTO maintenance_rules (id, asset_id, category_key, title, interval_months, baseline_date, notes, created_at, updated_at) VALUES
  ('hvac-system--filter_change', 'hvac-system', 'filter_change', 'HVAC filter change', 3, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('hvac-system--tune_up', 'hvac-system', 'tune_up', 'HVAC tune-up', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('water-heater--flush', 'water-heater', 'flush', 'Water heater flush', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('water-heater--anode_rod', 'water-heater', 'anode_rod', 'Anode rod replacement', 60, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('roof--inspection', 'roof', 'inspection', 'Roof inspection', 24, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('roof--exterior_caulk_paint', 'roof', 'exterior_caulk_paint', 'Exterior caulk/paint inspection', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('gutters--cleaning', 'gutters', 'cleaning', 'Gutter cleaning', 6, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('dryer--vent_cleaning', 'dryer', 'vent_cleaning', 'Dryer vent cleaning', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('refrigerator--coil_cleaning', 'refrigerator', 'coil_cleaning', 'Refrigerator coil cleaning', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('garage-door--inspect_lube', 'garage-door', 'inspect_lube', 'Garage door inspect/lube', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('rachio-sprinkler--system_check', 'rachio-sprinkler', 'system_check', 'Sprinkler system check', 12, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('smoke-co-detectors--test', 'smoke-co-detectors', 'test', 'Detector test', 6, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
  ('smoke-co-detectors--replacement', 'smoke-co-detectors', 'replacement', 'Detector replacement', 120, NULL, NULL, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z');
