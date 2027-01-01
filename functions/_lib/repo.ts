import type { D1Database } from "@cloudflare/workers-types";
import {
  attachComputedRule,
  compareAssetsForList,
  computeAge,
  computeAssetStatus,
  computeWarranty,
  earliestNextDue,
  todayChicago,
} from "../../shared/status";
import type {
  HouseLayout,
  AssetDetail,
  AssetListItem,
  AssetRow,
  AttentionRuleItem,
  ComputedRule,
  HistoryListItem,
  HistoryResponse,
  MaintenanceRuleRow,
  MaintenanceStatus,
  ServiceHistoryRow,
  SummaryResponse,
  WatchItemRow,
} from "../../shared/types";
import {
  assertPlainObject,
  ConflictError,
  NotFoundError,
  rejectUnknownFields,
  slugify,
  validateAssetCategory,
  validateCategoryKey,
  validateOptionalBoolean,
  validateOptionalCostCents,
  validateOptionalDate,
  validateOptionalHttpUrl,
  validateOptionalPositiveInt,
  validateOptionalString,
  validatePositiveInt,
  validateRequiredDate,
  validateRequiredString,
  validateSlug,
  validateWatchSeverity,
  validateWatchStatus,
  ValidationError,
} from "../../shared/validation";
import { csvEscape } from "./http";
import { getHouseLayout } from "./houseLayout";

const ASSET_CREATE_FIELDS = new Set([
  "id",
  "name",
  "category",
  "room",
  "manufacturer",
  "model",
  "serial",
  "install_date",
  "manufacture_date",
  "expected_life_years",
  "warranty_until",
  "warranty_notes",
  "manual_url",
  "notes",
  "model_object_name",
]);

const ASSET_PATCH_FIELDS = new Set([
  "name",
  "category",
  "room",
  "manufacturer",
  "model",
  "serial",
  "install_date",
  "manufacture_date",
  "expected_life_years",
  "warranty_until",
  "warranty_notes",
  "manual_url",
  "notes",
  "model_object_name",
  "archived",
]);

const RULE_CREATE_FIELDS = new Set([
  "id",
  "category_key",
  "title",
  "interval_months",
  "baseline_date",
  "notes",
]);

const RULE_PATCH_FIELDS = new Set([
  "category_key",
  "title",
  "interval_months",
  "baseline_date",
  "notes",
]);

const SERVICE_CREATE_FIELDS = new Set([
  "task",
  "service_date",
  "category_key",
  "cost_cents",
  "provider",
  "comments",
]);

const SERVICE_PATCH_FIELDS = new Set([
  "task",
  "service_date",
  "category_key",
  "cost_cents",
  "provider",
  "comments",
]);

const WATCH_CREATE_FIELDS = new Set([
  "title",
  "severity",
  "status",
  "notes",
  "first_noted_date",
  "resolved_date",
]);

const WATCH_PATCH_FIELDS = new Set([
  "title",
  "severity",
  "status",
  "notes",
  "first_noted_date",
  "resolved_date",
]);

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

function toAssetListItem(
  row: AssetRow,
  rules: ComputedRule[],
  openWatchCount: number
): AssetListItem {
  const archived = row.archived === 1;
  const { status, show_status_badge } = computeAssetStatus(
    row.category,
    archived,
    rules.map((r) => r.status)
  );
  return {
    ...row,
    archived,
    status,
    show_status_badge,
    open_watch_count: openWatchCount,
    next_due: archived ? null : earliestNextDue(rules),
  };
}

async function getLatestHistoryByAssetAndCategory(
  db: D1Database,
  assetId?: string
): Promise<Map<string, string>> {
  const sql = assetId
    ? `SELECT asset_id, category_key, MAX(service_date) AS max_date
       FROM service_history
       WHERE asset_id = ? AND category_key IS NOT NULL
       GROUP BY asset_id, category_key`
    : `SELECT asset_id, category_key, MAX(service_date) AS max_date
       FROM service_history
       WHERE category_key IS NOT NULL
       GROUP BY asset_id, category_key`;
  const stmt = assetId ? db.prepare(sql).bind(assetId) : db.prepare(sql);
  const { results } = await stmt.all<{
    asset_id: string;
    category_key: string;
    max_date: string;
  }>();
  const map = new Map<string, string>();
  for (const r of results) {
    map.set(`${r.asset_id}\0${r.category_key}`, r.max_date);
  }
  return map;
}

