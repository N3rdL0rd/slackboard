# Kilter Board provider

Kilter left Aurora in March 2026. The new Kilter app (Flutter) talks to its own services. This is what Slackboard needs to be a second client for them. Facts were observed on 2026-11-23 from the public admin web bundle and by calling the endpoints with one test account; nothing here is documented by Kilter and any of it can change.

## Ground rules

- **Another client of the same servers.** Slackboard does what the official app does, no more: same sign-in, same sync, same social features, same limits. It does not scrape: the full climb download happens once per install, then only the tail is fetched, and responses are cached.
- **Bring your own account.** No credentials in the repo, fixtures, tests or build. The password is sent to Kilter's identity server once and never stored; only the refresh token is kept, in the platform keystore (as the other providers' tokens are).
- **Identify as the app.** Kilter tells its app and its admin portal apart partly by user agent, and Slackboard is an app client, so Kilter requests send the official app's user agent (one constant, `KILTER_USER_AGENT`), never an admin one and never a browser's. The exact string is not known yet: it has to be captured from the official app's own traffic, and until then the constant is a placeholder. Slackboard never calls `/api/admin/*`.
- **Same account, same data.** Logs, ratings, circuits and follows written here must show up in the official app and the other way round. Nothing is kept only locally unless it is a Slackboard-only feature.
- **Fast because local.** Climbs, stats and reference data live in the provider's own SQLite file and every list, filter and search runs there.

## Services

| Service | Host | Use |
|---|---|---|
| Identity (Keycloak, realm `kilter`) | `idp.kiltergrips.com` | OpenID Connect tokens |
| Portal REST API | `portal.kiltergrips.com/api` | climbs, stats, logs, circuits, follows, walls |
| Sync (PowerSync) | `sync1.kiltergrips.com` (from `GET /api/powersync`) | reference data, per-user buckets, circuits |

### Sign-in

The official app uses the browser (authorization-code) flow. The `kilter` client only accepts redirect URIs registered for the official app, so a third-party client cannot use it. The password grant works (`grant_type=password`, `client_id=kilter`, `scope=openid offline_access`) and is the only route, as in BoardLib. The access token lasts 4 hours; refresh with the `refresh_token` grant. The email address is the username. The same bearer token is accepted by the portal and the sync host.

### Climbs

Public climb data needs no sign-in: the climb endpoints below and `GET /api/climb-stat/{uuid}` answer anonymously (checked 2026-11-23). Slackboard still sends the account's token, as the official app does. Ids are **case-sensitive** on the service and come in three spellings (lower-case hex, upper-case hex, dashed UUID), so the spelling a climb arrived with is kept (`kilter_climb_ids`).

`POST /api/climbs/climbdetails/productName/edges` with `{productName, edgeLeft, edgeRight, edgeBottom, edgeTop, limit, offset}` returns an array. All edge fields are required. `.../edges/count` returns the total. Order is oldest first, so new climbs are at the tail. A climb appears once per layout it fits, so key on `(climbUuid, productLayoutUuid)`. Date filters are ignored, so edits and deletions of old climbs are not visible incrementally; a periodic full re-diff is needed.

Per-climb stats: `GET /api/climb-stat/{climbUuid}` (every angle; `currentDifficultyId` is the displayed grade, `officialKilterDifficulty` the benchmark one). `GET /api/climbs/curated` (signed in) returns the curated climbs with 5.6k stats rows in one 4.5 MB response. A bulk form for every climb is not known: `POST /api/climbs/climbdetails/stats` exists and answers `[]` for every body tried (its filter class has `name`, `sortBy`, `limit` and `offset`), probably because it needs more context than an anonymous call has.

Own logs: `GET /api/logs`. A log is the attempts at one angle (`topped`, `flashed`, `attempts`, `climbRating`); a topped one becomes an ascent, the rest a bid.

`climbConcat` is `h<placement id>p<role>` repeated (`h1404p12h1408p12`), the same information as Aurora's `p<placement>r<role>` frames.

### Reference data (PowerSync stream)

`POST /sync/stream` with `{"buckets":[],"include_checksum":true,"raw_data":false,"client_id":"…"}` streams NDJSON: `checkpoint`, `data` (rows as plain JSON with `op`, `object_type`, `object_id`, `data`), `checkpoint_complete`. About 47k rows, 3 s. Tables: `products`, `product_layouts`, `mounting_holes`, `holds`, `hold_sets`, `hold_placements` (carries `led_position`), `placement_types`, `difficulty_grades`, `gyms`, `walls` (gym walls), `circuits`, `circuit_climbs`, `climb_beta_links`, plus per-user rows.

## Mapping onto the existing schema

Slackboard's tables follow Aurora's integer ids. The new service uses strings. Per provider database:

| Aurora table | From |
|---|---|
| `products` | `products` (id = stable index of the name) |
| `layouts` | `product_layouts` (numeric ids kept; the one UUID layout gets a stable synthetic id) |
| `product_sizes` | one per layout, edges from `product_layouts` |
| `holes` | `mounting_holes` (id as number, mirror found by reflecting x) |
| `placements`, `leds` | `hold_placements` (`led_position` is the LED index) |
| `sets` | `hold_sets` (`hold_set_value` is the mask bit) |
| `placement_roles` | `placement_types` (`short_ref` is the role id; 12 to 15 are start, middle, finish, foot) |
| `climbs` | climb endpoint, frames rewritten `h…p…` to `p…r…` |
| `climb_stats` | per-climb stats: curated set, logged climbs, and climbs the user opens |
| `ascents`, `bids` | `GET /api/logs` (replaced on every sync) |
| `circuits`, `circuits_climbs` | sync stream |

The local user id is 1: the account id is a UUID and the local file is already per account.

## Open items

- Writes (logs, ratings, circuits, follows): body shapes for `/api/v2/logs`, `/api/v2/climb-rating`, `/api/climbs/create-climb/transaction` are not known yet. Capture them from a real session before building; until then Slackboard is read-only for Kilter.
- Whether the new controllers use Aurora's Bluetooth packets is unverified.
- Stats at scale: no bulk endpoint is known.
