# Architecture

Slackboard is a React Native (Expo) app written in strict TypeScript. The design rule is: **logic lives in plain functions that
can be tested without a phone, and the screens are thin.**

```
src/app/ (screens)  ->  src/state/ (stores)  ->  src/core/ (pure logic)
                              |                        ^
                         src/data/ (SQLite)  ----------+   via the small `Db` interface
                         src/providers/ (one entry per service)
```

## Layers

### `src/core/`: pure logic

No React, no native modules, no platform calls. Everything here has unit tests (`*.test.ts`) that run in Node.

- **API and sync** (`api.ts`, `sync.ts`, `outbox.ts`): a small API client; an incremental sync engine; and an outbox that queues
  changes made offline and sends them in order when the network is back.
- **Database** (`db.ts`, `schema.ts`, `repo.ts`, `localMigrations.ts`): `Db` is a five-method interface (`exec`, `run`, `all`,
  `batch`, `transaction`). The app implements it with `expo-sqlite`; the tests implement it with `node:sqlite` (`nodeDb.ts`).
  Queries are plain SQL in `repo.ts`. Local tables are added by the ordered migrations in `localMigrations.ts`.
- **Climbs**: frame codec (`frames.ts`), grade scale (`grades.ts`, `gradeTable.ts`), filters and sorting (`filters.ts`), swipe
  and circuit helpers.
- **Bluetooth** (`led.ts`, `ble.ts`, `moonboard.ts`): packet encoders and the connection state machine, as pure functions.
- **Activities** (`activity.ts`, `days.ts`, `logTimeline.ts`): one model over board, off-board, roped and training entries, and the
  calendar functions every day-based feature shares.
- **Progress**: stats (`stats.ts`), suggestions (`suggest.ts`), off-board climbs (`outside.ts`), celebrations (`celebrate.ts`),
  streaks (`streak.ts`), goals and milestones (`goals.ts`, `milestones.ts`), reviews (`review.ts`, `reviewShare.ts`), body notes and
  rest nudges (`body.ts`, `nudge.ts`), the load model (`load.ts`).
- **Training**: roped climbs (`roped.ts`), the exercise library (`src/data/exercises.ts`), the session runner (`sessionRunner.ts`),
  the planner and its adaptation (`planner.ts`, `adapt.ts`, `styleProfile.ts`), and notifications (`notifications.ts`).
- **Watch link** (`wear.ts`, `remote.ts`, `remoteDispatch.ts`): message validation, and the phone's answers to the Wear OS app.
- **Data portability**: export and backup (`export.ts`, `backup.ts`, `autoBackup.ts`); see [BACKUP.md](BACKUP.md).

### `src/data/`

The only place that touches the database engine. `sqlite.ts` opens one database per service plus one local database. The rest is
static data: the exercise library and hang protocols, the roped grade list, and board and MoonBoard hold art.

### `src/providers/`

A `Provider` describes one service: its host and image host, how its boards advertise over Bluetooth, which features it supports,
and how its grades map to the shared scale. `tension.ts`, `decoy.ts`, `grasshopper.ts`, `soill.ts`, `touchstone.ts` and
`auroraBoard.ts` are small wrappers over the shared Aurora implementation (`aurora.ts`); `kilter.ts` is the newer Kilter service, with
its own client and sync in `core/kilterApi.ts`, `core/kilterSync.ts` and `core/kilterMap.ts`; `moonboard.ts` is a local-only provider
with no server. Adding another Aurora-platform brand is one new file and one line in `index.ts`.

### `src/state/`

Zustand stores: persisted settings and sign-in sessions (tokens in the platform keystore), the in-memory view of the database,
sync progress, suggestions, activities, the planner, goals, the Bluetooth connection, the climb timer and the watch link.

### `src/ui/` and `src/app/`

Components and expo-router screens. Colours, type and sizes come from `src/tokens.json`, which follows `design/DESIGN_SPEC.md`.

## Data and where it lives

| Data | Where | Survives reinstall? |
|---|---|---|
| Climbs, holes, stats, your server-side logs and circuits | A per-service SQLite database, a mirror of the service | Yes, by signing in and syncing |
| Sign-in token | Platform keystore | No |
| Gym, outdoor and roped climbs, training, goals, plans, projects, body notes, MoonBoard logs, unpublished circuits, spaces | The local SQLite database (`l_*` tables) | **No, unless backed up** |
| UI settings, last angle and filters per board | Persisted app state | No |

The local database is never dropped by a version change; tables are only added or altered by migration. It is the one place data exists nowhere else.

## Grades

Every service has its own difficulty numbers. They are mapped to a **shared scale**, the V grade plus a fraction (V3.5 is half way
through V3), so grades from different boards compare. Gym and outdoor grades are offset before they are compared with board
grades (outdoor +1 V, gym -0.5 V); the grade stored and shown is always the one the user logged.

## Providers

The Aurora platform is a plain HTTPS service with form-encoded writes and a table-by-table sync. Services that are not Aurora can be added behind
the same `Provider` interface; MoonBoard is the example of one with no server.

## Testing

```sh
npm test            # unit tests, no device needed
npm run typecheck
```

Tests cover the logic in `src/core/` against an in-memory database, including the sync engine, the outbox, the packet encoders,
filters, stats, suggestions and the backup round trip. Screens have no automated tests.
`scripts/fake-board.py` pretends to be a board controller over Bluetooth, and `scripts/live-sync.ts` runs a sync against a real
account from the command line.
