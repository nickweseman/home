# Home Repair Tracker — Spec

Status: FINAL, approved by Nick 2026-12-30. For an agent session Nick drives
in the new `home` repo. Muse is spec-only. Explicitly NOT maker-checker.
This file becomes `SPEC.md` in the repo root, verbatim, at scaffold time.
Later changes travel as pastes from Nick/Muse; the building agent does not
silently rewrite settled decisions (see Decisions).

## Goal

A home repair/maintenance tracker modeled on Nick's car repair tracker
(car.nickweseman.com dashboard + `/mcp`), for house systems instead of
vehicles:

1. Flat dashboard at home.nickweseman.com: asset list with maintenance
   status (overdue / due_soon / ok / unknown), asset detail pages, service
   history, watch items, cost totals. All CRUD from the UI.
2. MCP endpoint at home.nickweseman.com/mcp mirroring the dashboard data, so
   Nick's AI clients (Muse, Claude, Gemini, others) can read status and log
   service/watch items.
3. 3D-ready hooks only (stable asset ids, room, deep links) so a future
   Blender house model can click through to asset records. No 3D build in v1;
   the tracker is fully functional with zero 3D in place.

There is NO seed spreadsheet and NO repair history: Nick never kept it.
History accumulates from first use forward. Nothing in the system may invent
an install or service date.

## Decisions (Nick, 2026-12-30 — settled, do not revisit without his say-so)

1. **Scope:** big systems + major appliances + smart devices. Not fixture
   level (faucets, toilets, ceiling fans) in v1; the data model must allow
   adding fixtures later without migration pain.
2. **Access:** Nick only. Cloudflare Access one-time PIN on the whole host
   (his usual setup). Not Erica, not public, no app-level user accounts.
3. **No uploads in v1:** no photos, receipts, or manual files stored in the
   app. Manufacturer/model/serial/warranty are fields; manual/receipt are
   optional URL links. (Nameplate photos get sent to an agent out-of-band,
   which extracts model/serial into the record via MCP/UI.)
4. **3D is hooks only in v1:** no viewer, no three.js, no placeholder model,
   no dead 3D tab or route. See "3D hooks contract" — that section is the
   entire v1 obligation.
5. **No alerts, ever, in v1:** no notifications, no email/push, no Todoist
   integration, no cron/watch jobs, no scheduled anything. Pull-only via
   dashboard and MCP. Nick explicitly does not want nags; an overdue item
   sits red in the dashboard until someone looks.
6. **Warranty lives here:** `warranty_until` + `warranty_notes` on the asset.
   No integration with Nick's separate Warranty tracker; any copy there is
   Nick's manual decision.
7. **New repo `home`, domain home.nickweseman.com,** built in an agent
   session Nick drives from a paste. Not maker-checker; do not file issues
   for other agents.
8. **Unknown stays unknown:** seeded assets/rules start with unknown dates
   and unknown status. A rule is never overdue because of seed date, install
   date, or manufacture date alone — only from a recorded last-done date
   (service history or explicit baseline) plus its interval.

## Vetoable defaults (Muse chose these to keep the build unblocked; Nick may
veto any of them, agent proceeds on them without asking)

- Stack: Cloudflare Pages + Pages Functions + D1 (SQLite), TypeScript,
  migrations in repo. (Car tracker is Pages; D1 is the natural store.)
- Due-soon window: 30 days.
- Seed asset list and seed rule intervals: tables below.
- Timezone for all date logic: America/Chicago. Dates are calendar dates
  (`YYYY-MM-DD`), never datetimes, except created/updated timestamps (UTC
  ISO 8601).
- Money: USD, stored as integer cents (`cost_cents`), displayed `$1,234.56`.
  No floats for money anywhere.
- Delete semantics: assets archive (soft) by default, hard-delete only from
  an archived state with confirm; service entries and watch items hard-delete
  with confirm; rules hard-delete with confirm.
- Export: one-click JSON export of all tables + CSV of service history,
  from the dashboard (see Export/backup). No import in v1.

## Architecture

