# Technical Spec — Battle Log Sync from PTCGL Tracker (receiving side)

**Date:** 2026-10-12 · **Status:** Shipped (v0.17.1) · **Scope:** `apps/web`, `packages/db`, `packages/logic`, `packages/types`
**ADR:** [0015 — Personal tracker tokens alongside cookie identity](../adr/0015-personal-tracker-tokens.md)
**Contract:** `ptcgl-battle-log-tracker/docs/specs/2026-10-12-log-sync.md` (approved; not reopened here)
**Vocabulary:** `CONTEXT.md` — Synced log, Log record, Inbox, Workspace, Game, Deck, DeckVersion

## Problem

PTCGL Tracker saves battle logs on the player's machine and is adding sync to
destinations. PokeDojo is the first one. Today PokeDojo can't receive a log:
its only identity is the `pokedojo-auth` session cookie, and a Game must
belong to a Deck. The tracker sends the log with no deck and sometimes no
player name.

## Goal

A player connects the tracker once. From then on every log they save appears
in their Workshop **Inbox** without interrupting play. They later assign the
logs to a deck in bulk, and each one becomes a normal Game.

## Contract this spec meets (fixed)

- A settings page mints a per-device, labelled, random, hash-stored,
  never-expiring, revocable, **write-only** token and copies a destination
  config.
- `POST /api/battle-logs`, `Authorization: Bearer <token>`, body = envelope
  schema 1. Idempotent on the log. Any 2xx means delivered. 401/403 means stop
  and flag the destination. 5xx/429 means transient (the tracker retries for
  about 24h). Any other 4xx means permanent failure. Nothing is ever deleted
  remotely.
- The log is stored without a deck. `playerName` may be absent. The player
  assigns the deck, and the side if needed, later.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | An arriving log is a **Synced log**, a separate entity from Game. It becomes a Game only when a deck is assigned. `Game` (`deckId`, `deckVersionId`, `summary` required) is unchanged | Zero ripple through the workshop routes, lineage, dossier and `MatchupTable`. Reuses `addGame`'s parse, side and archetype logic. Easy to reverse, so there's no ADR |
| D2 | Synced logs live at `workspaces/{uid}/syncedLogs/{logKey}` | ADR 0008: Workshop data is server-authoritative under the workspace subtree. A server endpoint writing there is the existing model, not a new one |
| D3 | `logKey` = SHA-256 hex of the **parser-equivalent normalised** log. Scope is per Workspace | Two logs that parse identically collide. Clipboard line-ending changes don't create a second game |
| D4 | A log is accepted **once per Workspace, permanently**. The record stays as `pending` → `assigned` \| `dismissed`. Every re-post is a 2xx no-op | Retries and manual "Sync to PokeDojo" are always safe. A dismissed log never comes back |
| D5 | Manual paste (`addGame`) and bundle import read and write the same record (`origin: "paste"`). A log that's already assigned to a live Game is a `duplicate` | One match never becomes two Games by mixing paste, import and sync, whichever comes first |
| D6 | Parse on receipt **for preview only**. An unparseable log is still stored (2xx) and flagged, then re-parsed on read. 422 is only for an invalid envelope | No log is lost to a parser gap. A parser fix recovers it without a re-sync |
| D7 | Tokens: `pdj_` + 32 random bytes (base64url). Stored at top-level `trackerTokens/{sha256(token)}`. Plain SHA-256, no salt | 256-bit tokens can't be brute-forced. One doc read resolves a request. Same scheme as GitHub PATs |
| D8 | Only a **signed-in (non-anonymous)** account can mint a token | Anonymous accounts are deleted after 30 days. A non-expiring token must not point at a uid that's going to disappear |
| D9 | Bearer auth on **one route only** (`api.battle-logs.ts`). No `/api/*` middleware. That route never reads cookies, and no cookie route reads `Authorization` | Write-only by construction. No CSRF surface. Cookie identity (ADR 0008) is untouched |
| D10 | Limits: 256 KB body (413); 120 req/hour/token (429 + `Retry-After`); 500 pending Synced logs per Workspace (429) | Real logs are about 10–12 KB and a game takes 10+ min. Room for reconnect bursts. Firestore-backed, because Cloud Run is multi-instance |
| D11 | The Inbox is a dedicated route, `/toolbelt/workshop/inbox`, with **bulk assign** and an inline side picker for ambiguous logs | Back-to-back sessions usually use one deck. Clearing them should take one action |
| D12 | An assigned log gets the DeckVersion **current at `savedAt`**, and `Game.createdAt = savedAt` (clamped to now) | Clearing the Inbox late doesn't misattribute games to a list edited afterwards |
| D13 | Connect page at `/account/tracker`. The config is shown once. Its `url` comes from the request origin | Only the hash is stored. `SITE_URL` is hardcoded to prod, and the origin gives dev its own URL for free |
| D14 | Gated by feature flag `tracker-sync`: on in dev, off in prod until release (turned on in prod in v0.17.1). The flag covers the endpoint, `/account/tracker` and the Inbox only | The tracker tests against `dev.pokedojo.pro` first. Prod opens only once the Inbox exists |
| D15 | Paste, delete and import write records **ungated** (no flag), in prod too | Every Game created from the Slice 3 deploy onwards has a record, so the release needs no catch-up for them |
| D16 | Games created before Slice 3 get records from a one-off, idempotent ops backfill, run before the prod flag flip | A first sync of a log that's already a Game must be a no-op, not a second Game via the Inbox |

