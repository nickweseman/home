# AGENTS.md

Home repair and maintenance tracker dashboard + MCP endpoint, hosted on Cloudflare Pages + Pages Functions + D1. Single-user personal house maintenance log for systems, major appliances, and smart devices.

## Status (as of 2026-12-30)

- **Phase 0 (Scaffold):** Complete (`5a6468a`).
- **Phase 1 (Data layer, seed, status, API):** Complete (`8bca46d`).
- **Phase 2 (Dashboard):** Complete (`1fd11c9`). Mobile-first React SPA (`/`, `/assets/:id`, `/history`, `/export`) wired to `/api/*`, verified in headless Chromium at 390×844 (A2.1–A2.6, zero 3D code).
- **Phase 3 (MCP + dual auth):** Complete (`11152c6`). D1 OAuth migration (`0003_oauth.sql`), `/mcp` Streamable HTTP JSON-RPC 2.0 endpoint with all 10 tools, static bearer token + OAuth 2.1 (PKCE S256, DCR, consent screen with CSRF, refresh rotation + family reuse revocation, audience binding, least-privilege scopes `home:read` / `home:write`), discovery endpoints (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), `scripts/mint-token.mjs`, and HTTP end-to-end self-test (`scripts/oauth-selftest.mjs`). **OAuth implemented and self-tested; Gemini UI unconfirmed.**
- **Phase 4 (Deploy + Access + verification):** Deployed to Cloudflare Pages (`home` → `home-2v7.pages.dev` + custom domain), D1 `home-db` created and migrated (`0001`–`0003`, 22 seeded assets / 13 rules), `MCP_BEARER_TOKEN_HASH` secret set (raw token delivered to clipboard via `npm run mint:token`), and 3 Cloudflare Access apps configured (whole host + `*.pages.dev` Nick-only One-time PIN, `/mcp` AI bypass, OAuth machine endpoints AI bypass). Live unauthenticated checks **A4.1, A4.3 (no-auth 401), A4.4, A4.5** verified passing; awaiting owner's one-time PIN login to confirm **A4.2**, **A4.3 (bearer round-trip)**, and **A4.6** (and optional Gemini UI check).
- **Tests:** 17 passing across `tests/scaffold.test.ts`, `tests/status.test.ts`, `tests/api.test.ts`, `tests/mcp-oauth.test.ts`.

## Where work picks up next

1. Owner performs one-time PIN login on the custom domain to verify **A4.2** (seeded dashboard + `/assets/water-heater` cold deep link + footer build SHA) and **A4.6** (`/export` JSON backup download).
2. Owner (or an MCP client configured with the bearer token from password manager) runs **A4.3** authenticated `tools/list` + read/write round-trip, and optionally tests connecting Gemini custom MCP.
3. Once owner confirms Gemini connects, update the Gemini wording from `"OAuth implemented and self-tested; Gemini UI unconfirmed"` to confirmed.

## Layout

