# Deck Dashboard (Matchup Dossier, Comparisons, Lineage)

**Date:** 2026-08-10
**Status:** Approved (brainstorm 2026-08-10)
**Depends on:** Deck Workshop (`2026-07-06-deck-workshop.md`), Archetype Profiler (`archetype-profiler.md`)

## Vision

One dashboard per deck lineage: every version of your take on an archetype,
its game history, matchup record vs community baselines, comparisons against
pro tournament lists, editing, visuals, and a printable decklist. "Learning
a matchup" today takes months of reps; deck guides are popular because they
compress this — we have the raw material (68+ saved logs, daily Limitless
ingestion) to build a personal version.

## Modeling note: lineage, not archetype slug

Workshop "versions" today are separate decks linked by `parentDeckId`
(Frosslass v1 → v2 → v3), each with its own `DeckVersion` edit chain. The
dashboard's unit is the **lineage**: a deck plus all its `parentDeckId`
ancestors/descendants. Grouping strictly by `archetype` slug would merge
unrelated experiments; lineage keeps intent. The dashboard aggregates games
across the lineage by default, filterable to a single deck/version.

## Modeling note: iteration model (two concepts, not three)

Playtesting has exactly two intents, and the schema already supports both:

- **Iteration** — any list change on the same line (small edit *or* pasted
  replacement) = a new `DeckVersion` on the same deck. The current UX bug
  is that pasting a new list was easier as "create new deck", which
  produced deck-per-tweak sprawl (Frosslass v1/v2/v3 are three decks).
- **Divergence (fork)** — a deliberate parallel line = new `Deck` with
  `parentDeckId`. "Variant" is a synonym for fork, not a third mechanism
  (resolved in brainstorm). No `variantOf` concept; lineage aggregation
  already lets parallel lines be compared.

M5 makes this seamless: the deck page's default paste target is "update
this deck's list" (new version + `changeNote`), fork is an explicit
button, and a **merge tool** ("merge deck B into deck A as versions")
collapses historical paste-created decks — `DeckVersion` rows re-parent to
deck A, games already pin `deckVersionId` so history survives, deck B is
deleted. Until M5 lands, lineage aggregation (M1) papers over the sprawl.

## Milestones

- **M1:** player detection, opponent archetype detection, matchup dossier,
  Limitless matchup baseline ingest.
- **M2 (future spec):** templateKey → GameAction classifier
  (`docs/specs/2026-05-31-game-action-taxonomy.md`) + win/loss line study
  per matchup.
- **M3:** tournament decklist comparison — diff your deck against pro
  lists and archetype field stats.
- **M4:** dashboard shell & quality-of-life — lineage rollup view, version
  history timeline, card-image visuals, print view. (Sketched below;
  detail before implementation.)
- **M5:** iteration model cleanup — "update list" always versions the
  same deck, fork becomes an explicit action, and a merge tool collapses
  historical paste-created decks into one version chain.

## M1 Scope

### 1. Player detection (drop manual name inputs)

PTCGL logs contain both player names in turn headers, and only reveal the
**local player's** hand contents (bulleted card list after "X drew 7 cards
for the opening hand"). This deterministically identifies self vs opponent.

**Module:** `packages/logic/src/game-log/detect-players.ts` (pure)

```ts
export interface DetectedPlayers {
  readonly localPlayerName: string;
  readonly opponentName: string;
}

export class PlayerDetectionError extends S.TaggedError<PlayerDetectionError>()(
  "PlayerDetectionError",
  { reason: S.Literal("no-players-found", "ambiguous", "single-player") },
) {}

export const detectPlayers: (
  parsed: ParsedBattleLog,
) => Either.Either<DetectedPlayers, PlayerDetectionError>;
```

Detection algorithm:
1. Collect distinct player names from phase headers / setup entries.
2. Local player = the one whose opening-hand card reveal sub-entries are
   present (template for revealed drawn cards). Opponent = the other.
