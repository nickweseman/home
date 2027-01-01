import type {
  ApiErrorBody,
  AssetDetail,
  AssetListItem,
  ComputedRule,
  HistoryResponse,
  HouseLayout,
  ServiceHistoryRow,
  SummaryResponse,
  WatchItemRow,
} from "../shared/types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const errBody = parsed as ApiErrorBody | null;
    const code = errBody?.error?.code ?? "HTTP_ERROR";
    const message = errBody?.error?.message ?? `Request failed (${res.status})`;
    throw new ApiClientError(res.status, code, message);
  }
  return parsed as T;
}

export function fetchSummary(): Promise<SummaryResponse> {
  return apiFetch<SummaryResponse>("/api/summary");
}

export function fetchAssets(params: {
  status?: string;
  category?: string;
  room?: string;
  q?: string;
  include_archived?: boolean;
}): Promise<AssetListItem[]> {
  const sp = new URLSearchParams();
  if (params.status) sp.set("status", params.status);
  if (params.category) sp.set("category", params.category);
  if (params.room) sp.set("room", params.room);
  if (params.q) sp.set("q", params.q);
  if (params.include_archived) sp.set("include_archived", "true");
  const qs = sp.toString();
  return apiFetch<AssetListItem[]>(`/api/assets${qs ? `?${qs}` : ""}`);
}

export function fetchAssetDetail(id: string): Promise<AssetDetail> {
  return apiFetch<AssetDetail>(`/api/assets/${encodeURIComponent(id)}`);
}

export function createAssetApi(body: Record<string, unknown>): Promise<AssetDetail> {
  return apiFetch<AssetDetail>("/api/assets", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchAssetApi(id: string, body: Record<string, unknown>): Promise<AssetDetail> {
  return apiFetch<AssetDetail>(`/api/assets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteAssetApi(id: string): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(`/api/assets/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function createRuleApi(assetId: string, body: Record<string, unknown>): Promise<ComputedRule> {
  return apiFetch<ComputedRule>(`/api/assets/${encodeURIComponent(assetId)}/rules`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchRuleApi(ruleId: string, body: Record<string, unknown>): Promise<ComputedRule> {
  return apiFetch<ComputedRule>(`/api/rules/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteRuleApi(ruleId: string): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(`/api/rules/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
  });
}

export function createServiceApi(
  assetId: string,
  body: Record<string, unknown>
): Promise<{ entry: ServiceHistoryRow; matched_rule: ComputedRule | null; warning: string | null }> {
  return apiFetch(`/api/assets/${encodeURIComponent(assetId)}/service`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchServiceApi(entryId: string, body: Record<string, unknown>): Promise<ServiceHistoryRow> {
  return apiFetch<ServiceHistoryRow>(`/api/service/${encodeURIComponent(entryId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteServiceApi(entryId: string): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(`/api/service/${encodeURIComponent(entryId)}`, {
    method: "DELETE",
  });
}

export function createWatchApi(assetId: string, body: Record<string, unknown>): Promise<WatchItemRow> {
  return apiFetch<WatchItemRow>(`/api/assets/${encodeURIComponent(assetId)}/watch`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchWatchApi(watchId: string, body: Record<string, unknown>): Promise<WatchItemRow> {
  return apiFetch<WatchItemRow>(`/api/watch/${encodeURIComponent(watchId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteWatchApi(watchId: string): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(`/api/watch/${encodeURIComponent(watchId)}`, {
    method: "DELETE",
  });
}

export function fetchHistory(params: {
  asset_id?: string;
  year?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<HistoryResponse> {
  const sp = new URLSearchParams();
  if (params.asset_id) sp.set("asset_id", params.asset_id);
  if (params.year) sp.set("year", params.year);
  if (params.q) sp.set("q", params.q);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return apiFetch<HistoryResponse>(`/api/history${qs ? `?${qs}` : ""}`);
}

export async function fetchHouseLayout(): Promise<HouseLayout | null> {
  return (await apiFetch<{ layout: HouseLayout | null }>("/api/house-layout", { cache: "no-store" })).layout;
}

export async function putHouseLayout(config: unknown, baseRevision: string | null): Promise<HouseLayout> {
  const body = JSON.stringify({ config, base_revision: baseRevision });
  return (await apiFetch<{ layout: HouseLayout }>("/api/house-layout", { method: "PUT", body })).layout;
}

export async function deleteHouseLayout(revision: string): Promise<void> {
  await apiFetch(`/api/house-layout?revision=${encodeURIComponent(revision)}`, { method: "DELETE" });
}