export async function getSummary(db: D1Database, today = todayChicago()): Promise<SummaryResponse> {
  const [assetsRes, rulesRes, watchRes, latestMap] = await Promise.all([
    db.prepare(`SELECT * FROM assets WHERE archived = 0`).all<AssetRow>(),
    db
      .prepare(
        `SELECT r.* FROM maintenance_rules r
         INNER JOIN assets a ON a.id = r.asset_id
         WHERE a.archived = 0`
      )
      .all<MaintenanceRuleRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM watch_items w
         INNER JOIN assets a ON a.id = w.asset_id
         WHERE a.archived = 0 AND w.status IN ('open', 'monitoring')`
      )
      .first<{ cnt: number }>(),
    getLatestHistoryByAssetAndCategory(db),
  ]);

  const assetById = new Map<string, AssetRow>();
  for (const a of assetsRes.results) assetById.set(a.id, a);

  const rulesByAsset = new Map<string, ComputedRule[]>();
  const overdueRules: AttentionRuleItem[] = [];
  const dueSoonRules: AttentionRuleItem[] = [];

  for (const r of rulesRes.results) {
    const latest = latestMap.get(`${r.asset_id}\0${r.category_key}`) ?? null;
    const computed = attachComputedRule(r, latest, today);
    const list = rulesByAsset.get(r.asset_id) ?? [];
    list.push(computed);
    rulesByAsset.set(r.asset_id, list);

    const asset = assetById.get(r.asset_id);
    if (!asset) continue;
    const item: AttentionRuleItem = {
      rule_id: computed.id,
      asset_id: asset.id,
      asset_name: asset.name,
      category_key: computed.category_key,
      rule_title: computed.title,
      status: computed.status,
      last_done: computed.last_done,
      next_due: computed.next_due,
      days_remaining: computed.days_remaining,
    };
    if (computed.status === "overdue") overdueRules.push(item);
    else if (computed.status === "due_soon") dueSoonRules.push(item);
  }

  overdueRules.sort((a, b) => (a.days_remaining ?? 0) - (b.days_remaining ?? 0) || a.asset_name.localeCompare(b.asset_name));
  dueSoonRules.sort((a, b) => (a.days_remaining ?? 0) - (b.days_remaining ?? 0) || a.asset_name.localeCompare(b.asset_name));

  const counts = { overdue: 0, due_soon: 0, unknown: 0, ok: 0, total_assets: assetsRes.results.length };
  for (const asset of assetsRes.results) {
    const rules = rulesByAsset.get(asset.id) ?? [];
    const { status } = computeAssetStatus(
      asset.category,
      false,
      rules.map((r) => r.status)
    );
    if (status) counts[status] += 1;
  }

  return {
    counts,
    open_watch_count: watchRes?.cnt ?? 0,
    overdue_rules: overdueRules,
    due_soon_rules: dueSoonRules,
  };
}

export interface ListAssetsFilter {
  status?: string | null;
  category?: string | null;
  room?: string | null;
  q?: string | null;
  include_archived?: boolean;
}

export async function listAssets(
  db: D1Database,
  filter: ListAssetsFilter = {},
  today = todayChicago()
): Promise<AssetListItem[]> {
  const includeArchived = Boolean(filter.include_archived);
  const where: string[] = [];
  const params: unknown[] = [];

  if (!includeArchived) {
    where.push("archived = 0");
  }
  if (filter.category) {
    validateAssetCategory(filter.category, "category");
    where.push("category = ?");
    params.push(filter.category);
  }
  if (filter.room) {
    where.push("LOWER(COALESCE(room, '')) = LOWER(?)");
    params.push(filter.room.trim());
  }
  if (filter.q && filter.q.trim()) {
    const like = `%${filter.q.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(name) LIKE ? OR LOWER(id) LIKE ? OR LOWER(COALESCE(room, '')) LIKE ? OR LOWER(COALESCE(manufacturer, '')) LIKE ? OR LOWER(COALESCE(model, '')) LIKE ? OR LOWER(COALESCE(notes, '')) LIKE ?)`
    );
    params.push(like, like, like, like, like, like);
  }

  const sql = `SELECT * FROM assets ${where.length ? "WHERE " + where.join(" AND ") : ""}`;
  const assetsRes = await db.prepare(sql).bind(...params).all<AssetRow>();
  if (assetsRes.results.length === 0) return [];

  const [rulesRes, watchRes, latestMap] = await Promise.all([
    db.prepare(`SELECT * FROM maintenance_rules`).all<MaintenanceRuleRow>(),
    db
      .prepare(
        `SELECT asset_id, COUNT(*) AS cnt FROM watch_items
         WHERE status IN ('open', 'monitoring')
         GROUP BY asset_id`
      )
      .all<{ asset_id: string; cnt: number }>(),
    getLatestHistoryByAssetAndCategory(db),
  ]);

  const rulesByAsset = new Map<string, ComputedRule[]>();
  for (const r of rulesRes.results) {
    const latest = latestMap.get(`${r.asset_id}\0${r.category_key}`) ?? null;
    const list = rulesByAsset.get(r.asset_id) ?? [];
    list.push(attachComputedRule(r, latest, today));
    rulesByAsset.set(r.asset_id, list);
  }

  const watchCounts = new Map<string, number>();
  for (const w of watchRes.results) {
    watchCounts.set(w.asset_id, w.cnt);
  }

  let items = assetsRes.results.map((row) =>
    toAssetListItem(row, rulesByAsset.get(row.id) ?? [], watchCounts.get(row.id) ?? 0)
  );

  if (filter.status) {
    const allowed: readonly MaintenanceStatus[] = ["overdue", "due_soon", "unknown", "ok"];
    if (!(allowed as readonly string[]).includes(filter.status)) {
      throw new ValidationError(`Field 'status' must be one of: ${allowed.join(", ")}`);
    }
    items = items.filter((a) => a.status === filter.status);
  }

  items.sort(compareAssetsForList);
  return items;
}

export async function getAssetDetail(
  db: D1Database,
  assetId: string,
  historyLimit = 100,
  today = todayChicago()
): Promise<AssetDetail> {
  const clampedLimit = Math.max(1, Math.min(500, Math.floor(historyLimit || 100)));
  const row = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(assetId).first<AssetRow>();
  if (!row) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }

  const [rulesRes, watchRes, historyRes, histCountRes, latestMap] = await Promise.all([
    db
      .prepare(`SELECT * FROM maintenance_rules WHERE asset_id = ? ORDER BY title COLLATE NOCASE ASC`)
      .bind(assetId)
      .all<MaintenanceRuleRow>(),
    db
      .prepare(
        `SELECT * FROM watch_items WHERE asset_id = ?
         ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'monitoring' THEN 1 ELSE 2 END,
                  CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
                  first_noted_date DESC`
      )
      .bind(assetId)
      .all<WatchItemRow>(),
    db
      .prepare(
        `SELECT * FROM service_history WHERE asset_id = ?
         ORDER BY service_date DESC, created_at DESC
         LIMIT ?`
      )
      .bind(assetId, clampedLimit)
      .all<ServiceHistoryRow>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM service_history WHERE asset_id = ?`)
      .bind(assetId)
      .first<{ cnt: number }>(),
    getLatestHistoryByAssetAndCategory(db, assetId),
  ]);

  const rules = rulesRes.results.map((r) =>
    attachComputedRule(r, latestMap.get(`${r.asset_id}\0${r.category_key}`) ?? null, today)
  );
  const openWatchCount = watchRes.results.filter((w) => w.status === "open" || w.status === "monitoring").length;
  const base = toAssetListItem(row, rules, openWatchCount);

  return {
    ...base,
    rules,
    watch_items: watchRes.results,
    service_history: historyRes.results,
    age: computeAge(row.install_date, row.manufacture_date, row.expected_life_years, today),
    warranty: computeWarranty(row.warranty_until, today),
    history_total_count: histCountRes?.cnt ?? historyRes.results.length,
    watch_total_count: watchRes.results.length,
  };
}

