# Tracker Sync Slice 2 — Inbox — Task Breakdown (Pass 1)

Spec: `docs/specs/2026-10-12-tracker-log-sync.md` (sections "Assign Synced logs", "Inbox", Rollout step 2).
Out of scope (Slice 3): `addGame` duplicate outcome, delete dismissing the record.

## Task 1: Adding `versionAt` ✅
**Files:** `packages/logic/src/workshop/version-at.ts` (+test), `packages/logic/src/workshop/index.ts`
**Behavior:** Pure `versionAt(versions, savedAt)` returns the newest DeckVersion with `createdAt ≤ savedAt`, falling back to the oldest (D12).
**Depends on:** none

**Pass 2:**
- `packages/logic/src/workshop/version-at.ts`: `export const versionAt = (versions: readonly DeckVersion[], savedAt: number): Option.Option<DeckVersion>` (input order not assumed; `none` only for an empty list).
- Export from `packages/logic/src/workshop/index.ts`.
- Tests (`version-at.test.ts`): empty → none; picks newest with `createdAt ≤ savedAt` from unsorted input; exact-equal `createdAt` counts; all versions newer → oldest.

## Task 2: Extracting `buildGameFromLog` ✅
**Files:** `apps/web/app/features/workshop/mutations.ts` (+test)
**Behavior:** Refactor only. Pull the parse → summary → archetype → mint-id part of `addGame` into `buildGameFromLog({ rawLog, deck, deckVersionId, localPlayerName, opponentName, profiles, createdAt })`. `addGame` behaves the same and its tests stay green.
**Depends on:** none

**Pass 2:**
- `mutations.ts`: `export interface BuildGameFromLogArgs { createdAt: number; deck: Deck; deckVersionId: string; localPlayerName: string; opponentName: string; profiles: readonly ArchetypeDetectionProfile[]; rawLog: string }` and `export const buildGameFromLog = (args): Effect.Effect<Game, UnmatchedBattleLogLineError>` (pure apart from id minting; no store write). `addGame` calls it with `deck.currentVersionId` and `now`.
- Tests (`mutations.test.ts` → `describe("buildGameFromLog")`): builds a Game with the given version/createdAt/side, derived summary, `opponentArchetype: null`, a `game-` id, and saves nothing; fails with `UnmatchedBattleLogLineError` on an unreadable log. Existing `addGame` tests unchanged.

## Task 3: Extending the `SyncedLogStore` interface and the in-memory store ✅
**Files:** `packages/logic/src/tracker-sync/synced-log-store.ts`, `in-memory-synced-log-store.ts` (+test)
**Behavior:** Add `listPending` (newest `savedAt` first), `findByGameId`, `save`, and `assign(logKey, game)`. `assign` returns `"assigned" | "not-pending"`, writes the Game through an injected sink, and sets `status: assigned, gameId, rawLog: null`. The in-memory store wires the sink to the in-memory WorkspaceStore so tests see the Game.
**Depends on:** none

**Pass 2:**
- `synced-log-store.ts`: `export type SyncedLogAssignResult = "assigned" | "not-pending"`; `SyncedLogStoreService` gains `listPending: Effect<readonly SyncedLog[], SyncedLogStoreError>`, `findByGameId: (gameId) => Effect<Option<SyncedLog>, SyncedLogStoreError>`, `save: (log) => Effect<void, SyncedLogStoreError>`, `assign: (logKey, game: Game) => Effect<SyncedLogAssignResult, SyncedLogStoreError>`.
- `in-memory-synced-log-store.ts`: `export type InMemoryGameSink = (game: Game) => Effect<void, WorkspaceStoreError>`; `makeInMemorySyncedLogStore(saveGame: InMemoryGameSink): Effect<SyncedLogStoreService>` (was a bare Effect; `assign` serialised by a 1-permit semaphore, sink errors → `SyncedLogStoreError`, record untouched); `InMemorySyncedLogStoreLayer: Layer<SyncedLogStore, never, WorkspaceStore>` sinks into `WorkspaceStore.saveGame`. Callers in `apps/web/app/features/tracker-sync/*.test.ts` pass `() => Effect.void`; `brokenStore` gains the new methods.
- Tests (`in-memory-synced-log-store.test.ts`): `listPending` only pending, newest `savedAt` first; `findByGameId` hit/miss; `save` upserts; `assign` pending → "assigned", sink gets the Game, record `assigned`/`gameId`/`rawLog: null`; assign on assigned/dismissed/missing → "not-pending", sink not called; concurrent assigns → exactly one "assigned", one sink call; sink failure → `SyncedLogStoreError`, record stays pending; Layer + `InMemoryWorkspaceStoreLayer` → Game readable via `WorkspaceStore.getGame`.

