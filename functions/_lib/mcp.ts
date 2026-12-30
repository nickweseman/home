import type { D1Database } from "@cloudflare/workers-types";
import { BUILD_SHA } from "../../shared/buildMeta";
import { todayChicago } from "../../shared/status";
import {
  assertPlainObject,
  ConflictError,
  NotFoundError,
  rejectUnknownFields,
  slugify,
  ValidationError,
} from "../../shared/validation";
import { authenticateMcpRequest, buildWwwAuthenticate, type AuthContext } from "./auth";
import type { Env } from "./env";
import {
  createAsset,
  createRule,
  createServiceEntry,
  createWatchItem,
  getAssetDetail,
  listAssets,
  listHistory,
  listMaintenanceRules,
  listWatchItems,
  updateAsset,
  updateRule,
  updateWatchItem,
} from "./repo";

export const MCP_PROTOCOL_VERSION = "2025-03-26";

interface McpToolDef {
  name: string;
  description: string;
  scope: "home:read" | "home:write";
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: readonly McpToolDef[] = [
  {
    name: "list_assets",
    description: "List home assets with computed maintenance status, next due date, and open watch count.",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["overdue", "due_soon", "unknown", "ok"] },
        category: { type: "string", enum: ["system", "appliance", "smart", "location"] },
        room: { type: "string" },
        include_archived: { type: "boolean" },
      },
    },
  },
  {
    name: "get_asset",
    description:
      "Get full detail for a single asset by exact id or unambiguous partial name match, including rules, watch items, service history, age, and warranty.",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["asset_id"],
      properties: {
        asset_id: { type: "string", description: "Exact asset slug id or unambiguous partial asset name" },
      },
    },
  },
  {
    name: "get_maintenance_summary",
    description:
      "Get per-asset maintenance rule statuses with last_done, next_due, and days_remaining. Filter by status_filter (needs_attention = overdue + due_soon).",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        status_filter: {
          type: "string",
          enum: ["all", "overdue", "due_soon", "needs_attention", "ok", "unknown"],
        },
      },
    },
  },
  {
    name: "list_service_history",
    description: "List service history entries (newest first) with filtered total_cost_cents.",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        asset_id: { type: "string" },
        category_key: { type: "string" },
        year: { type: "string", description: "4-digit year (YYYY)" },
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: "list_watch_items",
    description: "List watch items with asset name, optionally filtered by asset_id and status.",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        asset_id: { type: "string" },
        status: { type: "string", enum: ["all", "open", "monitoring", "resolved"] },
      },
    },
  },
  {
    name: "list_maintenance_rules",
    description: "List maintenance rules with computed status, optionally filtered by asset_id.",
    scope: "home:read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        asset_id: { type: "string" },
      },
    },
  },
  {
    name: "upsert_asset",
    description: "Create a new asset or update an existing asset (id is immutable on update).",
    scope: "home:write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name", "category"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        category: { type: "string", enum: ["system", "appliance", "smart", "location"] },
        room: { type: ["string", "null"] },
        manufacturer: { type: ["string", "null"] },
        model: { type: ["string", "null"] },
        serial: { type: ["string", "null"] },
        install_date: { type: ["string", "null"] },
        manufacture_date: { type: ["string", "null"] },
        expected_life_years: { type: ["integer", "null"] },
        warranty_until: { type: ["string", "null"] },
        warranty_notes: { type: ["string", "null"] },
        manual_url: { type: ["string", "null"] },
        notes: { type: ["string", "null"] },
        model_object_name: { type: ["string", "null"] },
        archived: { type: "boolean" },
      },
    },
  },
  {
    name: "log_service_entry",
    description:
      "Log a completed service entry on an asset. Accepts cost_dollars (max 2 decimal places, stored as integer cents). Returns the created entry and matched rule status or warning.",
    scope: "home:write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["asset_id", "task"],
      properties: {
        asset_id: { type: "string" },
        task: { type: "string" },
        service_date: { type: "string", description: "YYYY-MM-DD (defaults to today America/Chicago)" },
        category_key: { type: ["string", "null"] },
        cost_dollars: { type: ["number", "null"], description: "Non-negative USD amount, max 2 decimal places" },
        provider: { type: ["string", "null"] },
        comments: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "upsert_watch_item",
    description: "Create a watch item or update an existing watch item by id.",
    scope: "home:write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["asset_id", "title"],
      properties: {
        id: { type: "string" },
        asset_id: { type: "string" },
        title: { type: "string" },
        severity: { type: "string", enum: ["high", "medium", "low"] },
        status: { type: "string", enum: ["open", "monitoring", "resolved"] },
        notes: { type: ["string", "null"] },
        first_noted_date: { type: "string" },
        resolved_date: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "upsert_maintenance_rule",
    description: "Create a maintenance rule or update an existing rule by id or (asset_id, category_key).",
    scope: "home:write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["asset_id", "category_key", "title", "interval_months"],
      properties: {
        id: { type: "string" },
        asset_id: { type: "string" },
        category_key: { type: "string" },
        title: { type: "string" },
        interval_months: { type: "integer", minimum: 1 },
        baseline_date: { type: ["string", "null"] },
        notes: { type: ["string", "null"] },
      },
    },
  },
];