export async function createAsset(
  db: D1Database,
  rawBody: unknown,
  today = todayChicago()
): Promise<AssetDetail> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, ASSET_CREATE_FIELDS);

  const name = validateRequiredString(body.name, "name", 200);
  const category = validateAssetCategory(body.category, "category");
  const id =
    body.id !== undefined && body.id !== null && body.id !== ""
      ? validateSlug(body.id, "id")
      : validateSlug(slugify(name), "id");

  const existing = await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(id).first<{ id: string }>();
  if (existing) {
    throw new ConflictError(`Asset with id '${id}' already exists`);
  }

  const room = validateOptionalString(body.room, "room", 120);
  const manufacturer = validateOptionalString(body.manufacturer, "manufacturer", 120);
  const model = validateOptionalString(body.model, "model", 120);
  const serial = validateOptionalString(body.serial, "serial", 120);
  const install_date = validateOptionalDate(body.install_date, "install_date");
  const manufacture_date = validateOptionalDate(body.manufacture_date, "manufacture_date");
  const expected_life_years = validateOptionalPositiveInt(body.expected_life_years, "expected_life_years");
  const warranty_until = validateOptionalDate(body.warranty_until, "warranty_until");
  const warranty_notes = validateOptionalString(body.warranty_notes, "warranty_notes", 2000);
  const manual_url = validateOptionalHttpUrl(body.manual_url, "manual_url");
  const notes = validateOptionalString(body.notes, "notes", 4000);
  const model_object_name = validateOptionalString(body.model_object_name, "model_object_name", 120) ?? id;
  const ts = nowIso();

  await db
    .prepare(
      `INSERT INTO assets (
        id, name, category, room, manufacturer, model, serial,
        install_date, manufacture_date, expected_life_years,
        warranty_until, warranty_notes, manual_url, notes,
        model_object_name, archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .bind(
      id,
      name,
      category,
      room,
      manufacturer,
      model,
      serial,
      install_date,
      manufacture_date,
      expected_life_years,
      warranty_until,
      warranty_notes,
      manual_url,
      notes,
      model_object_name,
      ts,
      ts
    )
    .run();

  return getAssetDetail(db, id, 100, today);
}

export async function updateAsset(
  db: D1Database,
  assetId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<AssetDetail> {
  const body = assertPlainObject(rawBody);
  if ("id" in body) {
    throw new ValidationError("Field 'id' is immutable and cannot be changed");
  }
  rejectUnknownFields(body, ASSET_PATCH_FIELDS);

  const existing = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(assetId).first<AssetRow>();
  if (!existing) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }

  const name = "name" in body ? validateRequiredString(body.name, "name", 200) : existing.name;
  const category = "category" in body ? validateAssetCategory(body.category, "category") : existing.category;
  const room = "room" in body ? validateOptionalString(body.room, "room", 120) : existing.room;
  const manufacturer =
    "manufacturer" in body ? validateOptionalString(body.manufacturer, "manufacturer", 120) : existing.manufacturer;
  const model = "model" in body ? validateOptionalString(body.model, "model", 120) : existing.model;
  const serial = "serial" in body ? validateOptionalString(body.serial, "serial", 120) : existing.serial;
  const install_date =
    "install_date" in body ? validateOptionalDate(body.install_date, "install_date") : existing.install_date;
  const manufacture_date =
    "manufacture_date" in body
      ? validateOptionalDate(body.manufacture_date, "manufacture_date")
      : existing.manufacture_date;
  const expected_life_years =
    "expected_life_years" in body
      ? validateOptionalPositiveInt(body.expected_life_years, "expected_life_years")
      : existing.expected_life_years;
  const warranty_until =
    "warranty_until" in body ? validateOptionalDate(body.warranty_until, "warranty_until") : existing.warranty_until;
  const warranty_notes =
    "warranty_notes" in body
      ? validateOptionalString(body.warranty_notes, "warranty_notes", 2000)
      : existing.warranty_notes;
  const manual_url =
    "manual_url" in body ? validateOptionalHttpUrl(body.manual_url, "manual_url") : existing.manual_url;
  const notes = "notes" in body ? validateOptionalString(body.notes, "notes", 4000) : existing.notes;
  const model_object_name =
    "model_object_name" in body
      ? validateOptionalString(body.model_object_name, "model_object_name", 120) ?? existing.id
      : existing.model_object_name;
  const archivedBool = validateOptionalBoolean(body.archived, "archived");
  const archived = archivedBool === undefined ? existing.archived : archivedBool ? 1 : 0;
  const ts = nowIso();

  await db
    .prepare(
      `UPDATE assets SET
        name = ?, category = ?, room = ?, manufacturer = ?, model = ?, serial = ?,
        install_date = ?, manufacture_date = ?, expected_life_years = ?,
        warranty_until = ?, warranty_notes = ?, manual_url = ?, notes = ?,
        model_object_name = ?, archived = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      name,
      category,
      room,
      manufacturer,
      model,
      serial,
      install_date,
      manufacture_date,
      expected_life_years,
      warranty_until,
      warranty_notes,
      manual_url,
      notes,
      model_object_name,
      archived,
      ts,
      assetId
    )
    .run();

  return getAssetDetail(db, assetId, 100, today);
}

