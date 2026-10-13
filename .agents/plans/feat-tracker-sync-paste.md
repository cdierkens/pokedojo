# Tracker Sync Slice 3 — Paste & Delete Integration — Task Breakdown (Pass 1)

Spec: `docs/specs/2026-10-12-tracker-log-sync.md` ("Manual paste", "Deleting a Game", D4/D5, Rollout step 3).

User decisions (this slice):
- **Ungated.** Paste, delete and import write Synced log records in prod as well, so every Game created from deploy onwards has a record.
- **Backfill script.** A one-off ops command writes `assigned` records for existing Games in every workspace. It's idempotent and runs before the prod flag flip.

## Task 1: Moving `battleLogKey` to a shared package ✅
**Files:** `packages/db/src/tracker-sync/log-key.ts` (+test), `packages/db` index, `apps/web/app/features/tracker-sync/receive-battle-log.ts`
**Behavior:** `battleLogKey(raw) = sha256hex(normalizeBattleLog(raw))`. The receive endpoint, the paste flow and the ops script all use it, so they can't drift apart. Refactor only.
**Depends on:** none

**Pass 2:**
- `packages/db/src/tracker-sync/log-key.ts`: `export const battleLogKey = (rawLog: string): string` (sha256 hex of `normalizeBattleLog`). Exported from `packages/db/src/index.ts`. `packages/db` already uses `node:crypto` and is imported by web and scripts.
- `receive-battle-log.ts`: drop `syncedLogKey`; import `battleLogKey` from `@pokedojo/db`. Its tests switch to `battleLogKey`.
- Tests (`log-key.test.ts`): 64-char hex; CRLF and trailing whitespace hash the same as LF; different logs give different keys; equals `createHash("sha256")` of the normalised text.

## Task 2: Adding `SyncedLogStore.pasteAssign` ✅
**Files:** `packages/logic/src/tracker-sync/synced-log-store.ts`, the in-memory store (+test), the Firestore store (+emulator test)
**Behavior:** `pasteAssign(logKey, game, meta)` applies the spec's paste table atomically. It returns `assigned`, `duplicate(gameId)` or `deck-missing`.

| Existing record | Result |
|---|---|
| none | Write the Game and a new `paste`/`assigned` record |
| pending | Write the Game and assign the record |
| dismissed | Write the Game and set the record to assigned |
| assigned | Return `duplicate` and write nothing |

In Firestore it runs as one transaction, so it can't race a concurrent tracker POST or an Inbox assign. Emulator tests cover paste racing a tracker `create`, and paste racing `assign`.
**Depends on:** none

**Pass 2:**
- `synced-log-store.ts`: `SyncedLogPasteResult = { _tag: "assigned" } | { _tag: "deck-missing" } | { _tag: "duplicate"; gameId }`; `SyncedLogPasteMeta = { receivedAt: number }`; `pasteAssign(logKey, game, meta): Effect<SyncedLogPasteResult, SyncedLogStoreError>`. Pure helper `pastedSyncedLog(logKey, game, receivedAt): SyncedLog` builds the born-assigned record: `origin: "paste"`, `status: "assigned"`, `gameId: game.id`, `rawLog`/`preview`/`playerName`/`appVersion`/`tokenId`/`parseError` null, `savedAt: game.createdAt`. Preview stays null: an assigned record is never listed.
- Only an assigned record whose Game still exists is a `duplicate`. If its Game is gone (or `gameId` is null), the paste writes the Game and re-points the record in the same transaction. This is the Task 4 healing, done atomically in the store.
- The check order is record first, then deck: a duplicate wins over `deck-missing`.
- In memory: `makeInMemorySyncedLogStore(saveGame, deckExists?, gameExists?)`, runs under `writeLock`. The Layer wires `gameExists` to `WorkspaceStore.getGame`.
- Firestore: one `runTransaction`. `tx.getAll(record, deck)`, then `tx.get(games/{gameId})` only for an assigned record. Then `tx.set(game)`, and either `tx.update` on the record or `tx.set` of a new one.
- Tests (in-memory + emulator): none → Game and paste record; pending → assigned with `rawLog` null, keeps `origin: "tracker"`; dismissed → assigned; assigned → `duplicate`, no write; assigned with its Game missing → heals; deck missing → `deck-missing`, no write. Emulator races: paste vs tracker `create` (one Game, assigned record), and paste vs Inbox `assign` (one Game).

