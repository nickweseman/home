export type AssetCategory = "system" | "appliance" | "smart" | "location";
export type MaintenanceStatus = "overdue" | "due_soon" | "unknown" | "ok";
export type WatchSeverity = "high" | "medium" | "low";
export type WatchStatus = "open" | "monitoring" | "resolved";

export interface AssetRow {
  id: string;
  name: string;
  category: AssetCategory;
  room: string | null;
  manufacturer: string | null;
  model: string | null;
  serial: string | null;
  install_date: string | null;
  manufacture_date: string | null;
  expected_life_years: number | null;
  warranty_until: string | null;
  warranty_notes: string | null;
  manual_url: string | null;
  notes: string | null;
  model_object_name: string;
  archived: number;
  created_at: string;
  updated_at: string;
}

export interface MaintenanceRuleRow {
  id: string;
  asset_id: string;
  category_key: string;
  title: string;
  interval_months: number;
  baseline_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceHistoryRow {
  id: string;
  asset_id: string;
  task: string;
  service_date: string;
  category_key: string | null;
  cost_cents: number | null;
  provider: string | null;
  comments: string | null;
  created_at: string;
  updated_at: string;
}

export interface WatchItemRow {
  id: string;
  asset_id: string;
  title: string;
  severity: WatchSeverity;
  status: WatchStatus;
  notes: string | null;
  first_noted_date: string;
  resolved_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComputedRule extends MaintenanceRuleRow {
  status: MaintenanceStatus;
  last_done: string | null;
  next_due: string | null;
  days_remaining: number | null;
}

export interface ComputedAge {
  source: "installed" | "manufactured";
  source_date: string;
  years: number;
  months: number;
  label: string;
  estimated_remaining_years: number | null;
  estimated_remaining_months: number | null;
  estimated_remaining_label: string | null;
}

export interface ComputedWarranty {
  state: "active" | "expired";
  until: string;
  label: string;
}

export interface AssetListItem extends Omit<AssetRow, "archived"> {
  archived: boolean;
  status: MaintenanceStatus | null;
  show_status_badge: boolean;
  open_watch_count: number;
  next_due: string | null;
}

export interface AssetDetail extends AssetListItem {
  rules: ComputedRule[];
  watch_items: WatchItemRow[];
  service_history: ServiceHistoryRow[];
  age: ComputedAge | null;
  warranty: ComputedWarranty | null;
  history_total_count: number;
  watch_total_count: number;
}

export interface AttentionRuleItem {
  rule_id: string;
  asset_id: string;
  asset_name: string;
  category_key: string;
  rule_title: string;
  status: MaintenanceStatus;
  last_done: string | null;
  next_due: string | null;
  days_remaining: number | null;
}

export interface SummaryResponse {
  counts: {
    overdue: number;
    due_soon: number;
    unknown: number;
    ok: number;
    total_assets: number;
  };
  open_watch_count: number;
  overdue_rules: AttentionRuleItem[];
  due_soon_rules: AttentionRuleItem[];
}

export interface HistoryListItem extends ServiceHistoryRow {
  asset_name: string;
}

export interface HistoryResponse {
  entries: HistoryListItem[];
  total_count: number;
  total_cost_cents: number;
  cost_by_year: Array<{ year: string; total_cost_cents: number; entry_count: number }>;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

/** The owner's saved 3D layout. `config` is validated by parseHouseConfig on both ends. */
export interface HouseLayout {
  config: unknown;
  revision: string;
  updated_at: string;
}