export async function deleteAsset(db: D1Database, assetId: string): Promise<{ deleted: true; id: string }> {
  const existing = await db
    .prepare(`SELECT id, archived FROM assets WHERE id = ?`)
    .bind(assetId)
    .first<{ id: string; archived: number }>();
  if (!existing) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }
  if (existing.archived !== 1) {
    throw new ConflictError(`Asset '${assetId}' must be archived before it can be permanently deleted`);
  }
  await db.prepare(`DELETE FROM assets WHERE id = ?`).bind(assetId).run();
  return { deleted: true, id: assetId };
}

export async function createRule(
  db: D1Database,
  assetId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<ComputedRule> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, RULE_CREATE_FIELDS);

  const asset = await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(assetId).first<{ id: string }>();
  if (!asset) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }

  const category_key = validateCategoryKey(body.category_key, "category_key");
  const title = validateRequiredString(body.title, "title", 200);
  const interval_months = validatePositiveInt(body.interval_months, "interval_months");
  const baseline_date = validateOptionalDate(body.baseline_date, "baseline_date");
  const notes = validateOptionalString(body.notes, "notes", 2000);
  const id = body.id !== undefined && body.id !== null && body.id !== "" ? validateRequiredString(body.id, "id", 128) : newId();

  const dup = await db
    .prepare(`SELECT id FROM maintenance_rules WHERE asset_id = ? AND category_key = ?`)
    .bind(assetId, category_key)
    .first<{ id: string }>();
  if (dup) {
    throw new ConflictError(`Rule with category_key '${category_key}' already exists on asset '${assetId}'`);
  }

  const ts = nowIso();
  await db
    .prepare(
      `INSERT INTO maintenance_rules (
        id, asset_id, category_key, title, interval_months, baseline_date, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, assetId, category_key, title, interval_months, baseline_date, notes, ts, ts)
    .run();

  const created = await db
    .prepare(`SELECT * FROM maintenance_rules WHERE id = ?`)
    .bind(id)
    .first<MaintenanceRuleRow>();
  if (!created) throw new Error("Failed to read created rule");
  const latestMap = await getLatestHistoryByAssetAndCategory(db, assetId);
  return attachComputedRule(created, latestMap.get(`${assetId}\0${category_key}`) ?? null, today);
}

export async function updateRule(
  db: D1Database,
  ruleId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<ComputedRule> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, RULE_PATCH_FIELDS);

  const existing = await db
    .prepare(`SELECT * FROM maintenance_rules WHERE id = ?`)
    .bind(ruleId)
    .first<MaintenanceRuleRow>();
  if (!existing) {
    throw new NotFoundError(`Maintenance rule '${ruleId}' not found`);
  }

  const category_key =
    "category_key" in body ? validateCategoryKey(body.category_key, "category_key") : existing.category_key;
  const title = "title" in body ? validateRequiredString(body.title, "title", 200) : existing.title;
  const interval_months =
    "interval_months" in body ? validatePositiveInt(body.interval_months, "interval_months") : existing.interval_months;
  const baseline_date =
    "baseline_date" in body ? validateOptionalDate(body.baseline_date, "baseline_date") : existing.baseline_date;
  const notes = "notes" in body ? validateOptionalString(body.notes, "notes", 2000) : existing.notes;

  if (category_key !== existing.category_key) {
    const dup = await db
      .prepare(`SELECT id FROM maintenance_rules WHERE asset_id = ? AND category_key = ? AND id != ?`)
      .bind(existing.asset_id, category_key, ruleId)
      .first<{ id: string }>();
    if (dup) {
      throw new ConflictError(`Rule with category_key '${category_key}' already exists on asset '${existing.asset_id}'`);
    }
  }

  const ts = nowIso();
  await db
    .prepare(
      `UPDATE maintenance_rules SET
        category_key = ?, title = ?, interval_months = ?, baseline_date = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(category_key, title, interval_months, baseline_date, notes, ts, ruleId)
    .run();

  const updated = await db
    .prepare(`SELECT * FROM maintenance_rules WHERE id = ?`)
    .bind(ruleId)
    .first<MaintenanceRuleRow>();
  if (!updated) throw new Error("Failed to read updated rule");
  const latestMap = await getLatestHistoryByAssetAndCategory(db, updated.asset_id);
  return attachComputedRule(updated, latestMap.get(`${updated.asset_id}\0${updated.category_key}`) ?? null, today);
}