## Data model

### `SyncedLogSchema` (`packages/types/src/synced-log.ts`)

```ts
SyncedLogSchema = S.Struct({
  id: S.String,                                   // logKey (sha256 hex)
  origin: S.Literal("tracker", "paste"),
  status: S.Literal("pending", "assigned", "dismissed"),
  rawLog: S.NullOr(S.String),                     // only while pending; null once assigned/dismissed
  savedAt: S.Number,                              // ms epoch; envelope savedAt clamped to receivedAt
  receivedAt: S.Number,
  playerName: S.NullOr(S.String),                 // envelope hint, verbatim
  appVersion: S.NullOr(S.String),
  deckHint: S.optionalWith(S.NullOr(DeckHintSchema), { default: () => null }), // tracker identity; never authoritative
  tokenId: S.NullOr(S.String),                    // device that delivered it; null for paste
  gameId: S.NullOr(S.String),                     // set when assigned
  preview: S.NullOr(SyncedLogPreviewSchema),      // null when the log can't be read yet
  parseError: S.NullOr(S.String),                 // "line N: <text>" from UnmatchedBattleLogLineError
});

SyncedLogPreviewSchema = S.Struct({
  players: S.Array(S.String),
  localPlayerName: S.NullOr(S.String),            // null = side ambiguous, the player must pick
  opponentName: S.NullOr(S.String),
  winner: S.NullOr(S.Literal("local", "opponent")),
  opponentArchetypeDetected: S.NullOr(S.String),
});

DeckHintSchema = S.Struct({
  decklist: S.String,                             // rendered PTCGL text from the tracker
  format: S.String,                               // player-confirmed label, e.g. "TEF-30C"
  archetype: S.NullOr(ArchetypeRef),              // { id, label, cards } or null
  opponentArchetype: S.NullOr(ArchetypeRef),      // optional match metadata
  identity: S.NullOr(DeckIdentity),               // optional; destinations must not require it
});
```

`rawLog` is the only copy until assignment. After that the Game holds it, so
the record keeps just the key, which avoids storing the log twice.

### Deck hint

A tracker that has a confirmed deck snapshot may attach an optional `deck`
object to the schema-1 envelope. PokeDojo decodes it into `deckHint` and treats
it as **advisory**:

- It never changes the raw log, the dedupe key or the Game's deck/version.
- The player's deck assignment stays authoritative. There is no auto-create or
  auto-assignment from the hint.
- A malformed or partial `deck` object is ignored; the log is still stored with
  `deckHint: null`. The hint can never turn a valid log into a 422.