const TOOL_MAP = new Map(MCP_TOOLS.map((t) => [t.name, t]));

function dollarsNumberToCents(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new ValidationError("Field 'cost_dollars' must be a non-negative number or null");
  }
  const scaled = Math.round(value * 100);
  if (Math.abs(value * 100 - scaled) > 1e-6) {
    throw new ValidationError("Field 'cost_dollars' must have at most 2 decimal places");
  }
  return scaled;
}

async function resolveAssetIdOrPartialName(db: D1Database, input: string): Promise<string> {
  const query = input.trim();
  if (!query) throw new ValidationError("Field 'asset_id' must be a non-empty string");

  const exact = await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(query).first<{ id: string }>();
  if (exact) return exact.id;

  const { results } = await db
    .prepare(
      `SELECT id, name FROM assets
       WHERE LOWER(name) LIKE ? OR LOWER(id) LIKE ?
       ORDER BY name COLLATE NOCASE ASC`
    )
    .bind(`%${query.toLowerCase()}%`, `%${query.toLowerCase()}%`)
    .all<{ id: string; name: string }>();

  if (results.length === 0) {
    throw new NotFoundError(`Asset '${query}' not found`);
  }
  if (results.length > 1) {
    const candidates = results.map((r) => `${r.id} (${r.name})`).join(", ");
    throw new ValidationError(`Ambiguous asset '${query}'. Matching candidates: ${candidates}`);
  }
  return results[0].id;
}