- `SPEC.md` — Final approved specification (do not silently alter settled Decisions).
- `src/` — Static React SPA (Vite builds to `dist/`, hashed assets in `/_assets/` so `/assets/:id` never collides).
- `shared/` — Pure TypeScript shared between SPA, Pages Functions, and tests (`buildMeta.ts` generated at build time, gitignored).
- `functions/` — Cloudflare Pages Functions:
  - `functions/api/*` — Dashboard JSON + export endpoints (behind Access PIN).
  - `functions/mcp.ts` — Streamable HTTP JSON-RPC 2.0 MCP endpoint (dual auth: bearer OR OAuth 2.1).
  - `functions/.well-known/[[route]].ts` — OAuth discovery (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`). Scoped to `/.well-known/*`; never add a root `functions/[[path]].ts`.
  - `functions/oauth/{register,authorize,token}.ts` — OAuth 2.1 endpoints.
- `migrations/` — Numbered D1 SQL migrations (`0001_initial.sql`, `0002_seed.sql`, `0003_oauth.sql`).
- `scripts/` — `build-meta.mjs`, `mint-token.mjs`, `oauth-selftest.mjs`.
- `tests/` — Vitest test suite (uses Node built-in `node:sqlite` for in-memory SQLite/D1 tests).
- `public/_headers` — Cache headers (`no-cache` for HTML/SPA routes, immutable for `/_assets/*`).

## Commands

- Install: `npm install`
- Build: `npm run build` (generates `shared/buildMeta.ts` from `CF_PAGES_COMMIT_SHA` or `git rev-parse --short=7 HEAD`, then runs `vite build`)
- Typecheck: `npm run typecheck` (checks both `tsconfig.json` and `tsconfig.functions.json`)
- Test: `npm test`
- Local D1 migrations: `npm run db:migrate:local`
- Remote D1 migrations: `npm run db:migrate:remote`
- Local dev server (Pages + Functions + local D1): `npm run dev` (serves on `http://127.0.0.1:8788`)
- Verify compiled Functions routes: `npm run pages:functions:build`
- Mint static MCP bearer token (copies raw token to Windows clipboard, prints SHA-256 hash only): `npm run mint:token`
- HTTP OAuth + MCP self-test (against running local dev server): `node scripts/oauth-selftest.mjs http://127.0.0.1:8788 <optional-bearer-token>`

## Secrets, rotation, and revocation

### Secret bindings (Cloudflare Pages → Settings → Environment variables / Secrets)
- `MCP_BEARER_TOKEN_HASH` (required for static bearer clients): SHA-256 hex digest of the static bearer token.
- `OAUTH_STATIC_CLIENT_ID` / `OAUTH_STATIC_CLIENT_SECRET_HASH` (optional fallback if an OAuth client requires pre-registered static credentials instead of DCR).
- `PUBLIC_ORIGIN` (optional, local testing only; production defaults to the custom domain).

### Static bearer token rotation / revocation
1. Run `npm run mint:token` on Windows. Raw token goes directly to clipboard (never printed); save it in your password manager and clear clipboard.
2. Replace `MCP_BEARER_TOKEN_HASH` in Cloudflare Pages Production secrets with the printed SHA-256 hash and redeploy. Rotation/revocation is immediate and does **not** affect OAuth tokens.

### Instant OAuth revocation (does not affect static bearer token)
Run against remote D1 to immediately revoke all active OAuth access and refresh tokens (and optionally all DCR clients):
```powershell
npx wrangler d1 execute home-db --remote --command "UPDATE oauth_tokens SET revoked = 1; DELETE FROM oauth_codes;"
```
To also clear all dynamically registered clients:
```powershell
npx wrangler d1 execute home-db --remote --command "DELETE FROM oauth_tokens; DELETE FROM oauth_codes; DELETE FROM oauth_clients;"
```

### DCR abuse limits
- `/oauth/register` is rate-limited to **10 registrations/hour per IP hash** (`oauth_register_rate`) and hard-capped at **50 registered clients total** (`MAX_DCR_CLIENTS`). Registration alone grants zero access; tokens are only issued after the human consent screen behind Cloudflare Access PIN.

## Backup and restore

- **One-click app export:** Download full JSON backup (`GET /api/export.json`, all 4 domain tables, no OAuth tables/secrets) or CSV service history (`GET /api/export.csv`) from `/export`.
- **Restore from JSON backup (agent-assisted):** No restore UI in v1; restore by clearing/recreating tables and importing `assets`, `maintenance_rules`, `service_history`, and `watch_items` from `export.json` via SQL/Wrangler.
- **Cloudflare D1 Time Travel** (verified against Wrangler 4.177.0 and `https://developers.cloudflare.com/d1/reference/time-travel/`):
  - Retention: 7 days on Workers Free, 30 days on Workers Paid.
  - Inspect bookmark/timestamp:
    ```powershell
    npx wrangler d1 time-travel info home-db --timestamp="2026-12-30T15:00:00Z"
    ```
  - Restore in-place (destructive — overwrites data written after the target point):
    ```powershell
    npx wrangler d1 time-travel restore home-db --timestamp="2026-12-30T15:00:00Z"
    # or --bookmark=<BOOKMARK_ID>
    ```

## Rules (do not regress)

- Default git branch is `master` (never `main`). LF line endings (`.gitattributes`).
- No personal data, emails, secrets, or tokens in repo, fixtures, or commit messages.
- Never add a root catch-all `functions/[[path]].ts` (breaks `/` on Cloudflare Pages).
- Vite `assetsDir` is `_assets` so SPA route `/assets/:id` never collides with static asset paths.
- Unknown dates stay unknown — never infer overdue status from seed/install/manufacture dates.
- No 3D viewer, no three.js, no placeholder 3D tab/route (3D hooks only).
- No alerts, notifications, Todoist, cron, or scheduled jobs.
- No file uploads.
- No Warranty-tracker integration.
- Gemini status wording: report `"OAuth implemented and self-tested; Gemini UI unconfirmed"` until the owner confirms it connects.

## Working rules

- Work phases in order (0 → 1 → 2 → 3 → 4). Commit per phase on `master`.
- Update `AGENTS.md` in the same commit as the work it describes.
- Report acceptance evidence item-by-item against `SPEC.md` A-criteria.

## Environment

- Windows 11, PowerShell 5.1 (use `;` not `&&` in PS commands).
- Node.js v26.15.1 (includes built-in `node:sqlite`), npm 11.21.3, git 2.56.1, Wrangler 4.177.0.
- Local `.dev.vars` is gitignored; see `.dev.vars.example` for secret names.

## Decided: do not raise again

- Fixture-level seed assets — declined 2026-12-30 — v1 scope is big systems + major appliances + smart devices only.
- 3D viewer / three.js / placeholder 3D tab — declined 2026-12-30 — 3D is hooks only in v1.
- Alerts, notifications, Todoist, cron/scheduled jobs — declined 2026-12-30 — pull-only via dashboard and MCP.
- File uploads (photos, receipts, manuals) — declined 2026-12-30 — URL links and text fields only in v1.
- Warranty-tracker integration — declined 2026-12-30 — warranty fields live locally on the asset.
- Cloudflare Access service tokens — declined 2026-12-30 — use dual auth (bearer + OAuth 2.1) on `/mcp` with AI-bypass Access app.
- Multi-user / public access — declined 2026-12-30 — single-user behind Cloudflare Access one-time PIN.

## History

- 2026-12-30: Phase 0 scaffold created (`5a6468a`).
- 2026-12-30: Phase 1 data layer, migrations, idempotent seed, status logic, and `/api/*` Pages Functions completed (`8bca46d`).
- 2026-12-30: Phase 2 mobile-first React dashboard completed and verified in headless Chromium at 390×844 (`1fd11c9`).
- 2026-12-30: Phase 3 MCP (10 tools) + dual auth (static bearer + OAuth 2.1 PKCE/DCR/rotation) completed and self-tested (`11152c6`; 17 tests passing; HTTP self-test passed).
- 2026-12-30: Phase 4 deployed to Cloudflare Pages + D1 `home-db` + custom domain + 3 Cloudflare Access apps; live unauthenticated checks A4.1, A4.3 (401), A4.4, A4.5 verified passing.