- `deckHint` is omitted (`null`) on paste/import records born assigned.
- Existing records without `deckHint` decode as `null`.
- An **assigned** record keeps `deckHint` as provenance until its Game is
  deleted. `dismiss` and `dismissAssigned` set `deckHint: null` with `rawLog`,
  so a dismissed/deleted log does not retain the player's decklist.
- A re-post never adopts a hint on an existing record (D4). If the player
  enables deck identity after a log was delivered, that pending record keeps
  its `deckHint: null`; the tracker's retry is a 200 no-op.

### `TrackerTokenSchema` (`packages/types/src/tracker-token.ts`)

```ts
TrackerTokenSchema = S.Struct({
  id: S.String,                 // sha256(token) hex = doc id
  uid: S.String,
  label: S.String,              // 1–40 chars, trimmed
  scope: S.Literal("battle-logs:write"),
  createdAt: S.Number,
  lastUsedAt: S.NullOr(S.Number),
});
```

Path: `trackerTokens/{id}`. Rate-limit windows: `trackerTokens/{id}/windows/{yyyymmddhh}`
`{ count }`. Revoking deletes the token doc and its windows (`recursiveDelete`).
Windows are not pruned otherwise. A Firestore TTL policy can be added later if they pile up. The tracker's own
token is never stored.

`firestore.rules` doesn't change: deny-all already covers both new paths, and
access goes through the admin SDK.

### Normalisation and key (`packages/logic/src/game-log/normalize-battle-log.ts`)

Pure: `normalizeBattleLog(raw)` splits on `\r?\n` and classifies each line the
way the parser's `contentLine` does. Trailing whitespace is stripped and blank
lines are dropped. A line starting with `"   • "` is a sub-string, and its content
is the rest of the line, untrimmed. A line starting with `"- "` is a sub-entry, and
its content is trimmed. Every other line is a header or main line, also trimmed.
The normalised form encodes each line's kind and content, so two logs that parse
the same get the same key, and lines of different kinds never collide. The key is
`sha256(normalizeBattleLog(raw))` as hex: `battleLogKey(raw)` in `packages/db`
(`node:crypto`; `logic` stays platform-free). The endpoint, paste, import and the backfill all
call it, so the key can't drift between write paths. The stored `rawLog` is the **original** text,
not the normalised form.

## Services (Effect)

Interfaces live in `packages/logic`. Firestore implementations live in `packages/db`,
following the `WorkspaceStore` pattern: uid-bound at construction, decoded via
`decode.ts`, and failures as tagged errors.

### `SyncedLogStore` (uid-bound, `workspaces/{uid}/syncedLogs`)

- `get(logKey): Effect<Option<SyncedLog>, SyncedLogStoreError>`
- `create(log): Effect<"created" | "exists", SyncedLogStoreError>`, using Firestore
  `create()`, where `ALREADY_EXISTS` maps to `"exists"`. This is the idempotency point.
- `countPending: Effect<number, SyncedLogStoreError>`, a `count()` aggregate. It's a soft cap, not transactional.
- `listPending: Effect<readonly SyncedLog[], SyncedLogStoreError>`, newest `savedAt` first.
- `findByGameId(gameId): Effect<Option<SyncedLog>, SyncedLogStoreError>`
- `save(log): Effect<void, SyncedLogStoreError>`

Every method that writes a Game together with its record is one Firestore transaction
(in memory: one write lock), so paste, import, Inbox assign and a tracker `create` can't
race into two Games. Assigning always sets `status: "assigned", gameId, rawLog: null`.

- `assign(logKey, game) → "assigned" | "not-pending" | "deck-missing"`: Inbox assign. Requires
  `pending`, writes `games/{id}`.
- `dismiss(logKey) → "dismissed" | "not-pending"`: Inbox delete.
- `pasteAssign(logKey, game, { receivedAt }) → { _tag: "assigned" } | { _tag: "duplicate"; gameId } | { _tag: "deck-missing" }`:
  the paste table below. The record is checked before the deck, so a duplicate wins over `deck-missing`.