async function executeTool(
  db: D1Database,
  toolName: string,
  rawArgs: unknown,
  today: string
): Promise<unknown> {
  const args = rawArgs === undefined ? {} : assertPlainObject(rawArgs, "arguments");

  switch (toolName) {
    case "list_assets": {
      rejectUnknownFields(args, new Set(["status", "category", "room", "include_archived"]));
      return listAssets(
        db,
        {
          status: typeof args.status === "string" ? args.status : undefined,
          category: typeof args.category === "string" ? args.category : undefined,
          room: typeof args.room === "string" ? args.room : undefined,
          include_archived: Boolean(args.include_archived),
        },
        today
      );
    }

    case "get_asset": {
      rejectUnknownFields(args, new Set(["asset_id"]));
      if (typeof args.asset_id !== "string") {
        throw new ValidationError("Field 'asset_id' is required and must be a string");
      }
      const resolvedId = await resolveAssetIdOrPartialName(db, args.asset_id);
      return getAssetDetail(db, resolvedId, 100, today);
    }

    case "get_maintenance_summary": {
      rejectUnknownFields(args, new Set(["status_filter"]));
      const filter = typeof args.status_filter === "string" ? args.status_filter : "all";
      const allowed = ["all", "overdue", "due_soon", "needs_attention", "ok", "unknown"];
      if (!allowed.includes(filter)) {
        throw new ValidationError(`Field 'status_filter' must be one of: ${allowed.join(", ")}`);
      }
      const allRules = await listMaintenanceRules(db, null, today);
      const filtered = allRules.filter((r) => {
        if (filter === "all") return true;
        if (filter === "needs_attention") return r.status === "overdue" || r.status === "due_soon";
        return r.status === filter;
      });
      return {
        status_filter: filter,
        as_of: today,
        rule_count: filtered.length,
        rules: filtered.map((r) => ({
          rule_id: r.id,
          asset_id: r.asset_id,
          asset_name: r.asset_name,
          category_key: r.category_key,
          title: r.title,
          interval_months: r.interval_months,
          status: r.status,
          last_done: r.last_done,
          next_due: r.next_due,
          days_remaining: r.days_remaining,
        })),
      };
    }

    case "list_service_history": {
      rejectUnknownFields(args, new Set(["asset_id", "category_key", "year", "query", "limit"]));
      return listHistory(db, {
        asset_id: typeof args.asset_id === "string" ? args.asset_id : undefined,
        category_key: typeof args.category_key === "string" ? args.category_key : undefined,
        year: typeof args.year === "string" ? args.year : undefined,
        q: typeof args.query === "string" ? args.query : undefined,
        limit: typeof args.limit === "number" ? args.limit : 50,
      });
    }

    case "list_watch_items": {
      rejectUnknownFields(args, new Set(["asset_id", "status"]));
      return listWatchItems(db, {
        asset_id: typeof args.asset_id === "string" ? args.asset_id : undefined,
        status: typeof args.status === "string" ? args.status : "all",
      });
    }

    case "list_maintenance_rules": {
      rejectUnknownFields(args, new Set(["asset_id"]));
      return listMaintenanceRules(db, typeof args.asset_id === "string" ? args.asset_id : null, today);
    }

    case "upsert_asset": {
      const targetId =
        typeof args.id === "string" && args.id.trim()
          ? args.id.trim()
          : typeof args.name === "string"
            ? slugify(args.name)
            : "";
      const existing = targetId
        ? await db.prepare(`SELECT id FROM assets WHERE id = ?`).bind(targetId).first<{ id: string }>()
        : null;
      if (existing) {
        const patchBody = { ...args };
        delete patchBody.id;
        return updateAsset(db, existing.id, patchBody, today);
      }
      const createBody = { ...args };
      delete createBody.archived;
      return createAsset(db, createBody, today);
    }

    case "log_service_entry": {
      rejectUnknownFields(
        args,
        new Set(["asset_id", "task", "service_date", "category_key", "cost_dollars", "provider", "comments"])
      );
      if (typeof args.asset_id !== "string") {
        throw new ValidationError("Field 'asset_id' is required and must be a string");
      }
      const cost_cents = dollarsNumberToCents(args.cost_dollars);
      return createServiceEntry(
        db,
        args.asset_id,
        {
          task: args.task,
          service_date: args.service_date,
          category_key: args.category_key,
          cost_cents,
          provider: args.provider,
          comments: args.comments,
        },
        today
      );
    }

    case "upsert_watch_item": {
      rejectUnknownFields(
        args,
        new Set(["id", "asset_id", "title", "severity", "status", "notes", "first_noted_date", "resolved_date"])
      );
      if (typeof args.id === "string" && args.id.trim()) {
        const patchBody = { ...args };
        delete patchBody.id;
        delete patchBody.asset_id;
        return updateWatchItem(db, args.id.trim(), patchBody, today);
      }
      if (typeof args.asset_id !== "string") {
        throw new ValidationError("Field 'asset_id' is required and must be a string");
      }
      const createBody = { ...args };
      delete createBody.id;
      delete createBody.asset_id;
      return createWatchItem(db, args.asset_id, createBody, today);
    }

    case "upsert_maintenance_rule": {
      rejectUnknownFields(
        args,
        new Set(["id", "asset_id", "category_key", "title", "interval_months", "baseline_date", "notes"])
      );
      if (typeof args.asset_id !== "string") {
        throw new ValidationError("Field 'asset_id' is required and must be a string");
      }
      let existingRuleId: string | null = null;
      if (typeof args.id === "string" && args.id.trim()) {
        const found = await db
          .prepare(`SELECT id FROM maintenance_rules WHERE id = ?`)
          .bind(args.id.trim())
          .first<{ id: string }>();
        if (found) existingRuleId = found.id;
      } else if (typeof args.category_key === "string") {
        const found = await db
          .prepare(`SELECT id FROM maintenance_rules WHERE asset_id = ? AND category_key = ?`)
          .bind(args.asset_id, args.category_key)
          .first<{ id: string }>();
        if (found) existingRuleId = found.id;
      }

      if (existingRuleId) {
        const patchBody = { ...args };
        delete patchBody.id;
        delete patchBody.asset_id;
        return updateRule(db, existingRuleId, patchBody, today);
      }
      const createBody = { ...args };
      delete createBody.asset_id;
      return createRule(db, args.asset_id, createBody, today);
    }

    default:
      throw new NotFoundError(`Unknown tool '${toolName}'`);
  }
}