3. Fallbacks: if exactly two names but no hand reveal → `ambiguous`;
   fewer than two names → `no-players-found` / `single-player`.

**UX:** the add-game form drops the "opponent name" and "self handle"
inputs; on `ambiguous`, the form shows the two names and asks which is you
(only case where user input is required). `parseBattleLog`'s
`localPlayerName` option is fed from detection, not hardcoded
(`toolbelt.workshop.$deckId.$gameId.tsx` currently hardcodes "cdierkens" —
remove).

### 2. Opponent archetype detection

Match cards the **opponent** played/revealed in the log against
`archetype_profiles` (Firestore, `ArchetypeProfileQueries.listAll()` —
`packages/db/src/queries/archetype-profiles.ts`).

**Module:** `packages/logic/src/game-log/detect-archetype.ts` (pure —
takes profiles as an argument; no Firestore access in `packages/logic`)

```ts
export interface ArchetypeDetection {
  readonly archetype: string;           // profile archetype slug
  readonly confidence: number;          // 0..1
  readonly matchedSignatureCards: readonly string[];
}

export const detectOpponentArchetype: (args: {
  readonly opponentCardNames: ReadonlySet<string>;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) => readonly ArchetypeDetection[];   // sorted by confidence desc, [] if nothing matches
```

Scoring (deterministic, no ML): fraction of a profile's `signatureCards`
seen, weighted by `coreCards.weightedInclusion` hits as a tiebreaker.
Card-name extraction from the parsed log reuses template capture groups
(`groups.cardName` etc.) filtered to opponent-attributed entries.
Threshold: top result with confidence ≥ 0.5 auto-suggests; below that the
game stays untagged.

**Web data flow:** profiles are fetched in the route **loader** (server,
via `@pokedojo/db`) and passed to the client — the IndexedDB workspace
store stays browser-side, Firestore reads stay server-side.

### 3. Game schema changes

`packages/types/src/game.ts` — add:

```ts
localPlayerName: S.NullOr(S.String),      // detected; null on legacy games until re-parse
opponentArchetype: S.NullOr(S.String),    // confirmed matchup tag (archetype slug)
opponentArchetypeDetected: S.NullOr(S.String), // top auto-suggestion, kept for audit
```

- `opponentName` stays (now auto-filled).
- All fields nullable → **no migration needed**; existing filesystem and
  IndexedDB games decode cleanly. The deck page already re-parses and
  re-derives summaries when stale (`$deckId._index.tsx`); extend that
  refresh to backfill detection on legacy games.
- User can confirm/override `opponentArchetype` via a select on the game
  row / game detail page (options: detected suggestion first, then all
  profile archetypes, plus "unknown").

### 4. Limitless matchup baseline (ingest)

New source scraping `play.limitlesstcg.com/decks/<archetype>/matchups`
(the page the user references for expected win %).

- **Source:** `apps/ingest/src/sources/limitless-matchup-source.ts`,
  following `makeLimitlessMetaSource` conventions; registered in
  `registry.ts`. Raw rows → BigQuery `pokedojo_ingest.raw_items` (write
  side, per `docs/agents/data-sources.md`).
- **Transformer:** `apps/ingest/src/transform/matchup-baseline/` reads BQ,
  writes Firestore collection `matchup_baselines`:

```ts
export interface MatchupBaselineDoc {
  readonly archetype: string;            // "grimmsnarl-froslass"
  readonly opponentArchetype: string;
  readonly winPct: number;               // 0..100
  readonly matchCount: number;
  readonly formatWindow: string;
  readonly lastUpdated: string;
}
```

- **Read service:** `packages/db/src/queries/matchup-baselines.ts`
  (`MatchupBaselineQueries` tag, `listForArchetype(archetype)`), Firestore
  impl alongside; errors are `FirestoreInfraError`.