- **Frontend:** static SPA (framework agent's choice; keep it boring) served
  by Pages. Routes: `/` (dashboard), `/assets/:id` (detail), `/history`,
  `/export`. Deep link `/assets/:id` must work cold after Access login
  (SPA fallback routing configured in Pages).
- **API:** Pages Functions under `/api/*`, JSON in/out, same origin. The
  dashboard is the only API client; the API is not a public surface and sits
  behind the same Access PIN as the pages.
- **MCP:** Pages Function at `/mcp`, Streamable HTTP transport, JSON-RPC 2.0:
  `initialize`, `notifications/initialized`, `tools/list`, `tools/call`,
  `ping`. Stateless per-request handling is acceptable; if sessions are
  implemented, they must survive across isolates or be optional.
- **Store:** D1 database bound as `DB`. Schema via numbered migrations in
  `migrations/`. Seed via an idempotent seed script/migration (see Seed).
- **Auth:** Cloudflare Access in front of the host + server-side dual auth on
  `/mcp` (bearer OR OAuth). Detail in Auth section. The `*.pages.dev` URL
  must not bypass Access: protect it with Access or disable the production
  pages.dev subdomain, and prove it in Phase 4 acceptance.
- **Secrets:** Cloudflare secret/env bindings only. Never in repo, logs,
  seed data, or chat. `.dev.vars` gitignored; `.dev.vars.example` with names
  only, no values.

## Data model

All tables: `created_at`, `updated_at` (UTC ISO 8601, server-set).
Foreign keys ON. Dates `YYYY-MM-DD` TEXT with CHECK format where practical.

### assets
- `id` TEXT PK — stable slug, `^[a-z0-9]+(-[a-z0-9]+)*$`, max 64 chars.
  Auto-generated from name at creation, editable before first save,
  **immutable after** (it is the future 3D object name and deep-link key).
- `name` TEXT NOT NULL.
- `category` TEXT NOT NULL CHECK in (`system`,`appliance`,`smart`,`location`).
  `location` = place/pin assets with no schedule by default (breaker panel,
  main water shutoff).
- `room` TEXT NULL — free text ("garage", "attic", "kitchen").
- `manufacturer`, `model`, `serial` TEXT NULL.
- `install_date`, `manufacture_date` TEXT NULL (calendar dates).
- `expected_life_years` INTEGER NULL CHECK > 0.
- `warranty_until` TEXT NULL (date), `warranty_notes` TEXT NULL.
- `manual_url` TEXT NULL — must be http(s) if present.
- `notes` TEXT NULL.
- `model_object_name` TEXT NOT NULL DEFAULT id value — future Blender object
  name; defaults to `id`, editable (renaming it does not rename `id`).
- `archived` INTEGER NOT NULL DEFAULT 0. Archived assets are excluded from
  dashboard lists, summary counts, and MCP list/summary defaults; their
  history remains queryable by explicit asset id.

### maintenance_rules
- `id` TEXT PK (slug or uuid; agent's choice, stable).
- `asset_id` TEXT NOT NULL FK assets(id) ON DELETE CASCADE.
- `category_key` TEXT NOT NULL — slug, e.g. `filter_change`. Unique per
  asset: UNIQUE(asset_id, category_key).
- `title` TEXT NOT NULL ("HVAC filter change").
- `interval_months` INTEGER NOT NULL CHECK > 0.
- `baseline_date` TEXT NULL — Nick's explicit "last done / start the clock
  here" date. This is how a seeded unknown rule becomes tracked without
  fabricating a service entry.
- `notes` TEXT NULL.

### service_history
- `id` TEXT PK.
- `asset_id` TEXT NOT NULL FK assets(id) ON DELETE CASCADE.
- `task` TEXT NOT NULL.
- `service_date` TEXT NOT NULL (date; future dates rejected by API).
- `category_key` TEXT NULL — if present, must match a rule category_key on
  that asset OR be accepted as a free label that simply doesn't advance any
  rule. (Default: accept free labels; dashboard offers rule keys as
  suggestions. A typo must not silently fail to advance a rule — UI warns
  when category_key matches no rule on the asset.)
- `cost_cents` INTEGER NULL CHECK >= 0.
- `provider` TEXT NULL — contractor name or `DIY`.
- `comments` TEXT NULL (parts, part numbers, observations).
- Index on (asset_id, service_date), (service_date).

### watch_items
- `id` TEXT PK.
- `asset_id` TEXT NOT NULL FK assets(id) ON DELETE CASCADE.
- `title` TEXT NOT NULL.
- `severity` TEXT NOT NULL CHECK in (`high`,`medium`,`low`) DEFAULT `medium`.
- `status` TEXT NOT NULL CHECK in (`open`,`monitoring`,`resolved`)
  DEFAULT `open`.
- `notes` TEXT NULL.
- `first_noted_date` TEXT NOT NULL (date, defaults today America/Chicago).
- `resolved_date` TEXT NULL — required when status=resolved (server sets to
  today if omitted), cleared when status leaves resolved.

### oauth tables (Phase 3)
- `oauth_clients`: client_id PK, client_secret_hash NULL (public clients via
  DCR may have none), redirect_uris JSON, client_name, created_at.
- `oauth_codes`: code_hash PK, client_id, code_challenge, scope, expires_at,
  used flag. Codes single-use, max 10-minute life.
- `oauth_tokens`: token_hash PK, client_id, scope, kind (`access`|`refresh`),
  family_id, expires_at, revoked flag. Refresh rotation: using a refresh
  token revokes it and issues a new pair in the same family; reuse of a
  revoked refresh token revokes the whole family.
- All tokens/codes/secrets stored hashed (SHA-256 or stronger), never raw.

## Status logic (exact)

Per rule:
- `last_done` = MAX(service_date) over service_history rows matching
  asset_id + category_key; if none, rule.baseline_date; if neither, NULL.
  (History beats baseline when both exist, even if baseline is newer? No —
  take the MAX of the two. Nick setting a baseline after logging history
  means "trust this date." MAX of both, documented here so it isn't guessed.)
- If `last_done` is NULL → status `unknown`, next_due NULL.
- `next_due` = last_done + interval_months calendar months, clamping to
  month end (Jan 31 + 1 month = Feb 28/29; Jan 31 + 3 months = Apr 30).
- `today` = current calendar date in America/Chicago.
- `overdue` if next_due < today. `due_soon` if today <= next_due <=
  today + 30 days. `ok` if next_due > today + 30 days.
- `days_remaining` = next_due - today in days (negative when overdue),
  NULL when unknown.

Per asset: status = worst rule status, precedence
overdue > due_soon > unknown > ok. An asset with no rules has status
`unknown` if category is system/appliance/smart, and `ok`-neutral display
(no badge) if category is location. Archived assets have no status.

Age display: from install_date if present else manufacture_date, labeled
"installed" vs "manufactured" accordingly; whole years + months. Expected
remaining life shown only when age source and expected_life_years both
exist, labeled "estimate." Age never affects status.

Warranty display: `warranty_until` in future = "under warranty until
<date>"; past = "warranty expired <date>"; NULL = nothing shown. Warranty
never affects status and generates no alerts (Decision 5).

## Seed data

Seed runs once on fresh DB and is idempotent thereafter: re-running never
duplicates rows and never overwrites Nick's edits (INSERT OR IGNORE by id /
by (asset_id, category_key)). All seed dates NULL, rooms NULL, notes NULL
unless stated. Everything seeded is editable/archivable/deletable in UI.

Assets (id — name — category):
- hvac-system — HVAC system — system
- nest-thermostat — Nest thermostat — smart
- water-heater — Water heater — system
- roof — Roof — system
- gutters — Gutters — system
- breaker-panel — Breaker panel — location
- main-water-shutoff — Main water shutoff — location
- garage-door — Garage door + myQ opener — system
- rachio-sprinkler — Rachio sprinkler controller — smart
- refrigerator — Refrigerator — appliance
- dishwasher — Dishwasher — appliance
- oven-range — Oven / range — appliance
- microwave — Microwave — appliance
- washer — Washer — appliance
- dryer — Dryer — appliance
- garbage-disposal — Garbage disposal — appliance
- smoke-co-detectors — Smoke / CO detectors — system
- eufy-lock — eufy smart lock — smart
- eufy-doorbell — eufy E340 doorbell — smart
- yolink-water-sensor — YoLink water sensor — smart
- yoolax-blinds — Yoolax blinds — smart
- deco-mesh — Deco mesh — smart

Rules (asset_id — category_key — title — interval_months):
- hvac-system — filter_change — HVAC filter change — 3
- hvac-system — tune_up — HVAC tune-up — 12
- water-heater — flush — Water heater flush — 12
- water-heater — anode_rod — Anode rod replacement — 60
- roof — inspection — Roof inspection — 24
- roof — exterior_caulk_paint — Exterior caulk/paint inspection — 12
- gutters — cleaning — Gutter cleaning — 6
- dryer — vent_cleaning — Dryer vent cleaning — 12
- refrigerator — coil_cleaning — Refrigerator coil cleaning — 12
- garage-door — inspect_lube — Garage door inspect/lube — 12
- rachio-sprinkler — system_check — Sprinkler system check — 12
- smoke-co-detectors — test — Detector test — 6
- smoke-co-detectors — replacement — Detector replacement — 120

On day one, every seeded rule computes `unknown` and the dashboard summary
shows 0 overdue. That is correct behavior, not a bug (Decision 8).

## API contract (`/api/*`, behind Access PIN)

JSON everywhere. Errors: `{ "error": { "code": string, "message": string } }`
with 400 validation, 404 not found, 409 conflict (duplicate slug/category),
500 otherwise. Validation messages name the field. Unknown fields in request
bodies are rejected (400), not silently dropped — typos must surface.

- `GET /api/summary` → counts by asset status, open/monitoring watch count,
  rules due in next 30 days list (asset id/name, rule title, next_due,
  days_remaining), overdue rules list (same shape, most overdue first).
- `GET /api/assets?status=&category=&room=&q=&include_archived=` → array of
  assets with computed status, open watch count, next due date (earliest
  rule next_due or null). Sorted: overdue, due_soon, unknown, ok; then name.
- `POST /api/assets` → create; body = asset fields except id optional
  (server slugifies name if omitted; 409 if slug taken). 201 + asset.
- `GET /api/assets/:id` → asset + rules (with computed status/last_done/
  next_due/days_remaining) + watch items + service history (newest first,
  limit 100, `?history_limit=` up to 500) + age/warranty computed fields.
- `PATCH /api/assets/:id` → partial update; `id` in body rejected (immutable);
  archive/unarchive via `archived` boolean.
- `DELETE /api/assets/:id` → only when archived (else 409); cascades rules,
  history, watch items. UI confirms with asset name typed or explicit
  confirm dialog naming what will be lost (counts of history/watch rows).
- `POST /api/assets/:id/rules`, `PATCH /api/rules/:ruleId`,
  `DELETE /api/rules/:ruleId`.
- `POST /api/assets/:id/service` → log entry; `service_date` defaults today
  (America/Chicago), future date 400, cost as `cost_cents` integer >= 0
  (UI converts dollars→cents; API never accepts float dollars).
- `PATCH /api/service/:entryId`, `DELETE /api/service/:entryId`.
- `POST /api/assets/:id/watch`, `PATCH /api/watch/:watchId`,
  `DELETE /api/watch/:watchId`. Resolving sets resolved_date (today if
  omitted); reopening clears it.
- `GET /api/history?asset_id=&category_key=&year=&q=&limit=&offset=` →
  entries newest first + `total_cost_cents` for the filtered set +
  `cost_by_year` array. q matches task/provider/comments substring,
  case-insensitive. limit default 50, max 200.
- `GET /api/export.json` → all tables, full fidelity, `exported_at`
  timestamp. `GET /api/export.csv` → service history joined with asset name.
  Both download as file attachments.
- `GET /api/health` → `{ ok: true, version: <build marker> }`. Behind PIN
  like everything else; no public health endpoint.

Concurrency: last-write-wins is fine (single user). No ETags/optimistic
locking in v1. All writes update `updated_at`.

## Dashboard screens

Mobile-first; primary use is standing in front of the asset with a phone.
Status colors everywhere, consistent: overdue red, due_soon amber, ok green,
unknown gray. (Same mapping the future 3D view will use.)

1. **Home `/`** — summary strip (overdue / due soon / unknown counts, open
   watch items); "Needs attention" list = overdue + due_soon rules across
   assets, most urgent first, each row links to the asset; asset list with
   filter chips (status, category) + search box; each asset row: name, room
   if set, status badge, next due or "unknown", open watch count if > 0.
   Add-asset button. Empty states say what's empty and the one action that
   fills it (no blank screens).
2. **Asset detail `/assets/:id`** — header: name, status badge, category,
   room. Facts block: manufacturer/model/serial, install/manufacture date +
   age, expected life + estimate, warranty state, manual link, notes.
   Rules block: each rule title, interval, last done (or "unknown — set a
   baseline"), next due + days remaining, status badge; actions: log
   service for this rule (prefills category_key), set baseline date, edit,
   delete. Watch block: open/monitoring items with severity; add/resolve.
   History block: entries newest first with date, task, cost, provider;
   log-service button. Edit-asset form (all fields; id shown read-only;
   model_object_name editable with a note that it's the future 3D name).
   Archive button; delete only when archived.
3. **History `/history`** — filter by asset/year/search; table of entries;
   filtered total cost; cost-by-year summary. Rows link to asset.
4. **Export** — buttons for JSON + CSV download, reachable from home footer
   or a small settings area. No other settings screen in v1.

Forms validate client-side for UX and server-side for truth; server error
messages display verbatim. Dates use native date inputs. Money inputs accept
dollars-and-cents text, convert to cents, reject >2 decimal places.

## MCP contract (`/mcp`)

Transport: Streamable HTTP, JSON-RPC 2.0. `initialize` returns protocol
version, serverInfo `{ name: "home", version: ... }`, tools capability.
Tool results: JSON text content (structured, parseable), errors as MCP tool
errors with the same code/message shape as the API. Read tools require scope
`home:read`; write tools require `home:write` (bearer token carries both;
OAuth grants are scoped — see Auth).

Tools (inputs → output):
1. `list_assets` { status?, category?, room?, include_archived? } → assets
   with computed status, next_due, open watch count. Same sort as API.
2. `get_asset` { asset_id (exact id or unambiguous partial name match;
   ambiguous → error listing candidates) } → full detail, same shape as
   `GET /api/assets/:id`.
3. `get_maintenance_summary` { status_filter?: all|overdue|due_soon|
   needs_attention|ok|unknown } → per-asset rule statuses with last_done,
   next_due, days_remaining; needs_attention = overdue + due_soon.
4. `list_service_history` { asset_id?, category_key?, year?, query?,
   limit? (default 50, max 200) } → entries + total_cost_cents.
5. `list_watch_items` { asset_id?, status?: all|open|monitoring|resolved }
   → watch items with asset name.
6. `list_maintenance_rules` { asset_id? } → rules with computed status.
7. `upsert_asset` { id?, name, category, ...optional asset fields } →
   create or update; id immutable on update; returns asset. (home:write)
8. `log_service_entry` { asset_id, task, service_date?, category_key?,
   cost_dollars? (number, converted to cents server-side, max 2dp),
   provider?, comments? } → created entry + the affected rule's new status
   if category_key matched a rule, else a warning field that it matched no
   rule. (home:write)
9. `upsert_watch_item` { id?, asset_id, title, severity?, status?, notes?,
   first_noted_date?, resolved_date? } → watch item. (home:write)
10. `upsert_maintenance_rule` { id?, asset_id, category_key, title,
    interval_months, baseline_date?, notes? } → rule with computed status.
    (home:write)

No delete tools over MCP in v1 (deletion is UI-only, deliberate). No tool
may create alerts, tasks, or external side effects — MCP writes touch D1
only.

## Auth (dual auth, day one — Nick's standard for his MCP servers)

Requirement behind this design: the MCP must work across a variety of LLM
clients, not just one. Bearer/header clients (Muse, Claude, ChatGPT,
Antigravity-style) use a static bearer token. Gemini custom MCP is
OAuth-only, hence OAuth 2.1. Both paths gate the same `/mcp`; neither is a
fallback for the other.

### Cloudflare Access layout
- Whole host home.nickweseman.com: Access application, Nick-only policy,
  one-time PIN identity provider (email code; Nick does not log into his
  Cloudflare account for app access). Covers `/`, `/assets/*`, `/history`,
  `/api/*`, `/oauth/authorize`.
- AI-bypass Access application covering exactly: `/mcp`,
  `/.well-known/oauth-*`, `/oauth/token`, `/oauth/register`. Bypass means
  Access lets the request through; the server's own auth (below) is the gate.
  Nothing else is bypassed. Cloudflare Access service tokens are NOT used
  (declined in Nick's other setups; do not reintroduce).
- The `*.pages.dev` production URL must not serve the app unauthenticated:
  disable it or put it behind the same Access policy. Verified in Phase 4.

### Bearer path
- One static bearer token, generated by Nick, raw value stored by Nick in
  his password manager; server stores only a hash (secret binding
  `MCP_BEARER_TOKEN_HASH`). Constant-time compare. Bearer grants
  home:read + home:write.
- Rotation = replace hash secret; documented in AGENTS.md. Revocation =
  same, immediate.

### OAuth 2.1 path
- Authorization code flow + PKCE S256 only (no implicit, no password grant,
  plain PKCE rejected).
- Discovery: `/.well-known/oauth-authorization-server` and
  `/.well-known/oauth-protected-resource` (resource =
  https://home.nickweseman.com/mcp; scopes_supported home:read, home:write).
- Dynamic Client Registration at `/oauth/register` (primary path for
  Gemini), rate-limited, client cap documented in AGENTS.md; static
  client_id/secret fallback supported if a client form asks for them.
- `/oauth/authorize` behind Access PIN, with consent screen naming the
  client and requested scopes, CSRF protection on the consent POST.
  Default grant: home:read only unless Nick explicitly checks write on the
  consent screen. (Read-only default is a vetoable default; the consent UI
  must make the choice visible either way.)
- `/oauth/token`: code exchange (single-use, 10-min codes, PKCE verifier
  checked), refresh with rotation + family reuse revocation (see oauth
  tables). Access tokens: 1-hour life. Refresh tokens: 30-day life.
  Audience binding: tokens valid only for the /mcp resource; wrong-audience
  tokens rejected.
- Revocation: documented instant path (delete/revoke token rows) that does
  not touch the bearer token, and vice versa.
- Unauthenticated `/mcp` → 401 with `WWW-Authenticate` including
  `resource_metadata` pointing at the protected-resource document.
- **Gemini support is not claimed until Nick confirms it connects in the
  Gemini UI.** Agent reports say "OAuth implemented and self-tested;
  Gemini UI unconfirmed" until Nick says otherwise. This exact wording
  discipline applies to every status report.

### Dashboard/API auth
Access PIN is the only gate for `/` and `/api/*` (single user; no app
login, no sessions to build). Server must not trust client-supplied identity
headers for authorization decisions beyond Access having let the request in.

## 3D hooks contract (v1 obligation — complete list)

1. Asset `id` is a stable slug, immutable after creation.
2. `model_object_name` field exists, defaults to `id`, editable in UI.
3. `room` field exists on every asset.
4. Asset detail deep link `/assets/:id` works cold.
5. Status enum + colors fixed: overdue red, due_soon amber, ok green,
   unknown gray.
6. This contract is documented in SPEC.md (this section) so the future
   Blender/GLB viewer work starts from it: GLB objects named by
   model_object_name, click → /assets/:id, tint by status.

Nothing else 3D in v1: no viewer, no model file handling, no coordinates,
no three.js dependency, no placeholder. A future phase adds the viewer as a
view layer over this same data; v1 must not pre-build any of it.

## Export / backup

- `GET /api/export.json`: every table (assets, rules, history, watch items;
  NOT oauth tables or any secret material), full fidelity, schema version
  field, exported_at timestamp. This is the disaster-recovery artifact;
  Nick can pull it any time from the dashboard.
- `GET /api/export.csv`: service history with asset name, date, task,
  category, cost dollars, provider, comments.
- D1 Time Travel / platform backup noted in AGENTS.md with restore steps
  verified against current Cloudflare docs at deploy time (do not invent
  menu paths; cite the doc page used).
- No import/restore UI in v1; restore = agent-assisted from export.json,
  documented in AGENTS.md.

## Phases

Each phase: commit(s) on master, AGENTS.md status updated, acceptance
evidence reported item by item (test output, URLs, status codes — not
"done"). Nick is not a phase gate: phases proceed without his verification
except the account/deploy/secret steps in Phase 4. Each phase must be
startable in a fresh agent session from AGENTS.md + SPEC.md alone.

### Phase 0 — Scaffold
Repo layout, TypeScript config, Pages + Functions skeleton, D1 binding
config, migrations folder, SPEC.md (this file verbatim), AGENTS.md (build /
run locally / test / deploy / verify commands, phase status section),
.gitignore covering .dev.vars and build output, .dev.vars.example (names
only).
Acceptance:
- A0.1 `npm run build` (or documented equivalent) succeeds clean.
- A0.2 Local dev server serves a placeholder page and `/api/health`.
- A0.3 AGENTS.md lets a fresh session run build+test with zero questions.

### Phase 1 — Data layer, seed, status logic
Migrations for assets/rules/history/watch; seed script; status computation
module (pure functions, date-injected for tests); API routes for summary,
assets CRUD, rules, service, watch, history, export.
Acceptance:
- A1.1 Unit tests pass for status: unknown (no dates), overdue, due_soon
  boundary (exactly 30 days = due_soon, 31 = ok), ok, month-end clamping
  (Jan 31 + 1mo, Jan 31 + 3mo, leap year), baseline-only, history-only,
  history+baseline MAX rule, asset rollup precedence, location asset with
  no rules.
- A1.2 Fresh DB + seed → exactly the seed assets/rules above; second seed
  run changes zero rows; editing a seeded asset then re-seeding preserves
  the edit.
- A1.3 Day-one summary: 0 overdue, all seeded rules unknown.
- A1.4 API tests: create asset (slug generation, 409 duplicate), patch
  (id change rejected), archive then delete (delete unarchived = 409),
  log service (future date 400, float cost rejected at API), history
  filters + totals, export.json contains all seeded rows and no oauth data.
- A1.5 Unknown request fields rejected 400 with field named.

### Phase 2 — Flat dashboard
Screens per Dashboard section, wired to the real API, mobile-first.
Acceptance:
- A2.1 Home shows summary counts matching /api/summary and needs-attention
  list; filters + search work against seeded data.
- A2.2 Asset detail cold deep link /assets/water-heater renders after
  login; rules show unknown + "set a baseline" affordance; setting a
  baseline 13 months ago on the 12-month flush rule flips it to overdue
  in UI without reload hacks (refetch is fine).
- A2.3 Log service from a rule (prefilled category) flips rule to ok with
  correct next_due; logging with a non-matching category warns in UI.
- A2.4 Add asset, edit asset (id read-only), archive, watch item
  add/resolve/reopen (resolved_date set/cleared), history filters + totals,
  export downloads — all round-trip through the API.
- A2.5 Mobile viewport (390px) screenshots of home + asset detail in the
  phase report; no horizontal scroll, tap targets usable.
- A2.6 No 3D code, route, tab, or dependency anywhere in the repo
  (grep evidence in report).

### Phase 3 — MCP + dual auth
/mcp endpoint with all 10 tools; bearer auth; OAuth endpoints + tables;
discovery documents; scope enforcement.
Acceptance:
- A3.1 Unauthenticated POST /mcp → 401 + WWW-Authenticate with
  resource_metadata. Wrong bearer → 401. Correct bearer → initialize,
  tools/list returns exactly the 10 tools, ping works.
- A3.2 Each read tool returns correct seeded data; get_asset partial-name
  match works and ambiguity errors listing candidates.
- A3.3 Write round-trips on test data: upsert_asset, log_service_entry
  (matched rule status flips; unmatched category returns warning),
  upsert_watch_item, upsert_maintenance_rule.
- A3.4 OAuth self-test script: DCR registration, authorize (behind PIN in
  deployed env; locally, consent flow exercised), PKCE exchange, read tool
  with access token, write tool rejected with read-only grant, refresh
  rotation works, refresh reuse revokes family, expired/revoked/
  wrong-audience tokens rejected, plain PKCE rejected, code reuse rejected.
- A3.5 Bearer path unaffected by OAuth revocation and vice versa.
- A3.6 Report wording: "OAuth implemented and self-tested; Gemini UI
  unconfirmed." No claim beyond that.

### Phase 4 — Deploy + Access + verification
Agent gives Nick an exact checklist for steps only he can do (below),
verifying current Cloudflare UI/docs before writing any click path — no
invented menu paths; where a path is unverified, say so and ask Nick for a
screenshot instead of sending him hunting.
Acceptance (evidence: URLs + status codes, checked live):
- A4.1 https://home.nickweseman.com/ unauthenticated → Access PIN redirect.
- A4.2 After PIN login: dashboard loads seeded data; /assets/water-heater
  deep link works.
- A4.3 POST /mcp no auth → 401 from server (not Access HTML); bearer
  tools/list → 10 tools; one read + one write round-trip, test rows cleaned
  up or clearly labeled.
- A4.4 /.well-known/oauth-protected-resource and
  /.well-known/oauth-authorization-server reachable without PIN and correct;
  /oauth/authorize without PIN → Access redirect (never a bare 400).
- A4.5 *.pages.dev URL does not serve the app unauthenticated.
- A4.6 Export JSON downloaded from production contains seed data, no
  secrets/oauth rows.
- A4.7 AGENTS.md final: deploy steps, secret names + rotation/revocation
  procedures, backup/restore notes, known limitations, phase status all
  complete, Gemini wording per A3.6.

## Out of scope v1 (cut 2026-12-30 — do not re-add without Nick)

- 3D viewer, placeholder model, model upload, coordinates (hooks only).
- Alerts/notifications/email/push/Todoist/cron/scheduled jobs of any kind.
- File uploads (photos/receipts/manuals stored in app).
- Warranty-tracker integration; Monarch/email receipt archaeology or any
  backfill of pre-2026 history.
- Fixture-level seed assets; multi-house; other users/roles; public pages.
- MCP delete tools; import/restore UI; cost analytics beyond totals by
  year/asset; budgeting or replacement-cost forecasting.

## Human checklist (Nick — total, across the whole build)

- [ ] Create GitHub repo `home`; drop this spec in as SPEC.md; fresh agent
      session; kickoff paste.
- [ ] Phase 4 only: Cloudflare Pages project + custom domain
      home.nickweseman.com; Access apps (whole-host Nick-only PIN +
      AI-bypass for /mcp and OAuth machine endpoints); generate bearer
      token, save raw in password manager, set hash secret. Agent supplies
      the exact checklist at that point.
- [ ] After deploy: one PIN login + glance at dashboard; optionally try
      connecting Gemini (only Nick can confirm that); correct seed list
      (rooms, delete non-existent assets, set baselines) whenever, in UI.
- Nothing else. No per-phase verification gates; agent evidence per phase,
  Nick checks the finished thing once.

## Operating rules for the building agent

- Nick is not the bottleneck: proceed through phases without waiting for
  his verification; pause only for account/deploy/secret steps and genuine
  scope questions. Vetoable defaults above are pre-approved — implement,
  don't ask.
- Settled Decisions are not yours to revisit; if implementation reality
  contradicts one, stop and surface it with evidence instead of quietly
  diverging.
- Verify external contracts (Cloudflare Pages/D1/Access behavior, MCP
  protocol version, OAuth client expectations) against current docs before
  designing on them; label anything unverified in the phase report.
- Report per phase as an evidence inventory against the A-criteria:
  met (with proof), unmet, unverified. Activity is not progress.
- Update AGENTS.md status at every phase end so a fresh session can take
  over cold. Commit per phase on master; batch pushes.
- Secrets never in repo/logs/chat. Test data created in production is
  labeled and cleaned up.