export async function deleteRule(db: D1Database, ruleId: string): Promise<{ deleted: true; id: string }> {
  const existing = await db
    .prepare(`SELECT id FROM maintenance_rules WHERE id = ?`)
    .bind(ruleId)
    .first<{ id: string }>();
  if (!existing) {
    throw new NotFoundError(`Maintenance rule '${ruleId}' not found`);
  }
  await db.prepare(`DELETE FROM maintenance_rules WHERE id = ?`).bind(ruleId).run();
  return { deleted: true, id: ruleId };
}

export async function listMaintenanceRules(
  db: D1Database,
  assetId?: string | null,
  today = todayChicago()
): Promise<Array<ComputedRule & { asset_name: string }>> {
  const sql = assetId
    ? `SELECT r.*, a.name AS asset_name FROM maintenance_rules r
       INNER JOIN assets a ON a.id = r.asset_id
       WHERE r.asset_id = ?
       ORDER BY r.title COLLATE NOCASE ASC`
    : `SELECT r.*, a.name AS asset_name FROM maintenance_rules r
       INNER JOIN assets a ON a.id = r.asset_id
       WHERE a.archived = 0
       ORDER BY a.name COLLATE NOCASE ASC, r.title COLLATE NOCASE ASC`;
  const stmt = assetId ? db.prepare(sql).bind(assetId) : db.prepare(sql);
  const [rulesRes, latestMap] = await Promise.all([
    stmt.all<MaintenanceRuleRow & { asset_name: string }>(),
    getLatestHistoryByAssetAndCategory(db, assetId ?? undefined),
  ]);
  return rulesRes.results.map((r) => ({
    ...attachComputedRule(r, latestMap.get(`${r.asset_id}\0${r.category_key}`) ?? null, today),
    asset_name: r.asset_name,
  }));
}

