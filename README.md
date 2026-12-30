# Home Repair & Maintenance Tracker

Single-user personal home maintenance tracker dashboard, 3D placeholder house viewer, and dual-auth MCP endpoint hosted on Cloudflare Pages, Pages Functions, and D1 (`home-db`).

## Deployment & Rollback

- **Deploy:** Push to `master` = full production deploy (Cloudflare Pages Git integration runs `npm run build`, which applies pending remote D1 migrations **first** via `scripts/deploy-migrate.mjs` before generating build metadata, building the SPA, and deploying). No manual migration step exists.
- **Migration safety:** During Cloudflare Pages production builds (`CF_PAGES=1` and `CF_PAGES_BRANCH=master`), `scripts/deploy-migrate.mjs` runs `wrangler d1 migrations apply DB --remote --force` before `build:meta` and `vite build`. Any migration or credential error exits non-zero and aborts the build before Cloudflare Pages deploys, so application code never goes live ahead of its schema. Local builds and non-`master` preview builds skip remote migrations automatically.
- **Rollback:**
  1. Roll back the Pages deployment to the previous working deployment in **Cloudflare Dashboard → Workers & Pages → `home` → Deployments → Rollback to this deployment** (or revert the commit on `master` and push).
  2. If a schema/data rollback is also needed, restore `home-db` via Cloudflare D1 Time Travel (`npx wrangler d1 time-travel info home-db --timestamp="..."` then `npx wrangler d1 time-travel restore home-db --bookmark=<BOOKMARK_ID>`).

## Required Secrets (Cloudflare Pages → Production)

Configured in **Cloudflare Pages → `home` → Settings → Variables and Secrets** (never committed or printed):

| Name | Required | Purpose |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Yes | Cloudflare API token with **Account → D1 → Edit** permission used during production Pages builds to apply pending `home-db` migrations |
| `CLOUDFLARE_ACCOUNT_ID` | Yes | Cloudflare account ID for remote D1 migration execution during production Pages builds |
| `MCP_BEARER_TOKEN_HASH` | Yes | SHA-256 hex digest of the static bearer token for `/mcp` |
| `OAUTH_STATIC_CLIENT_ID` | Optional | Static OAuth client ID fallback (DCR at `/oauth/register` is primary) |
| `OAUTH_STATIC_CLIENT_SECRET_HASH` | Optional | SHA-256 hex digest of optional static OAuth client secret |
| `PUBLIC_ORIGIN` | Optional | Local testing override only; production defaults to the custom domain |

## Local Development

```powershell
npm ci
npm run db:migrate:local
npm run dev
```

Verification:

```powershell
npm test
npm run typecheck
npm run build
```

See [AGENTS.md](AGENTS.md) for architecture details, secret rotation/revocation, backup/restore, and project rules, and [SPEC.md](SPEC.md) for the specification.
