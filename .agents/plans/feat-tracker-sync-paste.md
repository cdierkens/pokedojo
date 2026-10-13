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

## Task 4: Adding the `duplicate` outcome to `addGame`
**Files:** `apps/web/app/features/workshop/mutations.ts` (+test), and the layer wiring in `run-effect` / route so `runMutation` also provides `SyncedLogStore`
**Behavior:**
- `addGame` computes the `logKey`, builds the Game and calls `pasteAssign`.
- `AddGameOutcome` gains `{ _tag: "duplicate", gameId, deckId }`, with `deckId` read from the existing Game.
- **Healing:** if the record says assigned but its Game is missing, write the Game and record it.

Tests cover every row of the paste table.
**Depends on:** Tasks 1, 2

## Task 5: Rendering the duplicate Callout on the deck page
**Files:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` (+ feature-level test)
**Behavior:** A `duplicate` result shows an inline `Callout` ("This game is already in your Workshop") linking to `/toolbelt/workshop/{deckId}/{gameId}`. The pasted text stays in the field.
**Depends on:** Task 4

## Task 6: Dismissing the record when a Game is deleted
**Files:** `mutations.ts` (`deleteGame`, `deleteDeck`) (+test)
**Behavior:** For each deleted Game, `findByGameId` and then `save` the record with `{ status: "dismissed", gameId: null, rawLog: null }`. Use bounded concurrency in `deleteDeck`. A store failure fails the mutation, the same as today's game delete failure.
**Depends on:** Task 4 (layer wiring)

## Task 7: Recording imported Games
**Files:** `apps/web/app/features/workshop/import-bundle.ts` (+test)
**Behavior:** After each imported Game is saved, call `recordExistingGame(battleLogKey(game.rawLog), game)`. The import's `SyncedLogStore` requirement is wired the same way as Task 4.
**Depends on:** Tasks 1, 3, 4

## Task 8: Adding the backfill ops command
**Files:** `scripts/commands/tracker-sync-backfill.ts` (+ registration in `scripts/cli.ts`), test
**Behavior:** `pnpm ops tracker-sync backfill-records [--dry-run] [--uid <uid>]` walks every `workspaces/{uid}/games` doc and calls `recordExistingGame` with a bounded concurrency. It prints counts of scanned, recorded, skipped and failed. Reads go through `@pokedojo/db` services. Load the `running-local-scripts` skill before writing it.
**Depends on:** Tasks 1, 3

## Task 9: Extending the E2E
**Files:** `apps/web/e2e/` (tracker spec)
**Behavior:**
- Paste a log that's already assigned and see the duplicate Callout.
- Delete that Game, re-POST the log and confirm it doesn't return to the Inbox.
- Paste it again and confirm it's re-created.
**Depends on:** Tasks 5, 6

## Task 10: Updating docs and running the final gate
**Files:** this plan, `docs/specs/2026-10-12-tracker-log-sync.md` (record the ungated decision, the backfill, the import recording and `pasteAssign`; add the backfill to the Rollout before the flag flip)
**Behavior:** `pnpm lint && pnpm typecheck && pnpm test`, db `test:integration`, the E2E, and a dry run of the backfill against the emulator.
**Depends on:** all

Reviews: an independent lens review plus a separate verdict after Tasks 1–4 (store + mutation), and again after Tasks 5–9, before the PR.