export interface LogServiceResult {
  entry: ServiceHistoryRow;
  matched_rule: ComputedRule | null;
  warning: string | null;
}

export async function createServiceEntry(
  db: D1Database,
  assetId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<LogServiceResult> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, SERVICE_CREATE_FIELDS);

  const asset = await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(assetId).first<{ id: string }>();
  if (!asset) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }

  const task = validateRequiredString(body.task, "task", 300);
  const service_date =
    body.service_date === undefined || body.service_date === null || body.service_date === ""
      ? today
      : validateRequiredDate(body.service_date, "service_date");
  if (service_date > today) {
    throw new ValidationError(`Field 'service_date' cannot be in the future (today is ${today})`);
  }

  const category_key = validateOptionalString(body.category_key, "category_key", 64);
  const cost_cents = validateOptionalCostCents(body.cost_cents, "cost_cents");
  const provider = validateOptionalString(body.provider, "provider", 200);
  const comments = validateOptionalString(body.comments, "comments", 4000);
  const id = newId();
  const ts = nowIso();

  await db
    .prepare(
      `INSERT INTO service_history (
        id, asset_id, task, service_date, category_key, cost_cents, provider, comments, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, assetId, task, service_date, category_key, cost_cents, provider, comments, ts, ts)
    .run();

  const entry = await db
    .prepare(`SELECT * FROM service_history WHERE id = ?`)
    .bind(id)
    .first<ServiceHistoryRow>();
  if (!entry) throw new Error("Failed to read created service entry");

  let matched_rule: ComputedRule | null = null;
  let warning: string | null = null;

  if (category_key) {
    const rule = await db
      .prepare(`SELECT * FROM maintenance_rules WHERE asset_id = ? AND category_key = ?`)
      .bind(assetId, category_key)
      .first<MaintenanceRuleRow>();
    if (rule) {
      const latestMap = await getLatestHistoryByAssetAndCategory(db, assetId);
      matched_rule = attachComputedRule(rule, latestMap.get(`${assetId}\0${category_key}`) ?? null, today);
    } else {
      warning = `category_key '${category_key}' does not match any maintenance rule on asset '${assetId}'; no rule schedule was advanced.`;
    }
  }

  return { entry, matched_rule, warning };
}

export async function updateServiceEntry(
  db: D1Database,
  entryId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<ServiceHistoryRow> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, SERVICE_PATCH_FIELDS);

  const existing = await db
    .prepare(`SELECT * FROM service_history WHERE id = ?`)
    .bind(entryId)
    .first<ServiceHistoryRow>();
  if (!existing) {
    throw new NotFoundError(`Service entry '${entryId}' not found`);
  }

  const task = "task" in body ? validateRequiredString(body.task, "task", 300) : existing.task;
  const service_date =
    "service_date" in body ? validateRequiredDate(body.service_date, "service_date") : existing.service_date;
  if (service_date > today) {
    throw new ValidationError(`Field 'service_date' cannot be in the future (today is ${today})`);
  }
  const category_key =
    "category_key" in body ? validateOptionalString(body.category_key, "category_key", 64) : existing.category_key;
  const cost_cents =
    "cost_cents" in body ? validateOptionalCostCents(body.cost_cents, "cost_cents") : existing.cost_cents;
  const provider = "provider" in body ? validateOptionalString(body.provider, "provider", 200) : existing.provider;
  const comments = "comments" in body ? validateOptionalString(body.comments, "comments", 4000) : existing.comments;
  const ts = nowIso();

  await db
    .prepare(
      `UPDATE service_history SET
        task = ?, service_date = ?, category_key = ?, cost_cents = ?, provider = ?, comments = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(task, service_date, category_key, cost_cents, provider, comments, ts, entryId)
    .run();

  const updated = await db
    .prepare(`SELECT * FROM service_history WHERE id = ?`)
    .bind(entryId)
    .first<ServiceHistoryRow>();
  if (!updated) throw new Error("Failed to read updated service entry");
  return updated;
}

export async function deleteServiceEntry(db: D1Database, entryId: string): Promise<{ deleted: true; id: string }> {
  const existing = await db
    .prepare(`SELECT id FROM service_history WHERE id = ?`)
    .bind(entryId)
    .first<{ id: string }>();
  if (!existing) {
    throw new NotFoundError(`Service entry '${entryId}' not found`);
  }
  await db.prepare(`DELETE FROM service_history WHERE id = ?`).bind(entryId).run();
  return { deleted: true, id: entryId };
}

