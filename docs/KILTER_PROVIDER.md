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

Deleted climbs: `GET /api/climbs/customactions` lists `{climbUuid, action, createdAt}` for climbs that were deleted (`DELETED`) or taken back to draft (`CHANGED_TO_DRAFT`) since June 2026: about 30k entries, 3.4 MB, and it takes no date filter. It is fetched every six hours, after the climb pass. Deletions from before June are only caught by the full pass every 14 days.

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

## Writes (not built)

Until the bodies are captured, Slackboard saves Kilter sends, attempts, likes and blocks in the phone's local logbook (`l_local_logs`
and the provider's `tags` table) instead of an outbox that would retry forever. They do not appear in the Kilter app. A log made
on this phone can be edited or deleted here; a log that came from Kilter cannot yet.

Write calls take JSON that maps onto Java classes (`com.climbalong.kilterboardmicroservice.domain.*`: `Log`, `ClimbRating`, `Climb`, `Circuit`, `CircuitClimb`, `UserFollower`, `UserBlockedClimb`, `ReportClimb`, `Wall`, `RecentlyDisplayedClimb`, `UserSettings`). Seen on 2026-11-23: `POST /v2/logs` and `/v2/climb-rating` check that the body's `userUuid` is the caller ("Trying to add log for another user", 401); `POST /v2/logs/bulk` takes an array (an empty one answers 204); climbs are created with `POST /climbs/create-climb/transaction` (a `Transaction` holding a climb); circuits with `POST /circuits` (an "invalid playlist payload" check) and `POST /circuit-climbs`; follows with `POST /followers/user`; blocking with `POST /users/block-climb`; reports with `POST /report-climb`. A well-formed `Log` for a real climb answered 500 with an empty body from an account that had signed in but never opened the official app (`GET /users/user-settings` says "Unable to find a user connected to the ID"), so an account probably has to be set up by the official app first. The field names are not yet confirmed, and a request body that is wrong in a way the server accepts can change a real account, so these are built only against a captured request from the official app.

## Open items

- Writes: capture the official app's requests, then build them behind `submit`. Until then Kilter logs, likes and blocks stay in the phone's local logbook.
- The app's user agent (`KILTER_USER_AGENT` is a placeholder).
- Images: `GET /api/image/{path}` is the route (it answers "Image not found" anonymously); which path and whether a token is needed is not known, so board pictures are unchecked.
- Whether the new controllers use Aurora's Bluetooth packets is unverified.
- Stats at scale: `GET /api/climb-stat/all/{productLayoutUuid}` returns every stat row for a layout in one public response (tens
  of MB). Slackboard fetches it on the first sync and weekly, so climbs have grades without opening each one.
- The board list: the service's own list of a user's boards is not known, so boards are kept on the phone.