- Scrape scope: only archetypes present in `archetype_profiles` (bounded).
  _Superseded by `docs/specs/2026-11-11-limitless-matchup-discovery.md` §1:
  discovery now reads the `/decks` index (sentinel buckets excluded, 250-slug cap)._

### 5. Matchup dossier UI

On the deck page (`toolbelt.workshop.$deckId._index.tsx`), above the games
list, grouped by confirmed `opponentArchetype`:

| Matchup | Your record | Expected (Limitless) | Avg turns | First KO |
|---|---|---|---|---|
| Gholdengo | 1–2 | 45% (n=312) | 9 | them (2/3) |

- **Aggregation grain:** the **lineage** (this deck + `parentDeckId`
  ancestors/descendants) is the default, filterable to a single deck.
  Lineage resolution is a pure helper
  (`packages/logic/src/workshop/lineage.ts`: `resolveLineage(deckId,
  allDecks)`) reused by M4. Untagged games group under "Unknown".
- Small-n honesty: show raw record ("1–2"), never a percentage, for n < 10.
  Each matchup row expands/links to its games.
- Per-game stats (turns, first KO) derive from the existing parsed AST —
  first-KO attribution comes from the earliest `blog_loc_knockout` entry's
  phase owner (extend `packages/logic/src/game-log/summary.ts` with
  `firstKnockoutBy: "self" | "opponent" | null`).
- Loader supplies `matchup_baselines` + `archetype_profiles`; client
  supplies games from IndexedDB; a pure function
  (`packages/logic/src/workshop/matchup-dossier.ts`) joins them:

```ts
export interface MatchupRow {
  readonly opponentArchetype: string | null;  // null = unknown
  readonly wins: number;
  readonly losses: number;
  readonly unfinished: number;
  readonly expectedWinPct: number | null;     // null when no baseline
  readonly baselineMatchCount: number | null;
  readonly avgTurnCount: number;
  readonly firstKoBySelf: number;             // count of games
  readonly gameIds: readonly string[];
}

export const buildMatchupDossier: (args: {
  readonly games: readonly Game[];
  readonly baselines: readonly MatchupBaselineDoc[];
}) => readonly MatchupRow[];
```

### CLI parity

`scripts/commands/workshop.ts`:
- `game save` drops `--opponent`/`--self` flags (kept as optional
  overrides for the ambiguous case).
- `game list` shows detected opponent + archetype tag.
- New `deck matchups <deckId>` prints the dossier table (baselines read
  via `MatchupBaselineQueries`).

## M3 Scope — Tournament deck comparison

The raw data already lands daily: `limitless-decklists` source
(`apps/ingest/src/sources/limitless-decklist-source.ts`) writes individual
tournament decklists — player, placement, tournament id/name, archetype,
full card list — to BQ. Only the aggregate (`archetype_profiles`) is
projected to Firestore today; individual pro lists are not readable from
app paths.

### 1. Projection: `archetype_decklists` Firestore collection

New transformer `apps/ingest/src/transform/decklist-projector/` reads BQ
decklist rows and writes the top-N recent lists per archetype (N ≈ 20,
bounded by format window; replaces on each run):

```ts
export interface ArchetypeDecklistDoc {
  readonly archetype: string;
  readonly player: string;
  readonly tournamentId: string;
  readonly tournamentName: string;
  readonly tournamentDate: string;
  readonly placement: number;
  readonly playerCount: number | null;
  readonly cards: readonly {
    readonly name: string;
    readonly count: number;
    readonly category: "energy" | "pokemon" | "trainer";
  }[];
  readonly formatWindow: string;
}
```

Read service: `packages/db/src/queries/archetype-decklists.ts`
(`ArchetypeDecklistQueries.listForArchetype(archetype)`), errors
`FirestoreInfraError`.

### 2. Deck diff (pure logic)

`packages/logic/src/workshop/deck-diff.ts` — compares the workshop deck's
`decklistText` (current version) against a pro list:

