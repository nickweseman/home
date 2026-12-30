import type { Env } from "./env";
import {
  constantTimeEqual,
  getMcpResourceUrl,
  getPublicOrigin,
  randomToken,
  sha256Base64Url,
  sha256Hex,
  SUPPORTED_SCOPES,
} from "./auth";

export const MAX_DCR_CLIENTS = 50;
export const DCR_RATE_LIMIT_PER_HOUR = 10;
export const AUTH_CODE_TTL_SECONDS = 10 * 60; // 10 minutes
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const CSRF_COOKIE_NAME = "home_oauth_csrf";

export interface OAuthClientRecord {
  client_id: string;
  client_secret_hash: string | null;
  redirect_uris: string[];
  client_name: string;
}

export function buildProtectedResourceMetadata(env: Env) {
  const origin = getPublicOrigin(env);
  return {
    resource: getMcpResourceUrl(env),
    authorization_servers: [origin],
    scopes_supported: [...SUPPORTED_SCOPES],
    bearer_methods_supported: ["header"],
  };
}

export function buildAuthorizationServerMetadata(env: Env) {
  const origin = getPublicOrigin(env);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [...SUPPORTED_SCOPES],
  };
}

function isValidRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.hash) return false;
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function registerDcrClient(
  env: Env,
  request: Request,
  rawBody: unknown,
  now: Date = new Date()
): Promise<Response> {
  // Rate limit by client IP hash
  const clientIp =
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "local";
  const ipHash = await sha256Hex(clientIp);
  const windowStart = Math.floor(now.getTime() / (60 * 60 * 1000));

  const rateRow = await env.DB.prepare(
    `SELECT count FROM oauth_register_rate WHERE ip_hash = ? AND window_start = ?`
  )
    .bind(ipHash, windowStart)
    .first<{ count: number }>();

  if (rateRow && rateRow.count >= DCR_RATE_LIMIT_PER_HOUR) {
    return Response.json(
      { error: "too_many_requests", error_description: "Client registration rate limit exceeded" },
      { status: 429 }
    );
  }

  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM oauth_clients`).first<{ cnt: number }>();
  if ((totalRow?.cnt ?? 0) >= MAX_DCR_CLIENTS) {
    return Response.json(
      { error: "access_denied", error_description: `Maximum registered OAuth clients (${MAX_DCR_CLIENTS}) reached` },
      { status: 403 }
    );
  }

  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return Response.json({ error: "invalid_client_metadata", error_description: "Expected JSON object" }, { status: 400 });
  }
  const body = rawBody as Record<string, unknown>;
  const redirectUris = body.redirect_uris;
  if (!Array.isArray(redirectUris) || redirectUris.length === 0 || redirectUris.length > 10) {
    return Response.json(
      { error: "invalid_redirect_uri", error_description: "redirect_uris must be a non-empty array (max 10)" },
      { status: 400 }
    );
  }
  const validatedUris: string[] = [];
  for (const u of redirectUris) {
    if (typeof u !== "string" || !isValidRedirectUri(u)) {
      return Response.json(
        { error: "invalid_redirect_uri", error_description: `Invalid redirect_uri: ${String(u)}` },
        { status: 400 }
      );
    }
    validatedUris.push(u);
  }

  const clientName =
    typeof body.client_name === "string" && body.client_name.trim()
      ? body.client_name.trim().slice(0, 120)
      : "MCP Client";
  const authMethod =
    typeof body.token_endpoint_auth_method === "string" ? body.token_endpoint_auth_method : "none";
  if (!["none", "client_secret_post", "client_secret_basic"].includes(authMethod)) {
    return Response.json(
      { error: "invalid_client_metadata", error_description: "Unsupported token_endpoint_auth_method" },
      { status: 400 }
    );
  }

  const clientId = `dcr_${randomToken(16)}`;
  const clientSecret = authMethod === "none" ? null : randomToken(32);
  const clientSecretHash = clientSecret ? await sha256Hex(clientSecret) : null;
  const createdAt = now.toISOString();

  await env.DB.prepare(
    `INSERT INTO oauth_clients (client_id, client_secret_hash, redirect_uris, client_name, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(clientId, clientSecretHash, JSON.stringify(validatedUris), clientName, createdAt)
    .run();

  if (rateRow) {
    await env.DB.prepare(
      `UPDATE oauth_register_rate SET count = count + 1 WHERE ip_hash = ? AND window_start = ?`
    )
      .bind(ipHash, windowStart)
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO oauth_register_rate (ip_hash, window_start, count) VALUES (?, ?, 1)`
    )
      .bind(ipHash, windowStart)
      .run();
  }

  return Response.json(
    {
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      client_name: clientName,
      redirect_uris: validatedUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: authMethod,
    },
    { status: 201 }
  );
}

export async function lookupClient(env: Env, clientId: string): Promise<OAuthClientRecord | null> {
  // Check DCR clients in D1
  const row = await env.DB.prepare(
    `SELECT client_id, client_secret_hash, redirect_uris, client_name FROM oauth_clients WHERE client_id = ?`
  )
    .bind(clientId)
    .first<{
      client_id: string;
      client_secret_hash: string | null;
      redirect_uris: string;
      client_name: string;
    }>();

  if (row) {
    let uris: string[] = [];
    try {
      uris = JSON.parse(row.redirect_uris);
    } catch {
      uris = [];
    }
    return {
      client_id: row.client_id,
      client_secret_hash: row.client_secret_hash,
      redirect_uris: uris,
      client_name: row.client_name,
    };
  }

  // Fallback: optional static client configured via secrets
  const staticId = env.OAUTH_STATIC_CLIENT_ID?.trim();
  if (staticId && constantTimeEqual(clientId, staticId)) {
    return {
      client_id: staticId,
      client_secret_hash: env.OAUTH_STATIC_CLIENT_SECRET_HASH?.trim().toLowerCase() ?? null,
      redirect_uris: [], // validated by isValidRedirectUri for static fallback
      client_name: "Static OAuth Client",
    };
  }

  return null;
}

export function validateClientRedirectUri(client: OAuthClientRecord, redirectUri: string): boolean {
  if (client.redirect_uris.length > 0) {
    return client.redirect_uris.includes(redirectUri);
  }
  return isValidRedirectUri(redirectUri);
}

export function parseRequestedScopes(rawScope: string | null): string[] {
  if (!rawScope || !rawScope.trim()) return ["home:read"];
  const parts = rawScope
    .trim()
    .split(/\s+/)
    .filter((s) => (SUPPORTED_SCOPES as readonly string[]).includes(s));
  if (parts.length === 0) return ["home:read"];
  return Array.from(new Set(parts));
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export async function handleAuthorizeGet(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const responseType = url.searchParams.get("response_type");
  const clientId = url.searchParams.get("client_id") ?? "";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const codeChallenge = url.searchParams.get("code_challenge") ?? "";
  const codeChallengeMethod = url.searchParams.get("code_challenge_method") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const resource = url.searchParams.get("resource") ?? getMcpResourceUrl(env);
  const requestedScopes = parseRequestedScopes(url.searchParams.get("scope"));

  if (responseType !== "code") {
    return new Response("Invalid response_type (must be 'code')", { status: 400 });
  }
  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return new Response("PKCE S256 is required (code_challenge and code_challenge_method=S256)", { status: 400 });
  }
  if (resource !== getMcpResourceUrl(env)) {
    return new Response("Invalid resource parameter", { status: 400 });
  }

  const client = await lookupClient(env, clientId);
  if (!client || !validateClientRedirectUri(client, redirectUri)) {
    return new Response("Invalid client_id or redirect_uri", { status: 400 });
  }

  const csrfToken = randomToken(24);
  const asksWrite = requestedScopes.includes("home:write");
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Approve Home MCP</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f4f6f9; color: #0f172a; margin: 0; padding: 1.5rem; }
    .card { max-width: 460px; margin: 2rem auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.5rem; }
    h1 { margin: 0 0 0.5rem; font-size: 1.25rem; }
    p { color: #475569; font-size: 0.92rem; }
    .scope { display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.65rem; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0.5rem 0; }
    .actions { display: flex; gap: 0.75rem; margin-top: 1.25rem; }
    button { flex: 1; padding: 0.65rem 1rem; border-radius: 8px; font-weight: 600; font-size: 0.95rem; cursor: pointer; border: 1px solid #cbd5e1; background: #fff; }
    button.primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Approve Home MCP</h1>
    <p><strong>${escapeHtml(client.client_name)}</strong> (<span style="font-family:monospace">${escapeHtml(client.client_id)}</span>) wants to access your Home Maintenance Tracker.</p>
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="S256" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
      <input type="hidden" name="resource" value="${escapeHtml(resource)}" />

      <label class="scope">
        <input type="checkbox" name="scope" value="home:read" checked />
        <span><strong>home:read</strong> — Read assets, maintenance status, rules, watch items, and service history.</span>
      </label>
      <label class="scope">
        <input type="checkbox" name="scope" value="home:write" />
        <span><strong>home:write</strong> — Create/update assets, rules, watch items, and log service entries.${asksWrite ? " (Requested by client — unchecked by default)" : ""}</span>
      </label>

      <div class="actions">
        <button type="submit" name="decision" value="deny">Deny</button>
        <button type="submit" name="decision" value="approve" class="primary">Approve</button>
      </div>
    </form>
  </div>
</body>
</html>`;

  const isHttps = request.url.startsWith("https://");
  const cookieAttrs = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}`,
    "Path=/oauth/authorize",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=600",
    ...(isHttps ? ["Secure"] : []),
  ].join("; ");

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": cookieAttrs,
    },
  });
}

export async function handleAuthorizePost(
  env: Env,
  request: Request,
  now: Date = new Date()
): Promise<Response> {
  const form = await request.formData();
  const csrfForm = String(form.get("_csrf") ?? "");
  const csrfCookie = getCookie(request, CSRF_COOKIE_NAME) ?? "";
  if (!csrfForm || !csrfCookie || !constantTimeEqual(csrfForm, csrfCookie)) {
    return new Response("Invalid CSRF token", { status: 403 });
  }

  const clientId = String(form.get("client_id") ?? "");
  const redirectUri = String(form.get("redirect_uri") ?? "");
  const codeChallenge = String(form.get("code_challenge") ?? "");
  const codeChallengeMethod = String(form.get("code_challenge_method") ?? "");
  const state = String(form.get("state") ?? "");
  const resource = String(form.get("resource") ?? getMcpResourceUrl(env));
  const decision = String(form.get("decision") ?? "deny");

  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return new Response("PKCE S256 is required", { status: 400 });
  }
  if (resource !== getMcpResourceUrl(env)) {
    return new Response("Invalid resource parameter", { status: 400 });
  }

  const client = await lookupClient(env, clientId);
  if (!client || !validateClientRedirectUri(client, redirectUri)) {
    return new Response("Invalid client_id or redirect_uri", { status: 400 });
  }

  const dest = new URL(redirectUri);
  if (decision !== "approve") {
    dest.searchParams.set("error", "access_denied");
    if (state) dest.searchParams.set("state", state);
    return Response.redirect(dest.toString(), 302);
  }

  const granted = form
    .getAll("scope")
    .map((s) => String(s))
    .filter((s) => (SUPPORTED_SCOPES as readonly string[]).includes(s));
  const finalScopes = granted.length > 0 ? Array.from(new Set(granted)) : ["home:read"];

  const rawCode = randomToken(32);
  const codeHash = await sha256Hex(rawCode);
  const expiresAt = new Date(now.getTime() + AUTH_CODE_TTL_SECONDS * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO oauth_codes (
      code_hash, client_id, redirect_uri, code_challenge, scope, resource, expires_at, used, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(codeHash, clientId, redirectUri, codeChallenge, finalScopes.join(" "), resource, expiresAt, now.toISOString())
    .run();

  dest.searchParams.set("code", rawCode);
  if (state) dest.searchParams.set("state", state);
  return Response.redirect(dest.toString(), 302);
}

async function parseTokenRequestParams(request: Request): Promise<Record<string, string>> {
  const ct = request.headers.get("Content-Type") ?? "";
  if (ct.includes("application/json")) {
    const text = await request.text();
    if (!text.trim()) return {};
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      if (typeof json !== "object" || json === null || Array.isArray(json)) return {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(json)) {
        if (v !== null && v !== undefined) out[k] = String(v);
      }
      return out;
    } catch {
      return {};
    }
  }
  const text = await request.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function parseBasicAuth(request: Request): { clientId: string; clientSecret: string } | null {
  const auth = request.headers.get("Authorization");
  if (!auth || !auth.startsWith("Basic ")) return null;
  try {
    const decoded = atob(auth.slice(6).trim());
    const idx = decoded.indexOf(":");
    if (idx === -1) return null;
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return null;
  }
}

async function issueTokenPair(
  env: Env,
  clientId: string,
  scope: string,
  familyId: string,
  audience: string,
  now: Date
) {
  const rawAccess = randomToken(32);
  const rawRefresh = randomToken(32);
  const accessHash = await sha256Hex(rawAccess);
  const refreshHash = await sha256Hex(rawRefresh);
  const createdAt = now.toISOString();
  const accessExpires = new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
  const refreshExpires = new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO oauth_tokens (token_hash, client_id, scope, kind, family_id, audience, expires_at, revoked, created_at)
     VALUES (?, ?, ?, 'access', ?, ?, ?, 0, ?)`
  )
    .bind(accessHash, clientId, scope, familyId, audience, accessExpires, createdAt)
    .run();

  await env.DB.prepare(
    `INSERT INTO oauth_tokens (token_hash, client_id, scope, kind, family_id, audience, expires_at, revoked, created_at)
     VALUES (?, ?, ?, 'refresh', ?, ?, ?, 0, ?)`
  )
    .bind(refreshHash, clientId, scope, familyId, audience, refreshExpires, createdAt)
    .run();

  return {
    access_token: rawAccess,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: rawRefresh,
    scope,
  };
}

