# Home Repair & Maintenance Tracker

Single-user personal home maintenance tracker dashboard, interactive 3D house, and dual-auth MCP endpoint hosted on Cloudflare Pages, Pages Functions, and D1 (`home-db`).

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

## Home 3D (`/3d`)

`/3d` draws a house from one config file and places every tracker asset in it. The default house is **invented**: a two-story suburban house with an attached garage. Nothing in it describes the real house, and the page says so until you set `"verified": true`.

The 3D view only reads the tracker. Names, status, dates, warranty and history always come from `/api/*`. If the tracker cannot be reached, the house is shown without assets and with a "Tracker data unavailable" notice.

### Fix a room or an asset

Three ways:

1. **Set the room in the tracker.** Put a room name such as `Garage` in the asset's room field, on its page or through MCP. The 3D object moves there. This works on every device and needs no config change.
2. **Use Edit in `/3d`.** Drag an asset, nudge or turn it, send it to a room, or move a room's walls one foot at a time. Then choose where to keep it:
   - **Save layout** stores the whole layout privately in the tracker's database, behind Access. All your devices use it.
   - **Update tracker rooms** writes only the room names of moved assets to the tracker, after you confirm.
   - **Copy config** copies the full JSON, to keep a copy or edit by hand. **Paste config** loads it back.
3. **Edit [`src/house3d/house.config.json`](src/house3d/house.config.json)** and push, to change the generic house shown when no layout is saved. Run `npm test` first: it checks the file and names any bad field.

> This repo is public. A config with real dimensions and real lock, panel and shutoff locations would publish them. Use **Save layout** for the real house and leave the committed file generic.

A saved layout wins over the committed file. **Reset to built-in** in Edit deletes it for every device. If two devices edit at once, the second save is refused and offers to load the newer layout. The JSON backup on the Export page includes the saved layout, so treat that file as private.

### Where an asset is drawn

1. The tracker's room, if it matches a room name, id or alias in the config.
2. Its entry in the placement table.
3. A spot chosen from its category, so assets added later still appear.

If the tracker's room matches nothing, the asset stays in its default spot and its card says so. The roof, gutters, garage door and blinds are part of the building, so a room does not move them.

### Config reference

All lengths are in feet. Hold the plan with the street at the bottom: `x` grows to the right, `z` grows toward the street, and `0,0` is the back-left corner of the main house. `side` and `wall` are `back`, `front`, `left` or `right`, seen from the street.

| Field | What it sets |
|---|---|
| `verified` | `true` hides the "Invented layout" notice |
| `site` | `latitude` and `frontFaces` (compass degrees the front faces, 180 = south) for sun and shadows |
| `lot` | Lot rectangle `x, z, w, d`; sets the yards and the fence |
| `foundation`, `slab` | Height of the first floor above ground; thickness between floors |
| `levels` | One entry per story: `id`, `name`, `wallHeight` |
| `masses` | Building blocks (main house, garage wing): `x, z, w, d`, `levels`, and `roof` (`style` `hip`/`gable`/`flat`, `ridge` `x`/`z`, `pitch` as rise over run, `overhang`) |
| `rooms` | `id`, `name`, `level` (1 is the first floor), `x, z, w, d`, `kind`, `floor` color, and `aliases` the tracker may use. `kind` picks the furniture |
| `doors` | Inside openings: `between` two room ids, `at` (0 to 1 along the shared wall), `width`; or `open: true` for no wall |
| `exteriorDoors` | `id`, `room`, `side`, `at` (0 to 1), `width`, `height`, `kind` (`front`, `glass`, `garage`), `color` |
| `windows` | `room`, `side`, `at` (0 to 1), `width`, `sill`, `height`, and `blinds: true` for a smart blind |
| `colors` | Brick, siding, roof, grass and other colors |
| `yard` | `street`, `car`, `mailbox`, `fenceHeight`, `patio`, `trees` (`oak`, `round`, `pine`, `crepe`) and `sprinklerZones` |
| `blindsSchedule` | Hours the simulated blinds open and close |
| `wifiRadius` | Assumed reach of each Deco, for the coverage spheres |
| `bookmarks` | Buttons under Views, Go to: `target` (room id or `house`), `view`, camera `azimuth`, `elevation`, `distance` |
| `placements` | The placement table, below |

Inside walls are built from the rooms: two rooms that touch share a wall. Rooms should tile their `masses` without overlapping.

### Placement table

Each key under `placements` is an asset's `model_object_name`.

| Field | Meaning |
|---|---|
| `room` | Room id, or `front-yard`, `back-yard`, `left-yard`, `right-yard`, `attic` |
| `wall` + `at` | Stand against that wall, `at` feet from its left or back end |
| `x`, `z`, `rot` | Or a free spot, in feet from the room's back-left corner, turned `rot` degrees |
| `door` + `dx` | Or beside an exterior door, `dx` feet right of its center seen from outside |
| `y` | Height above the floor, for wall-mounted things |
| `kind` | Draw a different object than the key suggests |
| `extras` | More copies, for example one smoke detector per room |
| `structure` | `roof`, `gutters`, `garage-door` or `blinds`: the asset is part of the building |

Defaults:

| Asset | Default place |
|---|---|
| `refrigerator`, `dishwasher`, `garbage-disposal`, `oven-range`, `microwave` | Kitchen, back wall |
| `washer`, `dryer` | Laundry room, right wall |
| `water-heater`, `main-water-shutoff` | Garage, right wall |
| `breaker-panel` | Garage, left wall |
| `hvac-system` | Condenser in the left side yard, air handler in the utility room |
| `eufy-lock`, `eufy-doorbell` | Front door |
| `nest-thermostat` | Hallway |
| `smoke-co-detectors` | Hallway, living room, study, upstairs hall, bedrooms and game room |
| `deco-mesh` | Study, game room and breakfast room |
| `yolink-water-sensor` | By the water heater, kitchen sink and washer |
| `rachio-sprinkler` | Outside wall, right side yard |
| `roof`, `gutters`, `garage-door`, `yoolax-blinds` | Part of the building |

### Controls

| Action | Mouse and keyboard | Touch |
|---|---|---|
| Orbit | Drag | One finger |
| Pan | Right-drag | Two fingers |
| Zoom | Wheel | Pinch |
| Open an asset | Click it or its marker (hover shows its name) | Tap it |
| Close the card, then the panel, then walk mode | Esc, or the X | The X |
| Walk | `W A S D` or arrow keys, drag to look, `Shift` to run | Joystick, drag to look |
| Move an asset (Edit) | Drag it | Drag it |

The top buttons are reset view, day or night, walk through, and emergency (water shutoff and breaker panel). The bottom bar has:

- **Find**: search, and filter by category, status or room. Everything else dims.
- **Views**: outside, x-ray, roof off, one floor, floor plan and bookmarks.
- **Show**: color by status, heatmap or age; labels; sprinklers, airflow, Wi-Fi and string lights.
- **To do**: flies to each item that needs attention.
- **Time**: sun position and blinds.
- **History**: plays service history back by date.
- **Edit**: corrections, as above.

Sprinklers, airflow, Wi-Fi reach and blinds are illustrations, not live device readings.

A real GLB model, if one is ever uploaded to the private R2 bucket (`MODEL_BUCKET`), opens from Views or at `/3d?source=glb`.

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