export async function createWatchItem(
  db: D1Database,
  assetId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<WatchItemRow> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, WATCH_CREATE_FIELDS);

  const asset = await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(assetId).first<{ id: string }>();
  if (!asset) {
    throw new NotFoundError(`Asset '${assetId}' not found`);
  }

  const title = validateRequiredString(body.title, "title", 200);
  const severity = body.severity === undefined ? "medium" : validateWatchSeverity(body.severity, "severity");
  const status = body.status === undefined ? "open" : validateWatchStatus(body.status, "status");
  const notes = validateOptionalString(body.notes, "notes", 4000);
  const first_noted_date =
    body.first_noted_date === undefined || body.first_noted_date === null || body.first_noted_date === ""
      ? today
      : validateRequiredDate(body.first_noted_date, "first_noted_date");
  const inputResolved = validateOptionalDate(body.resolved_date, "resolved_date");
  const resolved_date = status === "resolved" ? inputResolved ?? today : null;
  const id = newId();
  const ts = nowIso();

  await db
    .prepare(
      `INSERT INTO watch_items (
        id, asset_id, title, severity, status, notes, first_noted_date, resolved_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, assetId, title, severity, status, notes, first_noted_date, resolved_date, ts, ts)
    .run();

  const created = await db.prepare(`SELECT * FROM watch_items WHERE id = ?`).bind(id).first<WatchItemRow>();
  if (!created) throw new Error("Failed to read created watch item");
  return created;
}

export async function updateWatchItem(
  db: D1Database,
  watchId: string,
  rawBody: unknown,
  today = todayChicago()
): Promise<WatchItemRow> {
  const body = assertPlainObject(rawBody);
  rejectUnknownFields(body, WATCH_PATCH_FIELDS);

  const existing = await db.prepare(`SELECT * FROM watch_items WHERE id = ?`).bind(watchId).first<WatchItemRow>();
  if (!existing) {
    throw new NotFoundError(`Watch item '${watchId}' not found`);
  }

  const title = "title" in body ? validateRequiredString(body.title, "title", 200) : existing.title;
  const severity = "severity" in body ? validateWatchSeverity(body.severity, "severity") : existing.severity;
  const status = "status" in body ? validateWatchStatus(body.status, "status") : existing.status;
  const notes = "notes" in body ? validateOptionalString(body.notes, "notes", 4000) : existing.notes;
  const first_noted_date =
    "first_noted_date" in body
      ? validateRequiredDate(body.first_noted_date, "first_noted_date")
      : existing.first_noted_date;

  let resolved_date: string | null;
  if (status === "resolved") {
    const provided = "resolved_date" in body ? validateOptionalDate(body.resolved_date, "resolved_date") : existing.resolved_date;
    resolved_date = provided ?? today;
  } else {
    resolved_date = null;
  }

  const ts = nowIso();
  await db
    .prepare(
      `UPDATE watch_items SET
        title = ?, severity = ?, status = ?, notes = ?, first_noted_date = ?, resolved_date = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(title, severity, status, notes, first_noted_date, resolved_date, ts, watchId)
    .run();

  const updated = await db.prepare(`SELECT * FROM watch_items WHERE id = ?`).bind(watchId).first<WatchItemRow>();
  if (!updated) throw new Error("Failed to read updated watch item");
  return updated;
}

export async function deleteWatchItem(db: D1Database, watchId: string): Promise<{ deleted: true; id: string }> {
  const existing = await db
    .prepare(`SELECT id FROM watch_items WHERE id = ?`)
    .bind(watchId)
    .first<{ id: string }>();
  if (!existing) {
    throw new NotFoundError(`Watch item '${watchId}' not found`);
  }
  await db.prepare(`DELETE FROM watch_items WHERE id = ?`).bind(watchId).run();
  return { deleted: true, id: watchId };
}

export async function listWatchItems(
  db: D1Database,
  filter: { asset_id?: string | null; status?: string | null } = {}
): Promise<Array<WatchItemRow & { asset_name: string }>> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filter.asset_id) {
    where.push("w.asset_id = ?");
    params.push(filter.asset_id);
  } else {
    where.push("a.archived = 0");
  }

  if (filter.status && filter.status !== "all") {
    validateWatchStatus(filter.status, "status");
    where.push("w.status = ?");
    params.push(filter.status);
  }

  const sql = `SELECT w.*, a.name AS asset_name
    FROM watch_items w
    INNER JOIN assets a ON a.id = w.asset_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY CASE w.status WHEN 'open' THEN 0 WHEN 'monitoring' THEN 1 ELSE 2 END,
             CASE w.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
             w.first_noted_date DESC`;
  const { results } = await db.prepare(sql).bind(...params).all<WatchItemRow & { asset_name: string }>();
  return results;
}

export interface HistoryFilter {
  asset_id?: string | null;
  category_key?: string | null;
  year?: string | null;
  q?: string | null;
  limit?: number;
  offset?: number;
}