- `importAssign(logKey, game) → "imported" | "duplicate" | "deck-missing"`: bundle import (below).
- `recordExistingGame(logKey, game) → "recorded" | "skipped" | "duplicate" | "deck-missing"`: records a
  Game that's already written, without writing it. Used by the backfill. No record → a new one;
  pending or dismissed → assigned to this Game; already on this Game → `skipped`; on another live
  Game → `duplicate` (untouched); on a missing Game → re-pointed (`recorded`). If this Game's own
  deck is gone (read in the same transaction) it's `deck-missing` and nothing is written, so an
  unreachable Game never claims a record.
- `dismissAssigned(logKey, gameId) → "dismissed" | "not-assigned"`: dismisses only while the record
  is still assigned to that `gameId` (delete, below).

Each `syncedLogs/{logKey}` doc is a **Log record**: the durable dedupe record for one log in a
Workspace, shared by tracker, paste, import and backfill. A Synced log is a Log record while it's
`pending`; once assigned or dismissed the record stays as the dedupe marker.

A record born from a paste, import or backfill is `origin: "paste"`, `status: "assigned"`,
with `receivedAt`/`savedAt` = `game.createdAt` (no clock, so backfill re-runs are deterministic),
and null `rawLog`, `preview`, `playerName`, `appVersion`, `tokenId` and `parseError`.

**Live Game.** Wherever a record's Game is checked (paste, import, backfill), the Game counts
as live only if both `games/{gameId}` and its deck exist. The store methods `pasteAssign`,
`importAssign`, `recordExistingGame` and `dismissAssigned` read the record (and, where they check
it, the linked Game and its deck) in the same transaction as their write, so they are the
authority. Reads outside a transaction are advisory: `addGame`'s duplicate preflight, `pasteGame`'s
re-read of a `duplicate`'s Game (a vanished Game triggers one `pasteAssign` retry) and the
backfill dry run's prediction can each be overtaken by a concurrent write, and the store method
decides. A record whose `gameId` is null, or whose Game or deck is gone, is **healed**: re-pointed
at the Game being written or recorded.

### `TrackerTokenStore` (global, `trackerTokens`)

- `mint({ uid, label }): Effect<{ token: string; record: TrackerToken }, TrackerTokenStoreError | TokenLimitError>`
  Generates the token, rejects the mint when the uid already has ≥ 10 tokens, and writes the hash record. The plaintext is
  returned **only** here.
- `listForUid(uid)`, and `revoke(uid, id)`, which deletes only when `record.uid === uid`
  and otherwise returns not-found.
- `resolve(token): Effect<TrackerToken, TrackerTokenError>`. Shape check first
  (`/^pdj_[A-Za-z0-9_-]{43}$/`, with no read when it fails), then a get by hash. It touches
  `lastUsedAt` only when it's null or more than 1h old (awaited, but failures are logged and never fail the request).
- `consumeRate(id, now): Effect<void, RateLimitedError | TrackerTokenStoreError>`,
  a transactional increment of the current hour window that fails above 120 with
  `retryAfterSeconds` set to the end of the window.

### Errors (tagged)

| Error | Reasons | HTTP |
|---|---|---|
| `TrackerTokenError` | `missing` \| `malformed` \| `unknown` | 401 |
| `EnvelopeError` | `not-json` \| `schema` \| `unsupported-version` \| `empty-log` | 422 |
| `PayloadTooLargeError` | — | 413 |
| `RateLimitedError` | `retryAfterSeconds` | 429 + `Retry-After` |
| `InboxFullError` | — | 429 + `Retry-After: 3600` |
| `TrackerTokenStoreError`, `SyncedLogStoreError`, `IdentityError(unavailable)` | — | 503 |

403 is never returned: a revoked token is unknown, so it gets 401. Both mean
the same thing to the tracker.

## Endpoint — `apps/web/app/routes/api.battle-logs.ts`

A resource route. `action` handles POST. The `loader` and other methods return 405.
`requireFlag("tracker-sync")` runs first. Prod returned 404 until the v0.17.1 release turned the flag on.

Program (`features/tracker-sync/receive-battle-log.ts`, an `Effect.gen`):