```ts
export interface DeckDiffLine {
  readonly cardName: string;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly yourCount: number;   // 0 = missing from yours
  readonly theirCount: number;  // 0 = your tech, not in theirs
}

export const diffDecklists: (args: {
  readonly yours: readonly DecklistEntry[];
  readonly theirs: ArchetypeDecklistDoc["cards"];
}) => readonly DeckDiffLine[];  // only lines where counts differ
```

Also compare against the archetype aggregate: `archetype_profiles`
`coreCards.avgCopies` / `variableCards.inclusion` gives "the field plays
2.7 copies; you play 1" without picking a single pro list.

Reasoning *why* a diff exists (card-role explanations, meta context) is a
non-goal here — noted as a future layer on top of `card_roles`.

### 3. Deck dashboard UI

Evolve the workshop deck page into a tabbed dashboard
(`toolbelt.workshop.$deckId.*`):

- **Games** — existing list + add-game form.
- **Matchups** — the M1 dossier table.
- **Compare** — pro list picker (player, tournament, placement, date;
  sorted by placement/recency) → side-by-side diff table grouped by
  category, plus an "vs the field" column from the archetype profile.
  Reuses the deck's `archetype` slug to select which lists to load.

Loader supplies `archetype_decklists` + `archetype_profiles` (server);
deck/games stay client-side (IndexedDB), consistent with M1's split.

CLI parity: `deck compare <deckId> [--list <n>]` prints the diff table.



| Failure | Type | Behavior |
|---|---|---|
| Player detection ambiguous | `PlayerDetectionError` | prompt user (web form / CLI flag) |
| No archetype ≥ threshold | (not an error) | game untagged, groups under Unknown |
| Firestore read fails | `FirestoreInfraError` | dossier renders without baselines column |
| Matchup page scrape fails | source-level ingest error | existing ingest retry/alert path |

## Non-goals (M1/M3)

- GameAction classification / line study (M2)
- LLM-generated matchup narratives
- Detecting opponent's exact 60-card list
- Automated *reasoning* for deck diffs (future layer on `card_roles`)
- Per-pro-list matchup win% (Limitless provides archetype-level only)
- Grouping dashboards by archetype slug (lineage is the unit; slug
  grouping would merge unrelated experiments)

## M4 Sketch — Dashboard shell & quality of life

Detail before implementation; recorded here so the destination shapes
M1/M3 layout decisions.

- **Dashboard shell:** `toolbelt.workshop.$deckId` becomes a tabbed
  dashboard — **Overview / Games / Matchups / Compare / History**. M1
  ships Matchups inside the current page; M4 extracts the shell.
- **Overview:** lineage summary — total games, overall record, current
  version's list at a glance, best/worst matchups.
- **History:** timeline across the lineage — deck forks (`parentDeckId`)
  and `DeckVersion` edits with `changeNote`s, interleaved with games
  played on each version, so "did v3's change fix the Gholdengo matchup?"
  is visually answerable even at small n.
- **Visuals:** card images on decklist and diff views. `cards` Firestore
  collection (via `@pokedojo/db` `CardRepository`) already serves card
  data; name → image resolution needs verification during M4 design.
- **Print view:** print-stylesheet route rendering the standard
  tournament decklist layout (Pokemon/Trainer/Energy columns, counts,
  set codes) from `decklistText`. No PDF generation — browser print.
- **Edit:** existing edit form moves into the shell unchanged.

## Testing

- `detect-players`: fixture logs (normal, mulligan-first, concede-early,
  single-name) — pure, vitest in `packages/logic`.
- `detect-archetype`: synthetic profiles + card sets, threshold edges.
- `matchup-dossier`: join logic incl. missing baselines, unknown group,
  n < 10 record formatting handled in UI test.
- Matchup source: recorded HTML fixture like existing limitless source tests.
- `deck-diff`: exact-count matches, missing cards, tech cards, category
  grouping.
- Decklist projector: BQ fixture rows → top-N selection + doc shape.
