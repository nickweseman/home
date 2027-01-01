import type { D1Database } from "@cloudflare/workers-types";
import { parseHouseConfig } from "../../src/house3d/config";
import type { HouseLayout } from "../../shared/types";
import type { Env } from "./env";
import { handleApiError, readJsonBody } from "./http";
import { ConflictError, ValidationError } from "../../shared/validation";

const MAX_BYTES = 256 * 1024;
const CHANGED = "The layout was changed on another device";

export async function getHouseLayout(db: D1Database): Promise<HouseLayout | null> {
  const row = await db.prepare(`SELECT config, revision, updated_at FROM house_layout WHERE id = 'main'`)
    .first<{ config: string; revision: string; updated_at: string }>();
  return row ? { config: JSON.parse(row.config) as unknown, revision: row.revision, updated_at: row.updated_at } : null;
}

/** `base_revision` is what the caller last read (null for none), so a stale device cannot overwrite a newer layout. */
export async function saveHouseLayout(db: D1Database, body: unknown): Promise<HouseLayout> {
  const { config, base_revision: base } = (body ?? {}) as { config?: unknown; base_revision?: unknown };
  if (base !== null && typeof base !== "string") throw new ValidationError("base_revision must be text or null");
  const parsed = parseHouseConfig(config);
  if (!parsed.ok) throw new ValidationError(`House config is not valid: ${parsed.errors.slice(0, 5).join("; ")}`);
  const text = JSON.stringify(parsed.config);
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new ValidationError("House config is too large");

  // Random rather than counted, so a deleted and recreated layout never reuses a revision.
  const revision = crypto.randomUUID(), updated_at = new Date().toISOString();
  const res = base === null
    ? await db.prepare(`INSERT INTO house_layout (id, config, revision, updated_at) VALUES ('main', ?, ?, ?) ON CONFLICT (id) DO NOTHING`).bind(text, revision, updated_at).run()
    : await db.prepare(`UPDATE house_layout SET config = ?, revision = ?, updated_at = ? WHERE id = 'main' AND revision = ?`).bind(text, revision, updated_at, base).run();
  if (!res.meta.changes) throw new ConflictError(CHANGED);
  return { config: parsed.config, revision, updated_at };
}

export async function deleteHouseLayout(db: D1Database, revision: string | null): Promise<void> {
  if (!revision) throw new ValidationError("revision is required");
  const res = await db.prepare(`DELETE FROM house_layout WHERE id = 'main' AND revision = ?`).bind(revision).run();
  if (!res.meta.changes) throw new ConflictError(CHANGED);
}

/** GET, PUT and DELETE for /api/house-layout. */
export async function handleHouseLayout(env: Env, request: Request): Promise<Response> {
  try {
    let layout: HouseLayout | null = null;
    if (request.method === "PUT") layout = await saveHouseLayout(env.DB, await readJsonBody(request));
    else if (request.method === "DELETE") await deleteHouseLayout(env.DB, new URL(request.url).searchParams.get("revision"));
    else layout = await getHouseLayout(env.DB);
    return Response.json({ layout }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}