## Task 4: Implementing the Firestore `SyncedLogStore` additions ✅
**Files:** `packages/db/src/tracker-sync/synced-log-store-firestore.ts` (+emulator test)
**Behavior:**
- `listPending` runs a `where status == pending` query and sorts in memory, so no composite index is needed.
- `findByGameId` queries on `gameId`.
- `save` uses `set`.
- `assign` is a transaction: it re-reads the record, requires `pending`, writes `workspaces/{uid}/games/{id}` and updates the record.

Emulator tests cover a concurrent double-assign producing one Game.
**Depends on:** Task 3

**Pass 2:**
- `packages/db/src/workspace/workspace-store-firestore.ts`: export `workspaceDocRef(db, uid, name: "decks" | "games" | "versions", id): DocumentReference` (the store's own `ref`). Games are written as-is (`set(game)`), so there's no separate encoder; `assign` reuses the path helper.
- `packages/db/src/tracker-sync/synced-log-store-firestore.ts`: replace the T3 not-implemented stubs. `listPending` = `where("status","==","pending").get()` → `decodeFirestoreDocs` (drop-and-warn) → sort `savedAt` desc; `findByGameId` = `where("gameId","==",id).limit(1)` → `decodeFirestoreDocOrFail`; `save` = `doc(id).set(log)`; `assign` = `db.runTransaction`: `tx.get(record)` → decode → not pending/missing ⇒ `"not-pending"`; else `tx.set(workspaceDocRef(…,"games",game.id), game)` + `tx.update(record, { gameId, rawLog: null, status: "assigned" })`.
- Emulator tests: listPending order + filter; findByGameId hit/miss; save upserts; assign writes `workspaces/{uid}/games/{id}` and updates the record; not-pending for assigned/missing; two concurrent assigns of one key → exactly one "assigned" and one Game doc.

## Task 5: Adding the `assignSyncedLogs` mutation ✅
**Files:** `apps/web/app/features/workshop/assign-synced-logs.ts` (+test)
**Behavior:** Input is `deckId` plus rows of `{ logKey, localPlayerName? }`. Each row is handled independently:
- **Not assignable:** a row that isn't pending, or whose log is unreadable, returns `not-assignable`.
- **Side:** the row's `localPlayerName` is used first (it must be in the log), then `preview.localPlayerName`, then `detectPlayers`. If still unresolved, the row returns `ambiguous` with the names.
- **Version and date:** the version comes from `versionAt`, and `createdAt = min(savedAt, now)`.
- **Write:** `assign`.

It returns per-row outcomes. An unknown deck fails with `WorkshopNotFoundError`.
**Depends on:** Tasks 1, 2, 3

**Pass 2:**
- `apps/web/app/features/workshop/assign-synced-logs.ts`:
  - `export interface AssignSyncedLogRow { logKey: string; localPlayerName: string | undefined }`
  - `export type AssignSyncedLogOutcome = { _tag: "assigned"; logKey; gameId } | { _tag: "ambiguous"; logKey; names: readonly string[] } | { _tag: "not-assignable"; logKey }`
  - `export const assignSyncedLogs = (args: { deckId; rows: readonly AssignSyncedLogRow[]; profiles }): Effect<readonly AssignSyncedLogOutcome[], WorkshopNotFoundError | WorkspaceStoreError | SyncedLogStoreError, WorkspaceStore | SyncedLogStore>`. Rows run sequentially, outcomes in input order. Parse failures become `not-assignable`; store failures fail the batch (rows already assigned stay assigned).
- `mutations.ts`: export the existing `resolvePlayers` (row name, else `preview.localPlayerName`, is passed as the named side; it must be in the log or the row is `ambiguous`).
- Tests (`assign-synced-logs.test.ts`, in-memory WorkspaceStore + SyncedLogStore Layers): version via `versionAt` and `createdAt = savedAt`; future `savedAt` clamped to now; no versions → `deck.currentVersionId`; row `localPlayerName` used; row name not in log → ambiguous; preview side used; no side → ambiguous, nothing written; assigned/dismissed/missing → not-assignable; unreadable and single-player logs → not-assignable; `assign` race (`not-pending`) → not-assignable; partial bulk keeps order and only writes the good row; unknown deck → `WorkshopNotFoundError`.

## Task 6: Adding the `dismissSyncedLogs` mutation ✅
**Files:** `apps/web/app/features/workshop/assign-synced-logs.ts` (+test)
**Behavior:** Set each pending record to `dismissed` with `rawLog: null`. Skip records that aren't pending and return the count of dismissed records.
**Depends on:** Task 3

**Pass 2:**
- `assign-synced-logs.ts`: `export const dismissSyncedLogs = (logKeys: readonly string[]): Effect<number, SyncedLogStoreError, SyncedLogStore>` — dedupes keys, `get` then `save({ ...log, status: "dismissed", rawLog: null })` per pending record, sequentially.
- Tests: dismisses pending (status + `rawLog: null`, leaves the Inbox) and returns the count; skips assigned/dismissed/missing; a repeated key counts once; empty input → 0.

## Task 7: Adding the `loadInbox` loader program ✅
**Files:** `apps/web/app/features/workshop/inbox-loader.ts` (+test)
**Behavior:** Load `listPending`, the decks and the token labels (uid-scoped) in parallel. Rows with a `parseError` re-run `buildSyncedLogPreview` (heal-on-read, no write-back). Return row view models: date, opponent, archetype, result, device label, readable flag.
**Depends on:** Task 3

**Pass 2:**
- `inbox-loader.ts`:
  - `export interface InboxRow { logKey; savedAt; opponentName: string | null; archetype: string | null; result: "loss" | "win" | null; deviceLabel: string | null; readable: boolean }`
  - `export interface InboxDeckOption { id; name }`; `export interface InboxData { decks: readonly InboxDeckOption[]; rows: readonly InboxRow[] }`; `export const EMPTY_INBOX: InboxData`.
  - `export const loadInbox = (args: { uid; profiles }): Effect<InboxData, SyncedLogStoreError | WorkspaceStoreError, SyncedLogStore | WorkspaceStore | TrackerTokenStore>`. `listPending`, `listDecks` and `listForUid(uid)` in parallel; a token-list failure degrades to no labels (logged), since labels are cosmetic. Rows keep `listPending` order.
- Tests (`inbox-loader.test.ts`, in-memory stores): maps preview → opponent/archetype/result ("local" → win, "opponent" → loss, null → null); device label from the token, null for an unknown token; unreadable row (`preview: null`, unhealable) → `readable: false`; a `parseError` row with a now-readable log is healed (readable, opponent filled) and nothing is written back; only pending rows, newest first; decks listed as `{id, name}`; token store failure → rows without labels.

## Task 8: Adding the Inbox route actions ✅
**Files:** `apps/web/app/features/workshop/inbox-actions.ts` (+test)
**Behavior:** A cookie-authenticated action with intents `assign`, `assign-new-deck` (runs `createDeck` with a name, then assigns) and `dismiss`. Input is Schema-validated. Store errors become an inline `unavailable` failure (503), the same pattern as the Connect page.
**Depends on:** Tasks 5, 6

**Pass 2:**
- `inbox-actions.ts`:
  - Form: `intent`, repeated `logKey` (sha256 hex, 1–500), optional `localPlayerName` (only with a single `logKey`), `deckId` for `assign`, `deckName` (may be empty → default name) for `assign-new-deck`. `InboxIntentSchema` decodes `{ ...fields, logKeys: form.getAll("logKey") }`.
  - `export type InboxActionData = InboxActionFailure | InboxAssignSucceeded | InboxDismissSucceeded`; failure `{ ok: false; reason: ActionFailureReason | "unavailable"; message }`; assign `{ ok: true; intent: "assign"; deckId; outcomes: readonly AssignSyncedLogOutcome[] }`; dismiss `{ ok: true; intent: "dismiss"; dismissed: number }`.
  - `export const inboxActionStatus = (result) => number` (ok → 200; invalid 400, not-found 404, unavailable 503, …).
  - `export const inboxAction = (args: { form: FormData; loadProfiles: Effect<readonly ArchetypeDetectionProfile[], ArchetypeProfilesUnavailable> }): Effect<InboxActionData, never, SyncedLogStore | WorkspaceStore>`. `WorkshopNotFoundError` → `not-found`; store and profile errors → logged + `unavailable`.
- Tests (`inbox-actions.test.ts`, in-memory stores): assign → per-row outcomes, game on the deck; ambiguous row returned with names; picker row with `localPlayerName` assigns; assign-new-deck creates the deck (named, and default name when blank) and assigns into it; dismiss → count, rows leave `listPending`; malformed (bad intent, bad logKey, no rows, `localPlayerName` with two rows, assign without deckId) → invalid 400; unknown deck → not-found 404; store failure → unavailable 503; profile failure → unavailable 503.

## Task 9: Building the `InboxPage` component ✅
**Files:** `apps/web/app/features/workshop/InboxPage.tsx` (+test, +story)
**Behavior:**
- **Rows:** checkbox rows, with an "Can't read this log yet" badge on unreadable rows; those can only be dismissed.
- **Bulk bar:** a deck `Select` with "New deck…" (which reveals a name `Input`), then `Button isLoading` Assign, then Delete behind a `ConfirmDialog`.
- **Optimistic removal:** `useFetcher` hides submitted rows and rolls them back on failure.
- **States:** `EmptyState` links to `/account/tracker`, and errors show an inline `Callout`. Uses `@pokedojo/ui` primitives only.
**Depends on:** Task 7 (types), Task 8 (action result type)

**Pass 2:**
- `InboxPage.tsx`: `export function InboxPage(props: InboxData & { sessionStatus: WorkspaceSessionStatus })`. Workspace content sits behind `WorkspaceGate`.
  - Bulk bar: "Select all" `Checkbox` (indeterminate on partial), deck `Field`+`Select` (decks, then `NEW_DECK` "New deck…"; defaults to the first deck, or New deck when there are none), name `Input` when New deck, Assign `Button isLoading` (`assign` or `assign-new-deck`), Delete `Button isLoading` → `ConfirmDialog` → `dismiss`.
  - Separate `useFetcher`s for assign and dismiss; rows whose `logKey` is in any in-flight fetcher's `formData` (`useFetchers`) are hidden, so a failure's revalidation brings them back.
  - Unreadable rows keep a checkbox (for Delete) and show a "Can't read this log yet" `Badge`; Assign skips them, with a note when the selection includes one, and is disabled when nothing readable is selected.
  - Results: assign success → positive `Callout` "Assigned N log(s)" with a link to the deck; a `not-assignable` outcome on a row that is still listed shows an inline note on that row; action failure → critical `Callout` with the message.
  - Empty: `EmptyState` "Nothing waiting" + "Connect PTCGL Tracker to sync games automatically." + link to `/account/tracker`.
- Tests (`InboxPage.test.tsx`, `createRoutesStub`): empty state + link; rows render date/opponent/archetype/result/device; unreadable badge; assign posts `assign` + `deckId` + selected `logKey`s and hides them while pending, then shows the success callout; New deck… reveals the name input and posts `assign-new-deck` + `deckName`; Assign skips unreadable rows (note shown; disabled if only unreadable selected); Delete asks to confirm then posts `dismiss`; a failure response brings the rows back and shows the critical callout; Select all selects every row.
- Story (`InboxPage.stories.tsx`): rows (with an unreadable one) and empty, wrapped in a memory router.

## Task 10: Adding the inline side picker for ambiguous rows ✅
**Files:** `apps/web/app/features/workshop/InboxPage.tsx` (+test)
**Behavior:** A row that comes back `ambiguous` stays visible with a "Which player were you?" picker (it reuses the deck page's Callout pattern). Picking re-submits just that row with `localPlayerName`.
**Depends on:** Task 9

**Pass 2:**
- `InboxPage.tsx`: a third `useFetcher` (pick) lives in `InboxBody`, not the row, so a hidden row's failure isn't lost on unmount. Rows whose latest outcome is `ambiguous` render a caution `Callout` "Which player were you?" with one outline `Button` per name; clicking submits `{ intent: "assign", deckId: <outcome's deckId>, localPlayerName, logKey }`. Outcomes merge bulk then pick (pick wins); a pick failure shows the critical callout and the row returns with its picker.
- Tests (`InboxPage.test.tsx`): an ambiguous outcome shows the picker with both names on that row only; picking posts the single row with `localPlayerName` and the bulk deck, and the row leaves; a failed pick keeps the row and its picker and shows the error.

## Task 11: Wiring the `/toolbelt/workshop/inbox` route ✅
**Files:** `apps/web/app/routes/toolbelt.workshop.inbox.tsx`, route test under `features/workshop/`
**Behavior:** The route's loader and action run behind `requireFlag("tracker-sync")`. It exports `HydrateFallback` (a `PageSpinner`) and `ErrorBoundary` (`RouteErrorBoundary`). A guest gets the empty state. Check that it doesn't collide with `$deckId` (static segments win).
**Depends on:** Tasks 7–10

**Pass 2:**
- Route `toolbelt.workshop.inbox.tsx`: `loader` (flag → identity; no session → `{data: EMPTY_INBOX, sessionUid: null}`; else profiles (degrade to `[]` with a warning) + `loadInbox` on `WorkspaceStoreLive(uid)`, `SyncedLogStoreLive(uid)`, `TrackerTokenStoreLive`; `SyncedLogStoreError` → 503). `action` (flag → `authorizeMutation` mapped to `inboxFailure` → `inboxAction` with `ArchetypeProfileQueries.listAll`; layer failures → `inboxUnavailable`). `ErrorBoundary`, `meta`, default → `InboxPage`.
- No `HydrateFallback`: there's no `clientLoader`, so React Router never renders it; `WorkspaceGate` covers the connecting state.
- Test `features/workshop/inbox-route.test.ts`: flag off → 404 (loader + action); guest → empty; signed-in lists pending rows; assign moves a log into the deck; dismiss; cross-site → 403; no session → 401; synced-log store down → loader 503, action `unavailable` 503. The `$deckId` collision is checked with a dev-server request in Task 14 (static segments outrank dynamic ones).

## Task 12: Adding the "Inbox (N)" callout to the workshop index ✅
**Files:** `apps/web/app/routes/toolbelt.workshop._index.tsx`, `features/workshop/loaders.ts` (+test)
**Behavior:** When the flag is on and `countPending > 0`, the index shows a `Callout` "Inbox (N) — logs from PTCGL Tracker waiting for a deck" linking to the Inbox. Flag off or N = 0 shows nothing.
**Depends on:** Task 11

**Pass 2:**
- `loaders.ts`: `countInbox<E>(store: Layer<SyncedLogStore, E>): Effect<number, never>` — `countPending`, and any store or layer failure logs a warning and answers 0.
- `InboxCallout.tsx`: `InboxCallout({count})` renders nothing at 0, otherwise a `Callout` "Inbox (N)" with "Logs from PTCGL Tracker waiting for a deck." and an "Open Inbox" link.
- Index `loader` adds `inboxCount`: 0 for a guest or with the flag off; otherwise `countInbox(SyncedLogStoreLive(uid))`.
- Tests: `loaders.test.ts` (counts pending; failing layer → 0; failing `countPending` → 0); `InboxCallout.test.tsx` (0 → nothing; 3 → title + link to `/toolbelt/workshop/inbox`); `workshop-index-route.test.ts` (flag off → 0 with no store read; flag on → N; store down → 0 and decks still load; guest → 0).

## Task 13: Extending the E2E ✅
**Files:** `apps/web/e2e/tracker-sync.spec.ts`
**Behavior:** After the existing mint and POST: the log appears in the Inbox, bulk-assign it to a deck, it appears on the deck page, a re-post doesn't bring it back, and the Inbox is empty.
**Depends on:** Tasks 11, 12

**Pass 2:**
- After the first POST and its re-post: create "Synced Deck" on the index, see "Inbox (1)", open the Inbox, tick the row (click the react-aria label; the hidden input sits under its box), pick the deck, Assign, see "Assigned 1 log" and "Nothing waiting", open the deck and see "vs Opponent". A third POST answers 200 `assigned` and the Inbox stays empty. Revoke then runs from `/account/tracker`.
- Run: emulators (auth + firestore) as an attached process, `pnpm --filter web dev` with the emulator env on 5173 (free), `playwright test --project workshop`.

## Task 14: Updating docs and the final gate ✅
**Files:** this plan, the spec (if deviations), `CONTEXT.md` if the Inbox wording drifts
**Behavior:** Record deviations. Run `pnpm lint && pnpm typecheck && pnpm test`, the db `test:integration` and the E2E.
**Depends on:** all

## Deviations

- **Task 3:** `makeInMemorySyncedLogStore` is now a function of a `saveGame` sink, and `InMemorySyncedLogStoreLayer` requires `WorkspaceStore`. The Task 3 commit stubbed the Firestore methods as `not implemented` failures so every commit typechecks; Task 4 replaced them.
- **Task 4:** the WorkspaceStore Firestore impl has no game encoder (Games are written as-is with `set(game)`), so `assign` reuses the newly exported `workspaceDocRef` path helper instead. The transaction gates on the raw `status` field rather than decoding the whole record.
- **Task 5:** `assignSyncedLogs` lives in `assign-synced-logs.ts` (the spec says `mutations.ts`); `mutations.ts` now exports `resolvePlayers`. A store failure fails the whole batch; rows assigned before it stay assigned. (Superseded by review fix 1.)
- **Task 6:** `SyncedLogStore` gained `dismiss(logKey): "dismissed" | "not-pending"` (not in the spec's service list). It is transactional in Firestore and serialised with `assign` in memory, so a racing assign and dismiss leave either an assigned record with its Game or a dismissed record with no Game. `dismissSyncedLogs` uses it. `save` stays for Slice 3's `deleteGame` (assigned → dismissed).
- **Task 7:** a device label is `null` for a revoked or unknown token, and for every row when the token store fails (a logged warning, not an error). The route loader degrades an archetype-profile outage to `[]`, so healed previews then show no archetype. A row is `readable` only when it has both a preview and a raw log.
- **Task 8:** Inbox actions return their own `InboxActionData` (Slice 1's `{ok: false, reason, message}` shape, with `unavailable` → 503) rather than the workshop `ActionResult`. `logKeys` must be 1–500 sha256 keys; `localPlayerName` is only accepted with a single key. Profiles load only for the assign intents, and a profile outage answers `unavailable`.
- **Task 9:** the bulk button reads "Assign" (the spec says "Assign to deck"; the deck `Select` sits beside it). Unreadable rows stay selectable so they can be deleted; Assign skips them with a note and is disabled when no readable row is selected. The "couldn't assign" explanation shows only on rows that are still listed.
- **Task 10:** the picker re-submits to the deck of the assign that produced the `ambiguous` outcome. A failed pick shows a page-level callout and the row keeps its picker.
- **Task 11:** no `HydrateFallback`/`PageSpinner`: the route has no `clientLoader`, so React Router would never render it. The SSR loader provides the data and `WorkspaceGate` covers the connecting state. A dev-server request confirmed `/toolbelt/workshop/inbox` resolves to `routes/toolbelt.workshop.inbox`, not `$deckId`.
- **Task 12:** the callout has the title "Inbox (N)" and the body "Logs from PTCGL Tracker waiting for a deck." plus an "Open Inbox" link, rather than one combined line. It counts for any session (anonymous included). A count failure, including a store layer that can't be built, reads as 0.
- **Task 13:** the E2E clicks the react-aria checkbox's label, because the visual box covers the hidden input. It was run with emulators started directly (not `scripts/e2e-local.sh`, which logs to `/tmp`) and without the ingest seed, which the `workshop` project doesn't need. On a cold dev server, the first run failed all three existing/extended workshop specs (a 500 and timeouts while Vite optimised dependencies). Once warm, the run went 4/4.
- **Review fix 4 (backend):** `deleteDeck` deletes the deck doc first. If it then fails to delete the deck's games or versions, they stay in Firestore with no deck and nothing in the UI shows them. Accepted; cleaning up those orphans is tracked as a follow-up.

## Review fixes (backend)

Each fix was test-first (RED, then GREEN), one commit each:

1. `38caca18` fix(web): report a row's failed store write as a retryable outcome. A `SyncedLogStoreError` on one row becomes `{ _tag: "failed", logKey }` and the other outcomes survive. An unknown deck still fails the whole call. The Inbox keeps the row and shows "Couldn't save this log. Try again." (story `RowSaveFails`). Rows touch only the `SyncedLogStore`, so `WorkspaceStoreError` cannot occur per row (the in-memory store maps its sink errors to `SyncedLogStoreError`).
2. `2355df36` fix(web): assign Inbox rows six at a time in input order (`Effect.forEach`, `concurrency: 6`).
3. `15263445` fix(web): assign each Inbox log key once per request. The first row for a key wins, including its `localPlayerName`.
4. `b7aaee70` fix(web): never write an assigned Game onto a deleted deck. `SyncedLogAssignResult` gains `"deck-missing"`. The Firestore `assign` reads `workspaces/{uid}/decks/{game.deckId}` in its transaction (`tx.getAll`). The in-memory store takes an optional `deckExists` check, which the Layer wires to `WorkspaceStore.getDeck`. `assignSyncedLogs` maps `deck-missing` to `not-assignable`. `deleteDeck` now deletes the deck doc first, then lists and deletes the deck's games and versions. If a later step fails, those games and versions are left without a deck; the old order left the deck visible. No caller depends on the old order.
5. `fd92a80b` fix(logic): mark a Synced log unreadable when its side-fixed parse fails, as `buildGameFromLog` does. With the current parser the side never makes a parse fail, so the test mocks `parseBattleLog`. No receive-endpoint test changed.
6. `5160c7dd` fix(logic): serialise the in-memory Synced log `save` and `create` with `assign`/`dismiss` (the same `writeLock`).
7. `2d09f52b` fix(logic): break `versionAt` `createdAt` ties deterministically: `preferId` (the deck's `currentVersionId`) first, then the greatest id. The same rule picks among tied oldest versions.

Rejected findings:
- **#5** (`decodeFirestoreDocs` drops and logs undecodable docs in `listPending`): that is mandated repo policy for Firestore reads (`agent-patterns/reading-data.md`).
- **#9** (assigning a dismissed paste): out of scope; Slice 3 owns pasted/dismissed logs.

Gate: `pnpm lint && pnpm typecheck && pnpm test` green; db `test:integration` 35/35 against the emulator; workshop E2E 4/4 on a warm dev server.

## Review fixes (UI)

Each fix was test-first (RED, then GREEN), one commit each:

1. `a27b3db6` fix(web): reuse the deck a new-deck Inbox assign created. After a successful `assign-new-deck`, the Deck select switches to the new deck (revalidation adds it to the options) and the name input clears. If the assign fails after `createDeck` succeeded, the failure carries `createdDeck: { id, name }`. An error status skips revalidation, so the page adds that deck to the options itself, selects it, and a retry posts `assign` to it instead of creating another. The test stub now answers with the route's status codes.
2. `e2b8476c` fix(web): show a filing state instead of an empty Inbox while submitting. While any Inbox fetcher is busy and every row is hidden, the list area shows a `Spinner` with "Filing logs…" instead of the empty state and Connect CTA.
3. `47173581` fix(web): give each Inbox row its own keyed side-pick fetcher (`inbox-pick-${logKey}`), so concurrent picks on different rows don't cancel each other. Rows are hidden for every in-flight fetcher (`useFetchers()`). A hidden or removed row unmounts its fetcher, so the page renders a `PickWatcher` for each picked key. The watcher keeps the fetcher alive and reports its settled result to the page. A new bulk assign clears the page's pick results.
4. `4a61679e` fix(web): confirm successful Inbox side picks in the assigned callout. "Assigned N logs" counts bulk and pick results, with an "Open {deck}" link per deck.
5. `afe61923` feat(ui): show a dash on an indeterminate Checkbox. A `Minus` icon shows through `group-data-[indeterminate]`, the box fills like a selected one, and the check is hidden. Adds a `Checkbox.test.tsx` and a `CheckboxIndeterminate` story.

Gate: `pnpm lint && pnpm typecheck && pnpm test` green (web 474, ui 82); workshop E2E 4/4 on a warm dev server against the auth + firestore emulators.