function jsonRpcResult(id: unknown, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id, result });
}

function jsonRpcError(id: unknown, code: number, message: string, status = 200, headers?: HeadersInit): Response {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status, headers });
}

export async function handleMcpRequest(
  env: Env,
  request: Request,
  options: { now?: Date; today?: string } = {}
): Promise<Response> {
  const now = options.now ?? new Date();
  const today = options.today ?? todayChicago(now);

  // Auth gate first (dual auth: static bearer OR OAuth 2.1 access token)
  const auth: AuthContext | null = await authenticateMcpRequest(env, request, now);
  if (!auth) {
    return Response.json(
      { error: { code: "UNAUTHORIZED", message: "Missing or invalid Bearer token" } },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": buildWwwAuthenticate(env),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = assertPlainObject(parsed, "JSON-RPC request");
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON", 400);
  }

  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return jsonRpcError(body.id, -32600, "Invalid Request: expected jsonrpc 2.0 and string method", 400);
  }

  const id = body.id;
  const method = body.method;

  if (method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }

  if (method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: {},
      },
      serverInfo: {
        name: "home",
        version: BUILD_SHA,
      },
    });
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, {
      tools: MCP_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    });
  }

  if (method === "tools/call") {
    const params = body.params ? assertPlainObject(body.params, "params") : {};
    const toolName = typeof params.name === "string" ? params.name : "";
    const toolDef = TOOL_MAP.get(toolName);
    if (!toolDef) {
      return jsonRpcError(id, -32602, `Unknown tool: '${toolName}'`);
    }

    if (!auth.scopes.has(toolDef.scope)) {
      return jsonRpcError(
        id,
        -32003,
        `Insufficient scope: tool '${toolName}' requires '${toolDef.scope}'`,
        403,
        {
          "WWW-Authenticate": buildWwwAuthenticate(env, `error="insufficient_scope", scope="${toolDef.scope}"`),
        }
      );
    }

    try {
      const data = await executeTool(env.DB, toolName, params.arguments, today);
      return jsonRpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      });
    } catch (err) {
      const code =
        err instanceof ValidationError
          ? err.code
          : err instanceof NotFoundError
            ? err.code
            : err instanceof ConflictError
              ? err.code
              : "INTERNAL_ERROR";
      const message = err instanceof Error ? err.message : "Tool execution failed";
      return jsonRpcResult(id, {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ error: { code, message } }) }],
      });
    }
  }

  return jsonRpcError(id, -32601, `Method not found: '${method}'`);
}