1. `requireTrackerToken(request)` reads `Authorization: Bearer …` → `TrackerTokenStore.resolve`.
   It never reads the cookie.
2. `consumeRate(token.id)`.
3. Read the body with the 256 KB cap: reject on `Content-Length`, and also cap the
   stream (a missing or lying length still stops at 256 KB) → `PayloadTooLargeError`.
4. `Schema.decodeUnknown(EnvelopeV1Schema)` → `EnvelopeError`. The envelope:
   `schemaVersion: Literal(1)`, `log: NonEmptyString` (after trim), `playerName:
   optional(String)`, `savedAt: Schema.Date` (the tracker sends RFC 3339; any parseable
   date is accepted), `appVersion: String`, `deck: optional(Unknown)`.
   Excess properties are ignored, so the tracker can add fields. `decodeEnvelope`
   then runs `decodeDeckHint` and returns `deckHint: DeckHint | null`; a malformed
   hint becomes `null` and is logged, while the log itself is still stored.
5. `logKey = sha256(normalizeBattleLog(log))`.
6. `store.get(logKey)`: if it exists, return **200** `{ id, status }`, with no further work.
7. If `countPending ≥ 500`, fail with `InboxFullError`.
8. Build the preview (pure, in `packages/logic`, and shared with read-time re-parse):
   - `parseBattleLog(log)`. On `UnmatchedBattleLogLineError`, set `preview: null` and
     `parseError: "line N: …"`.
   - Side: if `playerName` is one of the log's player names, use it. Otherwise use
     `detectPlayers`. If that's ambiguous, `localPlayerName: null`. A `playerName` that isn't in the log
     is kept on the record but not trusted.
   - When the side is known: `deriveGameSummary` for the winner, and `detectOpponentArchetype`
     (from the `archetype_profiles` read model) for the archetype. If the profiles
     fail to load, the archetype is null and a warning is logged. The log is still stored.
9. `store.create(...)` with `status: "pending", origin: "tracker"`, `deckHint` from
   step 4 and `savedAt = min(envelope.savedAt, now)`.
   It returns **201** `{ id, status: "pending" }`, or 200 if a concurrent post won the race.

Errors map to HTTP status in one place (an exhaustive match on the error tag), and responses are JSON
`{ error: <tag>, reason? }`. A rejected request writes no Synced log. It may still
count against the rate window, because rate limiting runs before the body is read.

## Write paths in the Workshop

Extract `buildGameFromLog({ rawLog, deck, deckVersionId, localPlayerName, profiles, createdAt })`
from `addGame` (it parses, summarises, detects the archetype, and mints the id). Both paths below use it.

### Assign Synced logs (`features/workshop/mutations.ts` → `assignSyncedLogs`)

Input: `deckId`, plus `{ logKey, localPlayerName? }[]`. For each log, independently:

- It must be `pending` and readable. Otherwise the outcome is `not-assignable`.
- Side: the row's `localPlayerName` (it must be in the log's players), then `preview.localPlayerName`,
  then `detectPlayers`. If it's still ambiguous, the outcome is `ambiguous` with the names, and nothing is written.
- Version: the newest `DeckVersion` with `createdAt ≤ savedAt`, falling back to the oldest
  (pure `versionAt(versions, savedAt)` in `packages/logic`).
- `Game.createdAt = savedAt`. Then `assign(logKey, game)` in a transaction.

It returns per-row outcomes (`assigned` \| `ambiguous` \| `not-assignable`), so a bulk
action partly succeeds and the UI shows only the rows that still need input.

### Manual paste (`addGame`)

It computes the `logKey` first and pre-reads the record (`get`). If it's assigned to a live
Game, `addGame` returns `duplicate` straight away, before the deck lookup, the side picker
and the parse, so re-pasting a filed log never asks "Which player are you?" or reports it
unparseable. Otherwise it builds the Game and calls `pasteAssign`, the transactional authority:

| Existing record | Result |
|---|---|
| none | Create the Game, plus a record `origin: "paste", status: "assigned"` |
| `pending` | Create the Game on the chosen deck, then `assign` the record (it leaves the Inbox) |
| `assigned` | New outcome `{ _tag: "duplicate", gameId, deckId }`. Nothing is written, and the UI links to the existing game |
| `dismissed` | The player is explicitly asking for it, so create the Game and set the record to `assigned` |
| `assigned`, Game or its deck gone | Heal: create the Game and re-point the record at it |

`pasteAssign`'s `deck-missing` maps to `WorkshopNotFoundError`. A `duplicate` reads the existing
Game for its `deckId`. If that Game vanished after the transaction, `addGame` retries
`pasteAssign` once (which heals); if it's still gone, it fails with `SyncedLogStoreError`.
Ambiguous and unparseable logs touch no record.

`AddGameOutcome` gains `duplicate`, and the deck page's paste form renders it as an inline
`Callout` ("This game is already in your Workshop") linking to the existing Game, which may be on
another deck. The pasted text stays in the field.

### Deleting a Game

`deleteGame` and `deleteDeck` delete each Game first, then look up `findByGameId` and call
`dismissAssigned(logKey, gameId)`, which sets the record to `dismissed` (with `gameId` and
`rawLog` null) only while it's still assigned to that Game. A blind write could dismiss a
record that a concurrent paste had just re-pointed at a new Game. A later re-post stays a
no-op (D4), and a later manual paste recreates the Game (the table above).

Dismissal is best-effort: if it fails, the delete still succeeds and a warning is logged.
A stale record pointing at a missing Game is harmless, because receive ignores any
existing record (D4) and paste and import heal it (they re-point a record whose Game is
gone). `deleteDeck` runs every Game and version delete even when one fails, then
reports the first failure.

A Game whose deck is gone is unreachable, so it counts as missing everywhere a record's
Game is checked: paste's duplicate check, import and backfill.

### Importing a bundle

Each imported Game goes through `importAssign(logKey, game)`, which writes the Game and points
its record at it in one transaction. A record already on that Game id re-writes the Game (a
re-import is idempotent). A record on another Game that still exists makes the Game a
duplicate: nothing is written, and the import summary counts it as `duplicates`. A record
whose Game (or its deck) is gone is re-pointed at the imported Game. A Game whose deck is in
neither the bundle nor the workspace is `deck-missing` (checked in the same transaction): nothing
is written and the summary counts it as `orphaned`. Games are imported oldest `createdAt` first (id breaks
ties), so a bundle carrying the same log twice keeps the oldest Game, whatever the bundle order. The import status adds "Skipped N game(s) already in your Workshop." when
`duplicates > 0`, and "Skipped N game(s) whose deck isn't in the backup or your Workshop." when
`orphaned > 0`.

### Backfill (`pnpm ops tracker-sync backfill-records [--dry-run] [--uid <uid>]`)

A one-off ops command (D16) over `backfillSyncedLogRecords` in `packages/db`. It walks every
Workspace (`WorkspaceDirectory.listUids`, which includes workspaces with no workspace doc), or
just `--uid`, and calls `recordExistingGame` for each Game (`WorkspaceStore.listGames`, which
includes Games whose deck is gone). It runs 2 workspaces and 8 log groups at a time.

- **Deterministic winner.** A workspace's Games are grouped by `battleLogKey`. Each group runs in
  order, oldest `createdAt` first (id breaks ties), so the oldest eligible (live) Game wins only when
  no live record already exists. A record already on a live Game (even a newer one) stays. The
  others are reported as `duplicates`, listed as `duplicate <uid>/<gameId>`, and left alone.
- **Orphaned Games.** A Game whose deck is gone is `deck-missing`: it writes nothing and never takes
  the record, so the next live Game in its group can. It's reported as `orphaned`, listed as
  `orphaned <uid>/<gameId> (deck missing)`.
- **Idempotent.** A re-run reports everything `skipped` (or `duplicate`) and writes nothing.
- **Dry run** reads only and mirrors a real run's outcomes, including the duplicate claim and the
  orphaned prediction.
