# AGENTS.md

Home repair and maintenance tracker dashboard + MCP endpoint, hosted on Cloudflare Pages + Pages Functions + D1. Single-user personal house maintenance log for systems, major appliances, and smart devices.

## Status (as of 2026-12-30)

- **Phase 0 (Scaffold):** Complete (`5a6468a`).
- **Phase 1 (Data layer, seed, status, API):** Complete (`8bca46d`).
- **Phase 2 (Dashboard):** Complete. Mobile-first React SPA (`/`, `/assets/:id`, `/history`, `/export`) wired to `/api/*`, verified in Chromium at 390×844 mobile viewport (zero console/network errors, zero horizontal scroll, cold deep link `/assets/water-heater`, baseline flip to overdue, service log flip to ok + unmatched category warning, watch resolve/reopen, history totals, export links, grep verified zero 3D code).
- **Phase 3 (MCP + dual auth):** Not started.
- **Phase 4 (Deploy + Access + verification):** Not started.
- **Tests:** 13 passing across `tests/scaffold.test.ts`, `tests/status.test.ts`, `tests/api.test.ts`.

## Where work picks up next

Start **Phase 3** per `SPEC.md`: add OAuth D1 tables migration (`0003_oauth.sql`), dual auth (static bearer token hash + OAuth 2.1 with PKCE S256, DCR, consent screen with CSRF, refresh rotation + family reuse revocation, audience binding, least-privilege scopes `home:read` / `home:write`), discovery endpoints (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), `/mcp` Streamable HTTP JSON-RPC 2.0 endpoint with all 10 tools, mint-token script, and full automated tests + self-test.

## Layout

- `SPEC.md` — Final approved specification (do not silently alter settled Decisions).
- `src/` — Static React SPA (Vite builds to `dist/`, hashed assets in `/_assets/` so `/assets/:id` never collides).
- `shared/` — Pure TypeScript shared between SPA, Pages Functions, and tests (`buildMeta.ts` generated at build time).
- `functions/` — Cloudflare Pages Functions (`/api/*`, and later `/mcp`, `/oauth/*`, `/.well-known/*`). Never add a root `functions/[[path]].ts`.
- `migrations/` — Numbered D1 SQL migrations.
- `scripts/` — Build/helper scripts (`build-meta.mjs`).
- `tests/` — Vitest test suite (uses Node built-in `node:sqlite` for in-memory SQLite/D1 tests).
- `public/_headers` — Cache headers (`no-cache` for HTML/SPA routes, immutable for `/_assets/*`).

## Commands

- Install: `npm install`
- Build: `npm run build` (generates `shared/buildMeta.ts` from `CF_PAGES_COMMIT_SHA` or `git rev-parse --short=7 HEAD`, then runs `vite build`)
- Typecheck: `npm run typecheck` (checks both `tsconfig.json` and `tsconfig.functions.json`)
- Test: `npm test`
- Local D1 migrations: `npm run db:migrate:local`
- Local dev server (Pages + Functions + local D1): `npm run dev` (serves on `http://127.0.0.1:8788`)
- Verify compiled Functions routes: `npm run pages:functions:build`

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
- Node.js v26.15.1 (includes built-in `node:sqlite`), npm 11.21.3, git 2.56.1.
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
- 2026-12-30: Phase 2 mobile-first React dashboard completed and verified in headless Chromium at 390×844 (A2.1–A2.6).
