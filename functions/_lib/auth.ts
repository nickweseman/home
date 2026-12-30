import type { Env } from "./env";

export const DEFAULT_PUBLIC_ORIGIN = "https://home.nickweseman.com";
export const SUPPORTED_SCOPES = ["home:read", "home:write"] as const;
export type HomeScope = (typeof SUPPORTED_SCOPES)[number];

export interface AuthContext {
  kind: "bearer" | "oauth";
  clientId?: string;
  scopes: ReadonlySet<string>;
}

export function getPublicOrigin(env: Env): string {
  const configured = env.PUBLIC_ORIGIN?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return DEFAULT_PUBLIC_ORIGIN;
}

export function getMcpResourceUrl(env: Env): string {
  return `${getPublicOrigin(env)}/mcp`;
}

export function getProtectedResourceMetadataUrl(env: Env): string {
  return `${getPublicOrigin(env)}/.well-known/oauth-protected-resource`;
}

export function buildWwwAuthenticate(env: Env, extra?: string): string {
  const base = `Bearer resource_metadata="${getProtectedResourceMetadataUrl(env)}"`;
  return extra ? `${base}, ${extra}` : base;
}

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = await sha256Bytes(input);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function sha256Base64Url(input: string): Promise<string> {
  const bytes = await sha256Bytes(input);
  return bytesToBase64Url(bytes);
}

export function randomToken(numBytes = 32): string {
  const bytes = new Uint8Array(numBytes);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const x = i < aBytes.length ? aBytes[i] : 0;
    const y = i < bBytes.length ? bBytes[i] : 0;
    diff |= x ^ y;
  }
  return diff === 0;
}

export async function authenticateMcpRequest(
  env: Env,
  request: Request,
  now: Date = new Date()
): Promise<AuthContext | null> {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const rawToken = match[1];
  const tokenHash = await sha256Hex(rawToken);

  // 1. Static bearer token path (independent of OAuth DB state)
  const expectedBearerHash = env.MCP_BEARER_TOKEN_HASH?.trim().toLowerCase();
  if (expectedBearerHash && constantTimeEqual(tokenHash, expectedBearerHash)) {
    return {
      kind: "bearer",
      scopes: new Set<string>(["home:read", "home:write"]),
    };
  }

  // 2. OAuth 2.1 access token path (audience-bound, non-revoked, non-expired)
  const row = await env.DB.prepare(
    `SELECT client_id, scope, audience, expires_at, revoked
     FROM oauth_tokens
     WHERE token_hash = ? AND kind = 'access'`
  )
    .bind(tokenHash)
    .first<{
      client_id: string;
      scope: string;
      audience: string;
      expires_at: string;
      revoked: number;
    }>();

  if (!row) return null;
  if (row.revoked !== 0) return null;
  if (row.expires_at <= now.toISOString()) return null;
  if (row.audience !== getMcpResourceUrl(env)) return null;

  const scopes = new Set(
    row.scope
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return {
    kind: "oauth",
    clientId: row.client_id,
    scopes,
  };
}
