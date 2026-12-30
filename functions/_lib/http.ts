import { ConflictError, NotFoundError, ValidationError } from "../../shared/validation";
import type { ApiErrorBody } from "../../shared/types";

export function jsonError(status: number, code: string, message: string): Response {
  const body: ApiErrorBody = { error: { code, message } };
  return Response.json(body, { status });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) {
    throw new ValidationError("Request body must be valid JSON");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError("Request body contains invalid JSON");
  }
}

export function handleApiError(err: unknown): Response {
  if (err instanceof ValidationError) {
    return jsonError(err.status, err.code, err.message);
  }
  if (err instanceof NotFoundError) {
    return jsonError(err.status, err.code, err.message);
  }
  if (err instanceof ConflictError) {
    return jsonError(err.status, err.code, err.message);
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return jsonError(500, "INTERNAL_ERROR", message);
}

export function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
