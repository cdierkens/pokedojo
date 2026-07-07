# Deck Workshop

> **Status:** Draft — awaiting approval
> **Date:** 2026-07-06
> **Owner:** cdierkens

## Problem

There's no way to iterate on a specific deck while playing it and learning
from what actually happened game-to-game. Existing Toolbelt tools
(`deck-check`, `deck-audit`) are stateless single-shot utilities. The
Academy is generic content. Nothing keeps state across a play session.

Personal use case: cdierkens is grinding a Slowking deck on PTCG Live,
wants to save the list, paste in each game's exported log, see what
happened, and use that to inform edits to the list over time.

## Goals

- Save one or more decks in progress, keyed to this device
- Import a deck from a pasted TCG Live export
- Paste a PTCG Live game log for a match, get it parsed and saved
  against the active deck
- View a saved deck's list + all attached games (W/L, turn count, date)
- View a saved game as a readable, chronological event list with a
  summary (turns, prizes, opponent's revealed cards)
- Export/import the full workspace as JSON

## Non-Goals (v1)

- **No auth, no backend.** Data lives in IndexedDB on this device.
- **No revision snapshots.** Editing the list edits it in place. Old games
  keep their as-played list embedded on them.
- **No card-search deck editor.** List is edited as plain text; the
  existing `parseDecklist` handles both import and re-parse on edit.
- **No board replay UI.** Game view is a vertical scroll of parsed
  events, not the `ProReplayPlayer`.
- **No auto-observations / coaching.** Just faithful playback of what
  happened. Insight comes from reading it, not from the tool telling you.
- **No meta browser.** No archetype recommendations, no "try a new
  deck from the meta" flow.
- **No opponent-deck reconstruction as a first-class object.** We surface
  the opponent's *revealed cards* as an unordered list on the game
  summary; that's it.
- **No aggregate deck-level stats** (avg turns to first attach, energy
  attach rates, etc.).
- **Not a shared/social surface.** No public URLs, no exports for others.

Each of these has a follow-on that's compatible with the v1 data model —
they're deferred, not designed out.

## Users

One: cdierkens. This is a personal power-tool. It ships to production
alongside the rest of the Toolbelt but is not marketed. If anyone else
stumbles on it, it works for them too (same local storage).

## Core Flows

### Flow 1 — Set up a deck
1. Open `/toolbelt/workshop`
2. Empty state → "Create a deck" → name it, paste TCG Live export
3. Land on deck detail page

### Flow 2 — Log a game
1. On a deck detail page, click "Log a game"
2. Paste the PTCG Live game log text
3. Optionally set the result (W/L). If parser can determine it from
   `"cdierkens wins"` / `"cdierkens's Pokémon was Knocked Out! ... 6
   Prize cards taken"`, prefill it.
4. Save → return to deck detail with the new game at the top of the
   games list

### Flow 3 — Review a game
1. From deck detail, click a game in the list
2. Game view: header (date, opponent handle, W/L, turn count, prizes
   traded, opponent's revealed cards), then a scrollable chronological
   event list. Each event line shows: turn number, actor, natural
   phrasing of the parsed event.
3. Back to deck detail

### Flow 4 — Iterate the list
1. On deck detail, edit the list textarea, save
2. Warning banner: "Historical games were played against the previous
   list. Their as-played list is preserved on each game."

### Flow 5 — Export / import
1. Header button "Export workspace" → downloads a JSON blob of all
   decks + games
2. "Import workspace" → file picker → merges (with prompt on collisions)

## Success Criteria

- v1 is shipped when: cdierkens creates the Slowking deck, logs 3+ real
  games from a single PTCG Live session, and the game view is readable
  enough that cdierkens makes at least one deliberate list edit citing
  something spotted in a game.
- Explicit non-criterion: it does NOT need to produce insights the user
  couldn't get by reading the log directly. The value in v1 is
  organization (deck ↔ games, structured event list, persistent state),
  not analysis.

---

# Technical Spec

## Route + surface

- New route: `apps/web/app/routes/toolbelt.workshop.tsx` (index)
  - Empty state or list of decks
- `apps/web/app/routes/toolbelt.workshop.$deckId.tsx`
  - Deck detail: list, games, edit list, log game
- `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
  - Game view: summary + event list

All routes are client-heavy — loaders return nothing server-side.
State lives in IndexedDB and is read/written from the client.
No SSR data fetching, no Firestore, no auth.

## Domain model

Two persistent aggregates, both stored in IndexedDB:

### `Deck`
```
id            string  (uuid)
name          string
format        "standard" | "expanded" | "unlimited"  // default: "standard"
listSource    string  (raw TCG Live export text — source of truth)
parsedList    ParsedDecklist  (derived; cached)
createdAt     ISO8601
updatedAt     ISO8601
```

### `Game`
```
id            string  (uuid)
deckId        string  (FK → Deck.id)
logSource     string  (raw pasted PTCG Live log — source of truth)
parsedLog     ParsedGameLog  (derived; cached)
asPlayedList  string  (snapshot of deck.listSource at time of save)
result        "win" | "loss" | "tie" | "unknown"
opponentHandle  string | null
playedAt      ISO8601   (parsed from log if possible; else save time)
createdAt     ISO8601
```

Rationale for storing raw source alongside parsed form: parser is going
to have bugs. Keeping the raw text means we can re-parse without data
loss when the parser improves.

## Storage

- `idb-keyval` (new dep, ~1kB, zero-dep, promise-based IndexedDB wrapper)
- Two stores: `decks` and `games`
- All access goes through `packages/logic/src/workshop/store.ts` — an
  Effect service with a `Layer.effect` that constructs it (browser-only;
  no SSR).

## Game log parser

- New module: `packages/logic/src/game-log/`
- New Effect Schema `GameLogEntry` in `@pokedojo/types` — a discriminated
  union of ~25 kinds covering everything in the sample log:
  - Setup: `COIN_FLIP`, `TURN_ORDER_CHOICE`, `OPENING_HAND_DRAW`
  - Turn markers: `TURN_START`, `TURN_END`
  - Draws: `DRAW_FOR_TURN`, `DRAW_EFFECT` (with revealed cards + source)
  - Plays: `PLAY_POKEMON`, `PLAY_ITEM`, `PLAY_SUPPORTER`, `PLAY_STADIUM`,
    `PLAY_TOOL`, `ATTACH_ENERGY`
  - State transitions: `EVOLVE`, `RETREAT`, `PROMOTE`
  - Combat: `ATTACK` (with damage breakdown array), `USE_ABILITY`,
    `DAMAGE`, `KNOCK_OUT`
  - Prizes: `TAKE_PRIZE`, `ADD_TO_HAND` (from prize / effect)
  - Deck manipulation: `SHUFFLE`, `PUT_ON_TOP`, `PUT_ON_BOTTOM`,
    `RECOVER_TO_HAND` (Lana's Aid, Night Stretcher)
  - Discards: `DISCARD_FROM_HAND`, `DISCARD_FROM_POKEMON`
  - Effects: `ITEM_ACTIVATED`, `TOOL_ACTIVATED` (Telepathic Energy,
    Lucky Helmet)
  - Menu choices: `MENU_CHOICE` (Slowking's Trifrost/Metallic Hammer)
  - Game end: `WIN`, `LOSE`
  - Fallback: `UNPARSED` (raw line preserved; used for gap detection)
- Every entry has a `player` field: `"self" | "opponent"`
- Every entry has a `turnNumber` field (setup entries = 0)
- Parser is a pure function `(input: string, selfHandle: string) =>
  Effect<ParsedGameLog, ParseError>` — no I/O, deterministic
- Test corpus in `packages/logic/src/game-log/__tests__/fixtures/` —
  seed with the sample log user provided, add more as we play

### Explicitly NOT a shared vocabulary with `GameEntrySchema`
`GameEntrySchema` (in `packages/types/src/game-action.ts`) exists for
LLM-extracted pro-replay scenarios (concise highlight moments). It does
NOT try to be lossless. `GameLogEntry` is lossless to a real game log.
A future projection function `GameLogEntry[] → GameEntry[]` could feed
the pro-replay UI from a real game; that's a v2 concern.

## Deck parser
Reuse existing `parseDecklist` from `packages/logic/src/decklist/parser.ts`.
No changes.

## UI shell
- Composes with the existing Toolbelt layout (`toolbelt.tsx`)
- Add Workshop card to `toolbelt._index.tsx`
- No new UI primitives — use existing `@pokedojo/ui` `Button`, plus
  Tailwind for layout
- No board rendering, no card sprites — event list is text-first, with
  card names linking to card detail (existing `CardDetail` from
  scenario-player is heavier than we need; a simple hover/tooltip using
  card data from `CardRepository` is fine, but even that is v1.1 —
  ship without it)

## Errors

All parser failures return typed `ParseError`s (Effect error channel).
UI shows a diff-style "we couldn't parse these lines" panel and still
saves the game (with `UNPARSED` entries) so no data is dropped. This is
critical because we're going to iterate the parser and want real logs
in the wild that we couldn't handle.

## What's explicitly out of scope of THIS spec

- Auth, cloud sync (deferred; migration path is a thin sync adapter)
- Revision snapshots (deferred; `asPlayedList` snapshot on each game is
  enough for v1 — we can back-fill a revision object from those later)
- Meta browser / archetype recommendations (deferred; separate spec
  when we get there)
- Auto-observations / coaching (deferred; requires enough real games
  to know which observations are worth surfacing)
- Board replay UI (deferred; parser output supports it, we just don't
  build the UI in v1)
- Opponent decklist reconstruction as a distinct object (v1: revealed
  cards list on the game summary is enough)

## Rough task shape (for handoff to writing-plans)

1. Add `GameLogEntry` schema + tests in `@pokedojo/types`
2. Build `packages/logic/src/game-log/parser` with the sample log as
   the first test fixture; land ~15 more fixture logs progressively
3. Add `packages/logic/src/workshop/store` — Effect service over
   `idb-keyval`, browser-only Layer
4. Add three routes + minimal client components
5. Wire the Workshop card into `toolbelt._index.tsx`
6. Manual E2E: create deck, paste sample log, view, edit list, export

Est. 2–3 focused sessions if the parser fixtures don't sprawl.
