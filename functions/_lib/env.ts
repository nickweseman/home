import type { D1Database } from "@cloudflare/workers-types";

export interface Env {
  DB: D1Database;
  MCP_BEARER_TOKEN_HASH?: string;
  OAUTH_STATIC_CLIENT_ID?: string;
  OAUTH_STATIC_CLIENT_SECRET_HASH?: string;
  PUBLIC_ORIGIN?: string;
}
