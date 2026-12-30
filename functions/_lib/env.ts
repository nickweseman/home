import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

export interface Env {
  DB: D1Database;
  MODEL_BUCKET?: R2Bucket;
  MCP_BEARER_TOKEN_HASH?: string;
  OAUTH_STATIC_CLIENT_ID?: string;
  OAUTH_STATIC_CLIENT_SECRET_HASH?: string;
  PUBLIC_ORIGIN?: string;
}