## Task 3: Adding `SyncedLogStore.recordExistingGame` ✅
**Files:** same as Task 2
**Behavior:** `recordExistingGame(logKey, game)` records a Game that's already written (used by import and backfill). It returns `recorded` or `skipped`:
- **No record:** create a `paste`/`assigned` record.
- **Pending or dismissed:** set the record to assigned with this `gameId`.
- **Already assigned:** leave it alone.

Transactional, and safe to re-run.
**Depends on:** none

**Pass 2:**
- `synced-log-store.ts`: `SyncedLogRecordResult = "recorded" | "skipped"`; `recordExistingGame(logKey, game): Effect<SyncedLogRecordResult, SyncedLogStoreError>`. A new record is `pastedSyncedLog(logKey, game, game.createdAt)`, so the call needs no clock and stays deterministic for backfill re-runs. It writes no Game and doesn't check the deck.
- An assigned record is `skipped` when it already points at `game.id` or at another Game that exists. Like `pasteAssign`, a record whose Game is gone (or whose `gameId` is null) is re-pointed (`recorded`), so backfill heals it.
- In memory: under `writeLock`, using `gameExists`. Firestore: one transaction (`tx.get` record, then `tx.get` the linked Game only when it's another id).
- Tests (in-memory + emulator): none → paste record; pending/dismissed → assigned with `rawLog` null; assigned to the same Game → skipped; assigned to another existing Game → skipped, unchanged; assigned to a missing Game → re-pointed; a second run → skipped; no Game written.

## Task 4: Adding the `duplicate` outcome to `addGame` ✅
**Files:** `apps/web/app/features/workshop/mutations.ts` (+test), and the layer wiring in `run-effect` / route so `runMutation` also provides `SyncedLogStore`
**Behavior:**
- `addGame` computes the `logKey`, builds the Game and calls `pasteAssign`.
- `AddGameOutcome` gains `{ _tag: "duplicate", gameId, deckId }`, with `deckId` read from the existing Game.
- **Healing:** if the record says assigned but its Game is missing, write the Game and record it.

Tests cover every row of the paste table.
**Depends on:** Tasks 1, 2

**Pass 2:**
- `mutations.ts`: `AddGameOutcome` gains `{ _tag: "duplicate"; deckId; gameId }`. `addGame` becomes `Effect<AddGameOutcome, SyncedLogStoreError | UnmatchedBattleLogLineError | WorkshopNotFoundError | WorkspaceStoreError, SyncedLogStore | WorkspaceStore>`. After it builds the Game, it calls `pasteAssign(battleLogKey(rawLog), game, { receivedAt: game.createdAt })`:
  - `assigned` → `saved`.
  - `deck-missing` → `WorkshopNotFoundError(deck)`.
  - `duplicate` → `getGame(gameId)`. If the Game exists, return `duplicate` with its `deckId`. If it's gone (deleted after the transaction), retry once; the store then heals the record. If it's still gone, fail with `SyncedLogStoreError`.
  - Ambiguous and unparseable logs touch no record.
- Healing itself lives in the store (Task 2), so it's atomic. `addGame` only covers the window between the transaction and the `getGame` read.
- `workshop.server.ts`: `runMutationEffect`/`mutateWorkspaceEffect` become generic in the program's requirements `R`. `runMutation` provides `workshopStoresLive(uid)` (`WorkspaceStoreLive` merged with `SyncedLogStoreLive`) and maps `SyncedLogStoreError` to 503. Every workshop mutation route gets both stores, and Tasks 6 and 7 reuse it.
- Tests (`mutations.test.ts`, run on the in-memory `SyncedLogStore` Layer over the in-memory `WorkspaceStore`):
  - none → saved, with a paste record pointing at the Game.
  - pending → saved, the record is assigned and the Inbox is empty.
  - dismissed → saved and assigned.
  - assigned with its Game present → duplicate, with the existing Game's `deckId` (another deck), and no new Game.
  - the same log pasted again (CRLF) → duplicate.
  - assigned with its Game gone → saved and re-pointed.
  - ambiguous → no record.
  - a stub store answering `deck-missing` → `WorkshopNotFoundError`.
  - a stub `duplicate` of a vanished Game → retried, then saved; one that stays vanished → `SyncedLogStoreError`.

## Task 5: Rendering the duplicate Callout on the deck page ✅
**Files:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` (+ feature-level test)
**Behavior:** A `duplicate` result shows an inline `Callout` ("This game is already in your Workshop") linking to `/toolbelt/workshop/{deckId}/{gameId}`. The pasted text stays in the field.
**Depends on:** Task 4

**Pass 2:**
- `AddGameForm` moves out of the route into `features/workshop/AddGameForm.tsx`, so it can be tested at the feature level. The route imports it.
- A `duplicate` outcome renders `Callout variant="info"` titled "This game is already in your Workshop", with a `Link` "Open the existing game" to `/toolbelt/workshop/{deckId}/{gameId}`. The `deckId` is the existing Game's, which may be another deck.
- The textarea stays uncontrolled inside `fetcher.Form`, so the pasted text survives.
- Tests (`AddGameForm.test.tsx`, `createRoutesStub` with a stub action): duplicate → Callout, link href, text kept; unparseable → error Callout, no duplicate notice.

## Task 6: Dismissing the record when a Game is deleted ✅
**Files:** `mutations.ts` (`deleteGame`, `deleteDeck`) (+test)
**Behavior:** For each deleted Game, `findByGameId` and then `save` the record with `{ status: "dismissed", gameId: null, rawLog: null }`. Use bounded concurrency in `deleteDeck`. A store failure fails the mutation, the same as today's game delete failure.
**Depends on:** Task 4 (layer wiring)

**Pass 2:**
- Race: delete G, then a paste of the same log finds G gone and re-points the record at G2. A blind `save(dismissed)` landing after that would leave live G2 behind a dismissed record. So the store gains `dismissAssigned(logKey, gameId): Effect<"dismissed" | "not-assigned", SyncedLogStoreError>`. It sets `dismissed` with `gameId`/`rawLog` null only while the record is `assigned` to that `gameId` (one Firestore transaction; in memory under `writeLock`).
- `mutations.ts`: `deleteGameAndRecord(gameId)` = `deleteGame`, then `findByGameId` → `dismissAssigned`. The Game goes first, so a failed delete never leaves a live Game with a dismissed record. Dismissal is best-effort (see Review fixes T5–T8): a failure is logged and the delete still succeeds. The record then still points at a missing Game, which the next paste or import heals. `deleteGame` uses it. `deleteDeck` keeps the deck doc first, then runs every Game and version delete with concurrency 4 (`mode: "either"`) and fails with the first error after all have run. Both now require `SyncedLogStore`, which `runMutation` already provides.
- Tests: in memory + emulator for `dismissAssigned` (matching → dismissed; another Game, pending, dismissed, missing → not-assigned, untouched). Emulator race: `dismissAssigned` vs a re-paste leaves the record assigned to the new Game. `mutations.test.ts`: delete dismisses, and a re-paste recreates the Game; `deleteDeck` dismisses every record; a Game with no record deletes; a failing `dismissAssigned` still deletes (superseded, see Review fixes T5–T8).

## Task 7: Recording imported Games ✅
**Files:** `apps/web/app/features/workshop/import-bundle.ts` (+test)
**Behavior:** After each imported Game is saved, call `recordExistingGame(battleLogKey(game.rawLog), game)`. The import's `SyncedLogStore` requirement is wired the same way as Task 4.
**Depends on:** Tasks 1, 3, 4

**Pass 2:**
- `importBundleEffect` now needs `SyncedLogStore | WorkspaceStore`, and `ImportBundleError` gains `SyncedLogStoreError`. Each Game is written through `importAssign(battleLogKey(game.rawLog), game)` (was `saveGame` + `recordExistingGame`; see Review fixes T5–T8), still in sequence.
- The route's import action already runs through `runMutation`, which provides both stores. Its `onError` switch adds a `SyncedLogStoreError` case that maps to 503, alongside `WorkspaceStoreError`.
- Tests (`import-bundle.test.ts`, on the in-memory stores): an imported Game gets an assigned `paste` record, and a re-import leaves it unchanged; a pending tracker record for the same log becomes assigned to the imported Game.

## Task 8: Adding the backfill ops command ✅
**Files:** `scripts/commands/tracker-sync-backfill.ts` (+ registration in `scripts/cli.ts`), test
**Behavior:** `pnpm ops tracker-sync backfill-records [--dry-run] [--uid <uid>]` walks every `workspaces/{uid}/games` doc and calls `recordExistingGame` with a bounded concurrency. It prints counts of scanned, recorded, skipped and failed. Reads go through `@pokedojo/db` services. Load the `running-local-scripts` skill before writing it.
**Depends on:** Tasks 1, 3

**Pass 2:**
- `backfillSyncedLogRecords` (`packages/db/src/tracker-sync/backfill-records.ts`) takes `{ dryRun, storesFor(uid), uid }` and needs `WorkspaceDirectory`. It runs 2 workspaces and 8 Games at a time. Per-game failures, plus a failed workspace (layer build or `listGames`), are counted and listed. The run never aborts on them.
- A dry run reads only. It mirrors `recordExistingGame`'s outcome, and a log filed by 2 Games counts once.
- `WorkspaceStore.listGames` lists all Games in a workspace, including Games whose deck is gone. A `WorkspaceDirectory` Tag (`listUids`) has a Firestore implementation using `listDocuments()`, which also returns workspaces that have no workspace doc. Invalid uids are filtered out.
- Undecodable Game docs are dropped with a warning by `decodeFirestoreDocs`, so they are not scanned. `listGames` reports how many were dropped, and the report prints `undecodable=N` (see Review fixes T5–T8).
- `scripts/commands/tracker-sync.ts` registers `tracker-sync backfill-records [--dry-run] [--uid]`. It prints a single counts line, writes failures to stderr, and sets exit code 1 when anything fails.
- Emulator run, seeded with 2 workspaces and 5 Games (one log filed twice, one with a pending tracker record):
  - dry run: `workspaces=2 scanned=5 would record=4 skipped=1 failed=0`
  - real run: `recorded=4 skipped=1`
  - re-run: `recorded=0 skipped=5`

## Task 9: Extending the E2E ✅
**Files:** `apps/web/tests/e2e/tracker-sync.spec.ts`
**Behavior:**
- Paste a log that's already assigned and see the duplicate Callout.
- Delete that Game, re-POST the log and confirm it doesn't return to the Inbox.
- Paste it again and confirm it's re-created.
**Depends on:** Tasks 5, 6

## Task 10: Updating docs and running the final gate ✅
**Files:** this plan, `docs/specs/2026-10-12-tracker-log-sync.md` (record the ungated decision, the backfill, the import recording and `pasteAssign`; add the backfill to the Rollout before the flag flip)
**Behavior:** `pnpm lint && pnpm typecheck && pnpm test`, db `test:integration`, the E2E, and a dry run of the backfill against the emulator.
**Depends on:** all

## Deviations

- **Task 1:** `battleLogKey` lives in `packages/db`, which already uses `node:crypto` and is a dependency of both `apps/web` and `scripts`. The receive endpoint's `syncedLogKey` is gone, and its key test moved to `log-key.test.ts`.
- **Task 2:** `SyncedLogPasteMeta` is just `{ receivedAt }`. A born-assigned record (`pastedSyncedLog`) has a null `preview`, because an assigned record is never listed, and `savedAt: game.createdAt`. Task 4's healing moved into `pasteAssign`: an assigned record whose Game is gone (or whose `gameId` is null) is re-pointed in the same transaction instead of returning `duplicate`. `makeInMemorySyncedLogStore` gains an optional third `gameExists` check, which the Layer wires to `WorkspaceStore.getGame`.
- **Task 3:** `recordExistingGame` sets `receivedAt`/`savedAt` to `game.createdAt`, so backfill needs no clock. An assigned record whose Game is gone is re-pointed (`recorded`), not left alone, so backfill heals it. A record assigned to another Game that exists is `skipped`.
- **Task 4:** `addGame` retries `pasteAssign` once when the `duplicate`'s Game vanished before `getGame` could read it. If it's gone again, `addGame` fails with `SyncedLogStoreError`. `runMutation` now provides `workshopStoresLive(uid)` (`WorkspaceStoreLive` merged with `SyncedLogStoreLive`) to every workshop mutation. `runMutationEffect` and `mutateWorkspaceEffect` are generic in the program's requirements. `SyncedLogStoreError` is in `runLoader`'s base error map (503). `route-actions.test.ts` mocks `SyncedLogStoreLive` with a fresh in-memory store per request. Until Task 5, the deck page gets a `duplicate` as `ok` action data and doesn't render it.
- **Task 5:** `AddGameForm` was extracted to `features/workshop/AddGameForm.tsx` for the feature-level test.
- **Task 6:** the plan's blind `save` became a new store method, `dismissAssigned(logKey, gameId)`. It only dismisses a record still assigned to that Game, so a delete can't dismiss a record that a concurrent paste re-pointed at a new Game.
- **Task 8:** the testable program lives in `packages/db`, because `scripts` has no test runner, and the command is a thin wrapper around it. The file is `scripts/commands/tracker-sync.ts`, not `tracker-sync-backfill.ts`, so later subcommands can join it. Supporting changes: `WorkspaceStore.listGames` and a new `WorkspaceDirectory` service.
- **Task 9:** the existing tracker test is extended (renamed "…, re-paste, delete, revoke") rather than adding a test, because a re-POST needs the signed-in token. After the re-file check it pastes the log on the deck (duplicate `Callout`, link to `{deckPath}/{gameId}`, still "Games (1)"), deletes the Game, re-POSTs (200, `dismissed`, Inbox empty) and pastes again (Game re-created, "Games (1)"). The deck path is captured after `toHaveURL`, because the existing `getByLabel("Deck name")` assertion also matches the index's "New deck name" input and passes before the navigation. No existing assertion or timeout changed.
- **Task 10:** spec gains D15 (ungated writes) and D16 (backfill), the store method list, live-Game/heal rules, the `addGame` preflight, `dismissAssigned`, import duplicates, a Backfill section and Rollout step 4 (backfill before the flag flip, explicit user approval). The non-goal "Backfilling `logKey` records for Games created before launch, or for imported bundles" is removed. `CONTEXT.md` Synced log notes that the record outlives assignment; Inbox is unchanged.
- **Commits:** the pre-commit `lint --fix` re-sorted imports after staging. Task 1's import order landed in the Task 2 commit, and Task 3's in the Task 4 commit.

## Review fixes (core)

- **Duplicate preflight in `addGame`.** `addGame` computes `battleLogKey` first and reads the record with `SyncedLogStore.get`. If it's `assigned` and its Game still exists, it returns `duplicate` straight away, before the deck lookup, `resolvePlayers` and the parse. So re-pasting a filed log never asks "Which player are you?" and never reports it unparseable. Pending, dismissed and stale records (Game missing) take the normal path, and `pasteAssign` is still the transactional authority. Tests: duplicate for a filed ambiguous log; duplicate for a filed unparseable log; a stale record with an ambiguous log still reaches the picker; the existing heal test still saves.

Gate (after Task 4): `pnpm lint && pnpm typecheck && pnpm test` green (web 483, logic 516, db 269); db `test:integration` 48/48 against the Firestore emulator.

Gate (after Task 10): `pnpm lint && pnpm typecheck && pnpm test` green (web 507, logic 530, db 275); db `test:integration` 60/60 on the Firestore emulator (non-default port); E2E `workshop` project 3 consecutive runs 4/4 with `--retries=0`, `content` 16/16 (client-only server, real dev Firestore for content); emulator backfill dry run `failed=0`, reporting duplicates and `undecodable`.

Reviews: an independent lens review plus a separate verdict after Tasks 1–4 (store + mutation), and again after Tasks 5–9, before the PR.

## Review fixes (T5–T8)

- **Best-effort dismissal; `deleteDeck` runs to completion.** `deleteGameAndRecord` catches `SyncedLogStoreError` from the dismissal and logs a warning, so a completed delete reports success. `deleteDeck` runs every Game and version delete (`mode: "either"`, concurrency 4) and then fails with the first error. `deleteGame`/`deleteDeck` no longer list `SyncedLogStoreError`. Spec §Deleting a Game amended: a stale record pointing at a missing Game is harmless (receive ignores existing records; paste and import heal). Tests: `deleteGame` succeeds and the Game is gone when dismissal fails; `deleteDeck` with failing dismissals deletes every Game and version; one failing `deleteGame` still deletes the other Game and the versions, then reports `WorkspaceStoreError`.
- **A Game whose deck is gone counts as missing.** `pasteAssign` and `recordExistingGame` read the linked Game's deck in the same transaction (Firestore `linkedGameLive`; in memory the Layer's `gameExists` checks the deck). `addGame`'s `filedDuplicate` preflight and `pasteGame`'s duplicate branch use `liveGame` (Game plus its deck). Tests: in-memory and emulator heal for `pasteAssign` and `recordExistingGame` on an orphaned Game; `addGame` saves and re-points when the filed Game's deck is gone; a stubbed `duplicate` of an orphan is retried and saved.
- **Import writes a Game and its record atomically.** New `SyncedLogStore.importAssign(logKey, game)` → `"imported" | "duplicate"`: one transaction that writes the Game and points the record at it. A record already on `game.id` just re-writes the Game (idempotent re-import); one on another live Game (Game and deck present) is a `duplicate` and writes nothing; a record whose Game or its deck is gone is re-pointed. `importBundleEffect` uses it instead of `saveGame` + `recordExistingGame`, and `ImportSummary` gains `duplicates` (`games` now counts only written Games). `ImportStatus` (exported for its test) appends "Skipped N game(s) already in your Workshop." `recordExistingGame` stays for the backfill. Tests: in-memory and emulator `importAssign` (new, pending/dismissed, re-import, duplicate, gone and deck-gone heal); import of a log assigned to another live Game writes no Game; two same-log Games in one bundle keep the first; a stale record heals; a failing `importAssign` on the second Game stops the import with the first written and the second not; `ImportStatus` renders the skipped count.
- **Backfill picks a deterministic winner and reports duplicates.** `backfillSyncedLogRecords` groups a workspace's Games by `battleLogKey`, sorts each group oldest `createdAt` first (id breaks ties) and runs groups concurrently but each group in order, so the oldest Game takes the record on every run. `recordExistingGame` now returns `duplicate` (record on another live Game) apart from `skipped` (record already on this Game). `BackfillReport` gains `duplicates` and `duplicateGames` (`{ uid, gameId }`). The dry run's `claimed` map (logKey → gameId) also checks the claimer is live, mirroring a real run. Tests: two same-log Games (newer listed first) → the older is recorded, the newer is a duplicate, in dry and real runs; a re-run reports skipped 1, duplicates 1; the store tests' "assigned to another live Game" case now expects `duplicate`.
- **Undecodable count.** `WorkspaceStore.listGames` returns `WorkspaceGameListing` (`{ games, undecodable }`); Firestore sets `undecodable` to raw docs minus decoded Games, in memory it's 0. `BackfillReport.undecodable` sums it and the command prints `undecodable=N`. Tests: emulator `listGames` counts a bad Game doc; a backfill over a stubbed listing reports `undecodable: 2`.
- **`BackfillFailure` is a tagged error.** It's `Data.TaggedError("BackfillFailure")`, built with `new BackfillFailure({...})` at both `mapError` sites. Test: the failures in the run-to-completion test are `BackfillFailure` instances tagged `"BackfillFailure"`.
- **Backfill announces its target.** Before a real (non-dry) run, `pnpm ops tracker-sync backfill-records` prints `Writing to project=<id> via emulator <host>` or `via REAL Firestore`. The project id comes from `firestoreProjectId()`, the same resolver `getDb` uses. No `--yes` prompt. Verified by the emulator backfill run (scripts have no test runner).

## Review fixes (final)

- **Backfill never lets an orphaned Game claim a record.** `recordExistingGame` and `importAssign` read the incoming Game's deck inside their transaction (Firestore `getAll(record, deck)`; in memory the Layer's `deckExists`) and return `deck-missing` without writing. `recordExistingGame` checks `skipped` and `duplicate` first, so a record already on a live Game (even a newer one) stays and the older Game is a duplicate. `BackfillReport` gains `orphaned` and `orphanedGames`; the dry run predicts it with a deck read after the claim check; the command prints `orphaned=N` and `orphaned <uid>/<gameId> (deck missing)`. Import handles the literal exhaustively (`Record<SyncedLogImportResult, number>`): `ImportSummary` gains `orphaned`, and `ImportStatus` appends "Skipped N game(s) whose deck isn't in the backup or your Workshop." Spec Backfill/Import/store sections updated. Tests: in-memory and emulator `recordExistingGame`/`importAssign` deck-missing (new key and pending record untouched); backfill (in-memory + new `backfill-records.emulator.test.ts`) with a record on a newer live Game → recorded 0, duplicates 1, skipped 1; an oldest Game with a missing deck then a live Game → recorded 1, orphaned 1 in dry and real runs; import of a Game with no deck → orphaned 1, no record; `ImportStatus` orphaned line.
- **Import keeps the oldest Game of a log.** `importBundleEffect` sorts `bundle.games` by `createdAt` ascending (id breaks ties) before `importAssign`, matching the backfill's winner. Spec §Importing a bundle updated. Test: a bundle with the newer same-log Game first keeps the older one (duplicates 1, record on the older Game).
- **Banner names the database and runs on dry runs too.** `@pokedojo/db` exports `firestoreDatabaseId()` (`FIRESTORE_DATABASE_ID` or `(default)`), which `getDb` now uses. `pnpm ops tracker-sync backfill-records` prints one banner before every run: `Writing to project=<id> database=<db> via emulator <host>` / `via REAL Firestore`, prefixed `[dry-run] Reading from` on a dry run. No `--yes`. Test: `firestore.test.ts` covers both resolvers (default and env); the banner itself is verified by the emulator dry run (scripts have no test runner).
- **Spec: transaction claim scoped.** The "Live Game" paragraph now says only the store methods (`pasteAssign`, `importAssign`, `recordExistingGame`, `dismissAssigned`) read and write in one transaction and are the authority; `addGame`'s preflight, `pasteGame`'s re-read (with its one retry) and the backfill dry run are advisory reads that a concurrent write can overtake. Docs only.
- **Glossary: Log record.** `CONTEXT.md` keeps **Synced log** as the tracker-delivered entity awaiting a deck and adds **Log record**: the durable dedupe record (`syncedLogs/{logKey}`) shared by tracker, paste, import and backfill. The spec's vocabulary line lists Log record and the store section defines it with the same wording. Docs only.
