import { parseIsoDate } from "./status";
import type { AssetCategory, WatchSeverity, WatchStatus } from "./types";

export class ValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  readonly code = "NOT_FOUND";
  readonly status = 404;
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  readonly code = "CONFLICT";
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CATEGORY_KEY_RE = /^[a-z0-9]+([_-][a-z0-9]+)*$/;
const ASSET_CATEGORIES: readonly AssetCategory[] = ["system", "appliance", "smart", "location"];
const WATCH_SEVERITIES: readonly WatchSeverity[] = ["high", "medium", "low"];
const WATCH_STATUSES: readonly WatchStatus[] = ["open", "monitoring", "resolved"];

export function assertPlainObject(value: unknown, label = "request body"): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError(`Expected JSON object for ${label}`);
  }
  return value as Record<string, unknown>;
}

export function rejectUnknownFields(obj: Record<string, unknown>, allowed: ReadonlySet<string>): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new ValidationError(`Unknown field: '${key}'`);
    }
  }
}

export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return slug;
}

export function validateSlug(value: unknown, field = "id"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64 || !SLUG_RE.test(value)) {
    throw new ValidationError(
      `Field '${field}' must be a lowercase slug matching ^[a-z0-9]+(-[a-z0-9]+)*$ (max 64 chars)`
    );
  }
  return value;
}

export function validateCategoryKey(value: unknown, field = "category_key"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64 || !CATEGORY_KEY_RE.test(value)) {
    throw new ValidationError(
      `Field '${field}' must be a lowercase key matching ^[a-z0-9]+([_-][a-z0-9]+)*$ (max 64 chars)`
    );
  }
  return value;
}

export function validateRequiredString(value: unknown, field: string, maxLen = 200): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationError(`Field '${field}' is required and must be a non-empty string`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new ValidationError(`Field '${field}' must be at most ${maxLen} characters`);
  }
  return trimmed;
}

export function validateOptionalString(value: unknown, field: string, maxLen = 4000): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ValidationError(`Field '${field}' must be a string or null`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLen) {
    throw new ValidationError(`Field '${field}' must be at most ${maxLen} characters`);
  }
  return trimmed;
}

export function validateOptionalDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ValidationError(`Field '${field}' must be a YYYY-MM-DD date string or null`);
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!parseIsoDate(trimmed)) {
    throw new ValidationError(`Field '${field}' must be a valid calendar date in YYYY-MM-DD format`);
  }
  return trimmed;
}

export function validateRequiredDate(value: unknown, field: string): string {
  const parsed = validateOptionalDate(value, field);
  if (!parsed) {
    throw new ValidationError(`Field '${field}' is required and must be a valid YYYY-MM-DD date`);
  }
  return parsed;
}

export function validatePositiveInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new ValidationError(`Field '${field}' must be a positive integer`);
  }
  return value;
}

export function validateOptionalPositiveInt(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return validatePositiveInt(value, field);
}

export function validateOptionalCostCents(value: unknown, field = "cost_cents"): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ValidationError(`Field '${field}' must be a non-negative integer (cents) or null`);
  }
  return value;
}

export function validateOptionalHttpUrl(value: unknown, field = "manual_url"): string | null {
  const str = validateOptionalString(value, field, 2000);
  if (str === null) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new ValidationError(`Field '${field}' must be an http:// or https:// URL`);
    }
    return str;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`Field '${field}' must be a valid http:// or https:// URL`);
  }
}

export function validateAssetCategory(value: unknown, field = "category"): AssetCategory {
  if (typeof value !== "string" || !(ASSET_CATEGORIES as readonly string[]).includes(value)) {
    throw new ValidationError(`Field '${field}' must be one of: ${ASSET_CATEGORIES.join(", ")}`);
  }
  return value as AssetCategory;
}

export function validateWatchSeverity(value: unknown, field = "severity"): WatchSeverity {
  if (typeof value !== "string" || !(WATCH_SEVERITIES as readonly string[]).includes(value)) {
    throw new ValidationError(`Field '${field}' must be one of: ${WATCH_SEVERITIES.join(", ")}`);
  }
  return value as WatchSeverity;
}

export function validateWatchStatus(value: unknown, field = "status"): WatchStatus {
  if (typeof value !== "string" || !(WATCH_STATUSES as readonly string[]).includes(value)) {
    throw new ValidationError(`Field '${field}' must be one of: ${WATCH_STATUSES.join(", ")}`);
  }
  return value as WatchStatus;
}

export function validateOptionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new ValidationError(`Field '${field}' must be a boolean`);
  }
  return value;
}