- **Report:** `workspaces scanned recorded|would record skipped duplicates orphaned undecodable failed`.
  Undecodable Game docs are dropped by `decode.ts` with a warning and counted, never scanned.
  A per-Game or per-workspace failure is counted and listed on stderr; the run never aborts on
  one, and exits 1 if any failed.
- **Target banner.** Every run first prints one line, `Writing to project=<id> database=<db> via
  emulator <host>` (or `via REAL Firestore`; a dry run says `[dry-run] Reading from`), so the operator
  sees the target before anything is read or written. Project and database come from
  `firestoreProjectId()` and `firestoreDatabaseId()`, the resolvers `getDb` uses. There is no `--yes` prompt.

## Inbox — `/toolbelt/workshop/inbox`

- **Loader:** `listPending` plus decks. For rows with `parseError`, it re-runs the preview builder
  (pure, no write-back, the ADR 0008 heal-on-read pattern), so a parser upgrade clears
  the flag. A guest or a session with no records gets the empty state.
- **Workshop index:** shows a `Callout` "Inbox (N) — logs from PTCGL Tracker waiting for a deck"
  when N > 0.
- **Rows** (newest first): date (`savedAt`), opponent name, detected archetype, result, and
  the device label. A "Can't read this log yet" badge appears when `preview` is null. Unreadable rows can only
  be dismissed.
- **Deck hint:** when `deckHint` is present, the row shows its format, player
  archetype, and optional opponent archetype. If it has a decklist, a **View
  decklist** / **Hide decklist** toggle fetches that one log's text on demand
  from `GET /toolbelt/workshop/inbox-decklist?logKey=…`, so the row payload
  stays small even at 500 pending logs. The route is flag-gated, session-scoped,
  pending-only, and returns an inline `unavailable` error instead of replacing
  the Inbox when the store blips. It is labelled as a hint and never preselects
  a deck.
- **Bulk:** a checkbox per row, then **Assign to deck** (`Select` of decks plus "New deck…", which
  uses `createDeck`), and **Delete** (dismisses, with a confirm dialog).
- **Ambiguous side:** a row whose outcome is `ambiguous` shows the existing "Which player were
  you?" picker inline. Picking re-submits just that row.