export async function handleTokenPost(
  env: Env,
  request: Request,
  now: Date = new Date()
): Promise<Response> {
  const params = await parseTokenRequestParams(request);
  const basic = parseBasicAuth(request);
  const clientId = basic?.clientId ?? params.client_id ?? "";
  const clientSecret = basic?.clientSecret ?? params.client_secret ?? "";
  const grantType = params.grant_type ?? "";

  if (!clientId) {
    return Response.json({ error: "invalid_client", error_description: "Missing client_id" }, { status: 401 });
  }
  const client = await lookupClient(env, clientId);
  if (!client) {
    return Response.json({ error: "invalid_client", error_description: "Unknown client_id" }, { status: 401 });
  }
  if (client.client_secret_hash) {
    if (!clientSecret) {
      return Response.json({ error: "invalid_client", error_description: "Missing client_secret" }, { status: 401 });
    }
    const providedHash = await sha256Hex(clientSecret);
    if (!constantTimeEqual(providedHash, client.client_secret_hash)) {
      return Response.json({ error: "invalid_client", error_description: "Invalid client_secret" }, { status: 401 });
    }
  }

  const audience = getMcpResourceUrl(env);

  if (grantType === "authorization_code") {
    const code = params.code ?? "";
    const redirectUri = params.redirect_uri ?? "";
    const codeVerifier = params.code_verifier ?? "";
    if (!code || !redirectUri || !codeVerifier) {
      return Response.json(
        { error: "invalid_request", error_description: "code, redirect_uri, and code_verifier are required" },
        { status: 400 }
      );
    }

    const codeHash = await sha256Hex(code);
    const codeRow = await env.DB.prepare(
      `SELECT * FROM oauth_codes WHERE code_hash = ?`
    )
      .bind(codeHash)
      .first<{
        code_hash: string;
        client_id: string;
        redirect_uri: string;
        code_challenge: string;
        scope: string;
        resource: string;
        expires_at: string;
        used: number;
      }>();

    if (!codeRow) {
      return Response.json({ error: "invalid_grant", error_description: "Invalid authorization code" }, { status: 400 });
    }
    if (codeRow.used !== 0) {
      return Response.json({ error: "invalid_grant", error_description: "Authorization code already used" }, { status: 400 });
    }
    if (codeRow.expires_at <= now.toISOString()) {
      return Response.json({ error: "invalid_grant", error_description: "Authorization code expired" }, { status: 400 });
    }
    if (codeRow.client_id !== clientId || codeRow.redirect_uri !== redirectUri) {
      return Response.json({ error: "invalid_grant", error_description: "Client or redirect_uri mismatch" }, { status: 400 });
    }

    const computedChallenge = await sha256Base64Url(codeVerifier);
    if (!constantTimeEqual(computedChallenge, codeRow.code_challenge)) {
      return Response.json({ error: "invalid_grant", error_description: "PKCE verification failed" }, { status: 400 });
    }

    await env.DB.prepare(`UPDATE oauth_codes SET used = 1 WHERE code_hash = ?`).bind(codeHash).run();
    const familyId = crypto.randomUUID();
    const tokenPayload = await issueTokenPair(env, clientId, codeRow.scope, familyId, codeRow.resource || audience, now);
    return Response.json(tokenPayload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (grantType === "refresh_token") {
    const refreshToken = params.refresh_token ?? "";
    if (!refreshToken) {
      return Response.json({ error: "invalid_request", error_description: "refresh_token is required" }, { status: 400 });
    }
    const tokenHash = await sha256Hex(refreshToken);
    const row = await env.DB.prepare(
      `SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'`
    )
      .bind(tokenHash)
      .first<{
        token_hash: string;
        client_id: string;
        scope: string;
        family_id: string;
        audience: string;
        expires_at: string;
        revoked: number;
      }>();

    if (!row || row.client_id !== clientId) {
      return Response.json({ error: "invalid_grant", error_description: "Invalid refresh token" }, { status: 400 });
    }
    if (row.revoked !== 0) {
      // Reuse of a rotated/revoked refresh token -> revoke entire token family!
      await env.DB.prepare(`UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?`).bind(row.family_id).run();
      return Response.json(
        { error: "invalid_grant", error_description: "Refresh token reuse detected; token family revoked" },
        { status: 400 }
      );
    }
    if (row.expires_at <= now.toISOString()) {
      return Response.json({ error: "invalid_grant", error_description: "Refresh token expired" }, { status: 400 });
    }

    // Rotate: revoke old refresh token and issue new pair in the same family
    await env.DB.prepare(`UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ?`).bind(tokenHash).run();
    const tokenPayload = await issueTokenPair(env, clientId, row.scope, row.family_id, row.audience, now);
    return Response.json(tokenPayload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return Response.json({ error: "unsupported_grant_type", error_description: `Unsupported grant_type '${grantType}'` }, { status: 400 });
}