export async function listHistory(db: D1Database, filter: HistoryFilter = {}): Promise<HistoryResponse> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filter.asset_id) {
    where.push("h.asset_id = ?");
    params.push(filter.asset_id);
  }
  if (filter.category_key) {
    where.push("h.category_key = ?");
    params.push(filter.category_key);
  }
  if (filter.year) {
    if (!/^\d{4}$/.test(filter.year)) {
      throw new ValidationError("Field 'year' must be a 4-digit year (YYYY)");
    }
    where.push("substr(h.service_date, 1, 4) = ?");
    params.push(filter.year);
  }
  if (filter.q && filter.q.trim()) {
    const like = `%${filter.q.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(h.task) LIKE ? OR LOWER(COALESCE(h.provider, '')) LIKE ? OR LOWER(COALESCE(h.comments, '')) LIKE ?)`
    );
    params.push(like, like, like);
  }

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  const limit = Math.max(1, Math.min(200, Math.floor(filter.limit ?? 50)));
  const offset = Math.max(0, Math.floor(filter.offset ?? 0));

  const [entriesRes, totalsRes, byYearRes] = await Promise.all([
    db
      .prepare(
        `SELECT h.*, a.name AS asset_name
         FROM service_history h
         INNER JOIN assets a ON a.id = h.asset_id
         ${whereSql}
         ORDER BY h.service_date DESC, h.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all<HistoryListItem>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(h.cost_cents), 0) AS total_cost_cents
         FROM service_history h
         INNER JOIN assets a ON a.id = h.asset_id
         ${whereSql}`
      )
      .bind(...params)
      .first<{ cnt: number; total_cost_cents: number }>(),
    db
      .prepare(
        `SELECT substr(h.service_date, 1, 4) AS year,
                COALESCE(SUM(h.cost_cents), 0) AS total_cost_cents,
                COUNT(*) AS entry_count
         FROM service_history h
         INNER JOIN assets a ON a.id = h.asset_id
         ${whereSql}
         GROUP BY substr(h.service_date, 1, 4)
         ORDER BY year DESC`
      )
      .bind(...params)
      .all<{ year: string; total_cost_cents: number; entry_count: number }>(),
  ]);

  return {
    entries: entriesRes.results,
    total_count: totalsRes?.cnt ?? 0,
    total_cost_cents: totalsRes?.total_cost_cents ?? 0,
    cost_by_year: byYearRes.results,
  };
}

export async function exportAllJson(db: D1Database): Promise<{
  schema_version: number;
  exported_at: string;
  assets: AssetRow[];
  maintenance_rules: MaintenanceRuleRow[];
  service_history: ServiceHistoryRow[];
  watch_items: WatchItemRow[];
  house_layout: HouseLayout | null;
}> {
  const [assets, rules, history, watch, layout] = await Promise.all([
    db.prepare(`SELECT * FROM assets ORDER BY id ASC`).all<AssetRow>(),
    db.prepare(`SELECT * FROM maintenance_rules ORDER BY asset_id ASC, category_key ASC`).all<MaintenanceRuleRow>(),
    db.prepare(`SELECT * FROM service_history ORDER BY service_date DESC, id ASC`).all<ServiceHistoryRow>(),
    db.prepare(`SELECT * FROM watch_items ORDER BY asset_id ASC, first_noted_date DESC, id ASC`).all<WatchItemRow>(),
    getHouseLayout(db),
  ]);

  return {
    schema_version: 1,
    exported_at: nowIso(),
    assets: assets.results,
    maintenance_rules: rules.results,
    service_history: history.results,
    watch_items: watch.results,
    house_layout: layout,
  };
}

export async function exportHistoryCsv(db: D1Database): Promise<string> {
  const { results } = await db
    .prepare(
      `SELECT h.asset_id, a.name AS asset_name, h.service_date, h.task,
              h.category_key, h.cost_cents, h.provider, h.comments
       FROM service_history h
       INNER JOIN assets a ON a.id = h.asset_id
       ORDER BY h.service_date DESC, h.created_at DESC`
    )
    .all<{
      asset_id: string;
      asset_name: string;
      service_date: string;
      task: string;
      category_key: string | null;
      cost_cents: number | null;
      provider: string | null;
      comments: string | null;
    }>();

  const header = "asset_id,asset_name,service_date,task,category_key,cost_dollars,provider,comments";
  const lines = [header];
  for (const r of results) {
    const costDollars = r.cost_cents === null ? "" : (r.cost_cents / 100).toFixed(2);
    lines.push(
      [
        csvEscape(r.asset_id),
        csvEscape(r.asset_name),
        csvEscape(r.service_date),
        csvEscape(r.task),
        csvEscape(r.category_key),
        csvEscape(costDollars),
        csvEscape(r.provider),
        csvEscape(r.comments),
      ].join(",")
    );
  }
  return lines.join("\n") + "\n";
}