- **States:** `PageSpinner` while loading, `EmptyState` ("Nothing waiting. Connect PTCGL
  Tracker to sync games automatically" plus a link to `/account/tracker`), and an inline `Callout` on
  action errors. Optimistic removal of rows via `useFetcher`, rolled back on failure (ADR 0008).
- Primitives from `@pokedojo/ui` only, and semantic tokens only (load `ui-engineering`).

## Connect page — `/account/tracker`

- Linked from `/account` for signed-in users. Guests see the sign-in callout instead,
  and the mint action rejects anonymous identities server-side (`VerifiedIdentity.isAnonymous`).
- **Add device:** a label `Input` (required, 1–40 chars), then a `Button isLoading`. The result panel has
  **Copy config** (primary), a "Show" toggle that reveals the JSON, and a warning: "You won't see
  this again. If you lose it, revoke and add the device again." The config:
  ```json
  { "ptcglTrackerDestination": 1, "name": "PokeDojo",
    "url": "<request origin>/api/battle-logs",
    "auth": { "type": "bearer", "token": "pdj_…" } }
  ```
  The origin must be `https`. In local dev (`http://localhost`), show the config anyway, plus a note
  that the tracker requires https.
- **Token list:** label, created, last used (hour precision, or "never"), and **Revoke** with a confirm.
  At 10 tokens, Add is disabled with an explanation.
- Mint and revoke are cookie-authenticated `action`s with an `intent` field, validated by Effect Schema.

## Testing

- **Unit (`packages/logic`):** `normalizeBattleLog` (CRLF, trailing space, blank lines, and
  parser equivalence on the fixtures), `versionAt`, and the preview builder (with playerName in the log,
  playerName not in the log, ambiguous, and unparseable).
- **Mutations (in-memory layers):** assign (with version selection, ambiguous rows, an already-assigned
  log, and partial bulk success), every row of the paste table, and delete dismissing the record.
- **Endpoint program:** a test per HTTP row (401 missing, malformed, unknown, and revoked; 413 by header and
  by stream; 422 per reason; 429 for rate and inbox-full; 503 on store failure; 201, then 200 on
  re-post; 200 after dismissal; the CRLF variant of the same log gives 200).
- **Deck hint:** schema round-trip and legacy `deckHint: null`; a valid hint is
  stored; a malformed hint is dropped without failing the log; a re-post does
  not adopt a hint; the Inbox maps the summary and fetches/reveals/hides the
  decklist on demand; dismiss and `dismissAssigned` clear the hint; the
  Firestore round-trip covers a nested hint; the E2E tracker sync shows the hint
  before assigning.
- **Firestore (emulator):** `create` idempotency under concurrency, the `assign` transaction, the rate-window
  transaction, and revoke deleting the windows.
- **Paste, delete, import, backfill (in-memory + emulator):** every `pasteAssign`, `importAssign`,
  `recordExistingGame` and `dismissAssigned` branch including heals; emulator races of paste vs a
  tracker `create`, paste vs Inbox `assign`, and `dismissAssigned` vs a re-paste; backfill
  duplicates, determinism, dry run and undecodable counts.
- **E2E (Playwright + emulators):** sign in, mint, `POST` with the config's token, the log appears in the
  Inbox, bulk assign, it appears on the deck page, a re-post doesn't bring it back. Pasting the
  same log shows the duplicate `Callout` linking to the existing Game, and no second Game. Deleting
  the Game, then re-posting the log, returns `dismissed` and keeps the Inbox empty. Pasting it again
  re-creates the Game. Revoke, then `POST` gets 401.

## Rollout

Each slice is its own PR off `origin/main`. Merges deploy to `pokedojo-web-dev`.
Dev and prod share one Firestore and one Auth project, so testing on dev writes real
records. That's accepted: test logs can be dismissed.

1. **Slice 1: receive.** Types, normalisation, both stores, the endpoint, `/account/tracker`, and the
   `tracker-sync` flag (dev only). **The tracker team tests end to end against
   `https://dev.pokedojo.pro`.**
2. **Slice 2: Inbox.** The route, the index callout, `assignSyncedLogs`, `versionAt`, and dismiss.
3. **Slice 3: paste and delete integration.** `addGame` and the `duplicate` outcome, delete
   dismissing the record, import recording, and the backfill command. Ungated (D15): from this
   deploy on, every new Game gets a record in prod too.
4. **Backfill**, after Slice 3 is deployed to prod (a `v*` release) and **only with explicit user
   approval**: `pnpm ops tracker-sync backfill-records --dry-run` against prod, review the counts and
   the listed duplicates, then the real run (check the target banner). Re-run until `recorded=0`
   and `failed=0`.
   *Done 2026-10-13:* dry run, then the real run: `workspaces=5 scanned=226 recorded=220
   duplicates=6 failed=0`. After v0.17.0 deployed, a dry run showed `would record=0 skipped=220 failed=0`.
5. **Release (v0.17.1):** the flag is on in prod, then the tracker ships its PokeDojo preset and docs.

Before the release flag flip, prod returned 404 on the endpoint. That's a permanent 4xx for the tracker, but no
prod config can exist while the page is also hidden.

## Non-goals

- Auto-assigning a deck by archetype (later).
- OAuth or device-flow sign-in for the tracker, other token scopes, and reading via token.
- Deleting or updating via the API, and any bulk backfill endpoint.
- A separate dev Firestore database, or scoping the Workshop (and so the Inbox) by environment. Dev and prod show the same Workshop for an account, and a synced log appears in both Inboxes. Scoping only the Inbox would split the record that dedupes paste, sync and import, so it would need the whole Workshop scoped, with its own ADR. Tracker tokens are shared the same way: a token minted on dev also works against the prod endpoint, and revoking it on either host revokes it on both. The config's `url` only chooses which host receives the log.
- Updating the stale "Local-first" wording in the `CONTEXT.md` Workspace definition (ADR 0008 already supersedes it; tracked separately).
