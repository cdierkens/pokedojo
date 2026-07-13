# Game Parser v2 — Grammar-Based, `Game` IR

> **Status:** Draft (pending approval)
> **Date:** 2026-07-12
> **Supersedes:** the regex-matcher parser at `packages/logic/src/game-log/`
> **Related spec:** `docs/specs/2026-05-31-game-action-taxonomy.md` (GameAction / GameEvent taxonomy — reused here)

## Problem

The current PTCG Live game-log parser (`packages/logic/src/game-log/`, ~1600 LOC) has three structural problems:

1. **Output shape is wrong.** It emits `GameLogEntry[]` — a flat, line-oriented stream of typed entries. Consumers that actually care about a *game* (workshop UI, future scenario tooling) have to reconstruct turn structure, action↔sub-effect causality, and outcome semantics from the flat stream. The IR fights the domain.

2. **No formal grammar.** The parse "spec" is implicit across 9 matcher modules, ~800 lines of regex, ordered by hand. Adding a line variant means writing a matcher, reasoning about matcher order, and hoping nothing else claimed it first. Sub-line context is threaded via an ambient `currentPrimary: string | null` — a poor-man's parser state.

3. **No source spans on entries.** UI/debug tooling can't map a parsed entry back to its source lines without out-of-band bookkeeping. This is why the current "annotated log" is a smuggled Map: entries don't know where they came from.

Plus a slow-burn concern: **no explicit feedback loop for grammar improvement.** As more games get played, new line variants appear. Today gaps land in an `unparsedLines[]` array and stay there — no fixture harness, no coverage metric, no snapshot regression.

## Design

Rewrite the parser as a **grammar-driven pipeline** producing a structured `Game` IR (in-memory tree). Line-oriented recognition becomes formal productions. Every AST node carries a source span. Grammar gaps become first-class `Unknown` nodes, not silent drops.

### Pipeline

```
raw log ─► Lexer ─► Tokens ─► Parser (recursive-descent) ─► Game
                                                             │
                                                             └─ coverage stats, source spans on every node
```

- **Lexer** (thin): `string → Token[]`. Reuses today's classification (`primary` / `sub` / `bullet` / turn-header / blank / `Setup`). Preserves `lineNumber`, `raw`, and `col`.
- **Parser:** hand-rolled recursive-descent operating on `Token[]`. Formal productions (`ReplayLog := Setup Turn+`, `Turn := Header Statement*`, `Statement := ... | UnknownStatement`, etc.). Statement bodies are typed emitters that return `Action | Event`.
- **Combinator helpers** (tiny, ~150 LOC): `seq`, `choice`, `optional`, `many`, `expect`, `withSpan`. Effect-native — parse errors are typed values in the returned `Effect`.
- **`Game`** is the output. Semantic in shape (turns, moves, outcome), not syntactic (entries).

### `Game` IR shape

Defined in `packages/types/src/game.ts` (replaces current stored-record `Game`; that record is renamed to `SavedGame` in `packages/types/src/saved-game.ts`).

```ts
type Side = "self" | "opponent";

interface Span {
  readonly startLine: number;   // 1-based, inclusive
  readonly endLine: number;     // 1-based, inclusive
}

interface CardRef {
  readonly name: string;         // as it appears in the log
  readonly cardId?: string;      // populated by F2 (card-DB resolution)
}

interface PlayerRef {
  readonly handle: string;
}

interface Game {
  readonly source: string;             // verbatim raw log
  readonly perspective: Side;          // whose POV this log was captured from
  readonly players: { readonly self: PlayerRef; readonly opponent: PlayerRef };
  readonly coinFlip: { readonly call: "heads" | "tails"; readonly caller: Side; readonly winner: Side };
  readonly turnOrder: { readonly first: Side };
  readonly setup: Setup;
  readonly turns: readonly Turn[];
  readonly outcome: Outcome;
  readonly coverage: Coverage;
  readonly boardTimeline?: readonly BoardSnapshot[];   // F2 hook, absent in F1
}

interface Setup {
  readonly span: Span;
  readonly self: { readonly openingHand: readonly CardRef[]; readonly mulligans: number };
  readonly opponent: { readonly openingHand: null | readonly CardRef[]; readonly mulligans: number };
  readonly initialActive: { readonly self: CardRef; readonly opponent: CardRef };
  readonly initialBench: { readonly self: readonly CardRef[]; readonly opponent: readonly CardRef[] };
}

interface Turn {
  readonly turnNumber: number;         // 1-based; setup is separate on Game
  readonly actor: Side;
  readonly span: Span;
  readonly moves: readonly Move[];     // nested — Actions own their Effects
  readonly end: null | { readonly kind: "TURN_END" | "GAME_END"; readonly span: Span };
}

type Move = Action | Event;

interface Action {
  readonly type: "action";
  readonly kind: ActionKind;           // "PLAY_ITEM" | "ATTACK" | ...
  readonly actor: Side;
  readonly span: Span;
  readonly meta: ActionMeta<ActionKind>;
  readonly effects: readonly Effect[]; // draws, reveals, shuffles triggered by this action
}

interface Event {
  readonly type: "event";
  readonly kind: EventKind;            // "KNOCK_OUT" | "DAMAGE" | ...
  readonly actor: Side;
  readonly span: Span;
  readonly meta: EventMeta<EventKind>;
}

interface Effect {
  readonly kind: EffectKind;           // "DRAW" | "REVEAL" | "SHUFFLE" | "DISCARD" | ...
  readonly actor: Side;
  readonly span: Span;
  readonly meta: EffectMeta<EffectKind>;
}

interface Outcome {
  readonly winner: Side | null;
  readonly reason: null | "concede" | "prize-out" | "deck-out" | "bench-out";
  readonly endedAtTurn: number | null;
  readonly span: Span | null;
}

interface Coverage {
  readonly totalLines: number;
  readonly recognizedLines: number;
  readonly unknownNodes: number;
  readonly ratio: number;              // recognizedLines / totalLines, in [0,1]
}

// Unknown nodes are first-class Moves that never fail the parse.
interface UnknownMove extends Move {
  readonly type: "action";             // parked as a synthetic Action for uniform iteration
  readonly kind: "UNKNOWN";
  readonly context: readonly string[]; // production stack when parser gave up
  readonly raw: string;
}
```

### Action / Event / Effect kinds

Reuses the taxonomy from `docs/specs/2026-05-31-game-action-taxonomy.md`:

- **`Action`** kinds: `PLAY_ITEM`, `PLAY_SUPPORTER`, `PLAY_STADIUM`, `PLAY_TOOL`, `PLAY_POKEMON`, `EVOLVE`, `ATTACH_ENERGY`, `RETREAT`, `ATTACK`, `USE_ABILITY`, `SWITCH_ACTIVE`, `PROMOTE`, `TAKE_PRIZE`, `PASS`, `CONCEDE`
- **`Event`** kinds: `KNOCK_OUT`, `DRAW_FOR_TURN`, `COIN_FLIP`, `MULLIGAN`, `DECK_OUT`, `BENCH_OUT`, `SPECIAL_CONDITION_CHECK`, `DAMAGE`, `WIN`, `LOSE`
- **`Effect`** kinds (new — sub-actions triggered by an Action): `DRAW`, `REVEAL`, `SHUFFLE`, `DISCARD_FROM_HAND`, `DISCARD_FROM_POKEMON`, `PUT_ON_TOP`, `PUT_ON_BOTTOM`, `RECOVER_TO_HAND`, `ADD_TO_HAND`, `SEARCH_DECK`, `MENU_CHOICE`, `ITEM_ACTIVATED`, `TOOL_ACTIVATED`

`Effect` unifies what the current parser scatters as top-level entries (`DRAW_EFFECT`, `SHUFFLE`, `ADD_TO_HAND`, etc.) and nests them under the Action that produced them.

### Perspective and asymmetry

`Game.perspective` is always `"self"` in the workshop today (logs come from the local player's POV). Setup and any subsequent hidden state (opponent hand contents) are modeled as `null` or empty arrays — the parser never invents information.

### Coverage

`coverage.totalLines` = non-blank, non-decoration lines in `source`. Decoration is the same predicate used today (`Setup` header, `X's Turn`, `Pokémon Checkup`, "Damage breakdown:", the coin-toss winner announcement, the redundant "N drawn cards." sub-header, "…to become the Active Pokémon.").

`coverage.recognizedLines` = lines contributing to any non-`UNKNOWN` node.

`coverage.unknownNodes` = count of `UnknownMove` and `UnknownEffect` in the tree.

### Grammar (informal, one-line-per-production)

```
Game       := Setup Turn* Outcome?
Setup      := "Setup" SetupBody
Turn       := TurnHeader Statement* TurnEnd?
TurnHeader := <primary matching /^(?<actor>\S+)'s Turn$/>
Statement  := Action | Event | UnknownStatement
Action     := <primary matching a play/attack/retreat/etc pattern> Effect*
Event      := <primary matching a KO/damage/win/concede/etc pattern>
Effect     := <sub-line under most recent Action> Bullet*
Bullet     := <bullet under most recent Statement or Effect>
```

- Statements are recognized by delegating each primary line to an ordered list of typed parsers (analogous to today's matcher order, but each parser now claims a formal production rather than a raw regex-and-emit).
- A primary line that no Action/Event parser claims becomes `UnknownStatement`, which emits an `UnknownMove` at the current level.
- A sub-line that no Effect parser claims under an Action becomes an `UnknownEffect`.
- Bullets are attached to their most recent parent (Effect or Statement) as `revealed: CardRef[]` on the parent's meta.

### Errors

`ParseError` is a typed Effect error, reserved for **structural** failure (empty input, sub-line before any primary, malformed turn header). Grammar gaps are **not** errors — they land as `Unknown` nodes.

```ts
export class ParseError extends Data.TaggedError("ParseError")<{
  readonly reason: string;
  readonly span?: Span;
}> {}
```

### File layout (new)

```
packages/types/src/
  game.ts                              # Game IR, Turn, Move, Action, Event, Effect, Coverage, Span, ...
  saved-game.ts                        # existing "Game" record renamed to SavedGame
  # deleted: game-log.ts (GameLogEntry union)

packages/logic/src/game/
  lexer.ts                             # string → Token[]
  tokens.ts                            # Token types
  combinators.ts                       # seq, choice, optional, many, expect, withSpan
  parser.ts                            # top-level parseGame(): Effect<Game, ParseError>
  productions/
    setup.ts
    turns.ts
    actions/
      plays.ts                         # PLAY_ITEM, PLAY_SUPPORTER, PLAY_POKEMON, ...
      combat.ts                        # ATTACK, USE_ABILITY, RETREAT
      transitions.ts                   # PROMOTE, SWITCH_ACTIVE
      prizes.ts                        # TAKE_PRIZE
      lifecycle.ts                     # PASS, CONCEDE
    events/
      outcomes.ts                      # WIN, LOSE, DECK_OUT, BENCH_OUT
      knockouts.ts                     # KNOCK_OUT, DAMAGE
      setup-events.ts                  # COIN_FLIP, MULLIGAN
      checkup.ts                       # SPECIAL_CONDITION_CHECK
    effects/
      draws.ts                         # DRAW, REVEAL
      deck.ts                          # SHUFFLE, PUT_ON_TOP, PUT_ON_BOTTOM
      hand.ts                          # ADD_TO_HAND, DISCARD_FROM_HAND, SEARCH_DECK, RECOVER_TO_HAND
      pokemon.ts                       # DISCARD_FROM_POKEMON, ITEM_ACTIVATED, TOOL_ACTIVATED
      menu.ts                          # MENU_CHOICE
  outcome.ts                           # post-pass: derive Outcome from Events (WIN/LOSE/CONCEDE/etc.)
  coverage.ts                          # compute Coverage from source + tree
  summary.ts                           # rewritten deriveGameSummary(game: Game): GameSummary
  __tests__/
    fixtures/                          # *.log + *.expected.json snapshots
    parser.test.ts                     # fixture-driven snapshot suite
    productions/                       # per-production focused unit tests (small, only where behavior isn't well-exercised by fixtures)

# deleted:
packages/logic/src/game-log/           # entire folder
```

### Feedback loop for grammar improvement

First-class in the design, not a follow-up.

1. **Unknown-tolerant parser.** Every `UnknownMove` and `UnknownEffect` carries `context: string[]` (the production stack when parsing gave up) and `raw: string`. Nothing swallowed silently.

2. **Coverage as a first-class field on every `Game`** (see shape above). Workshop game page renders `92% coverage · 5 unknown lines`. Workshop index sorts by worst coverage first.

3. **"Save as parser fixture" action** in the workshop game page:
   - Prompts for a slug
   - Writes `packages/logic/src/game/__tests__/fixtures/<slug>.log` (raw log)
   - Runs parser and writes `<slug>.expected.json` (snapshot)
   - User commits — the fixture is now a regression baseline
   - Implementation: a small dev-mode-only route or CLI. If dev-only endpoint feels off, ship it as a CLI script instead — either works.

4. **Snapshot-driven test suite.** New `parser.test.ts` walks `__tests__/fixtures/*.log`, parses each, compares to `<slug>.expected.json`. Vitest snapshot workflow (`-u` to update). Replaces the ~260 granular matcher tests. Per-production focused unit tests only where a fixture wouldn't naturally exercise it.

5. **Enriched "Copy annotated log"** in workshop. Line format:
   ```
     47 | Kingofslowbros conceded. cdierkens wins.    << UNKNOWN
          └─ context: Turn → Statement
          └─ expected: primary (Action or Event) or turn-end
   ```
   Paste-into-agent friendly. Replaces the current inline `<< UNPARSED` marker.

6. **Coverage CLI:** `pnpm --filter @pokedojo/logic run parser:coverage` walks all fixtures, prints per-fixture + aggregate coverage. A one-file script (~40 LOC).

7. **Non-breaking evolution guarantee.** Adding a production converts specific `Unknown` nodes into typed nodes. Snapshot tests catch drift on unrelated fixtures. Corpus grows with gameplay.

### Migration

Clean cut in **one branch**, structured in reviewable commits:

1. `feat(types): add Game IR types (Game, Turn, Move, Action, Event, Effect, Span, Coverage)`
2. `feat(types): rename stored workshop record from Game to SavedGame`
3. `feat(logic): add lexer + combinators + parser scaffold for game/`
4. `feat(logic): implement Setup + Turn + Statement productions`
5. `feat(logic): implement Action productions (plays, combat, transitions, prizes, lifecycle)`
6. `feat(logic): implement Event productions (outcomes, knockouts, setup-events, checkup)`
7. `feat(logic): implement Effect productions (draws, deck, hand, pokemon, menu)`
8. `feat(logic): derive Outcome + Coverage post-pass`
9. `feat(logic): rewrite deriveGameSummary against Game IR`
10. `feat(web): migrate workshop routes to Game IR (deck page, game page)`
11. `feat(web): "Save as parser fixture" action on game page`
12. `feat(logic): coverage CLI script`
13. `chore(logic): delete packages/logic/src/game-log/`
14. `chore(types): delete packages/types/src/game-log.ts (GameLogEntry union)`
15. `docs(agent-patterns): add game-parser.md`

Each commit is a green build. The workshop keeps working throughout because we don't cut over until step 10.

**Stored-game shape stays the same** — `SavedGame.rawLog` is the only field the parser touches; `SavedGame.summary` continues to be a `GameSummary` (unchanged shape), rederived from a `Game` on load (already implemented). No IndexedDB migration required.

### F2 extensibility

- **`CardRef.cardId?`** — card resolution service populates this in F2; parser never sets it.
- **`Game.boardTimeline?`** — F2's `BoardEvaluator` service consumes a `Game` and emits a timeline; parser never sets it.
- **`Action.effects[]`** — F2 needs per-action board deltas; nesting means the delta hook naturally lives on `Action`, not on scattered top-level entries.

## Non-goals (explicit)

- Board-state simulation (F2)
- Card DB integration in the parser path (F2)
- Rules enforcement / legality checking (F3, out of scope forever from this parser)
- Unifying `Game` IR with `GameEntry` extraction taxonomy — the two remain distinct until we have evidence the duplication hurts more than a bounded overlap
- A textual serialization format for `Game` (round-trippable DSL text) — JSON via `@effect/schema` is enough for F1; textual DSL is a future call
- Externalizing the annotated-log format as a standard — it's a debug artifact, not an interface

## Success criteria

- All prior workshop behavior preserved (WIN/LOSS/TIE badges, unparsed-line surface, per-turn timeline view)
- New workshop capability: coverage % per game; worst-coverage-first sort on deck page
- Concessions correctly recognized as WIN/LOSE (regression from today's silent bug we already patched — will be covered by a fixture)
- Corpus of ≥5 committed fixtures (the 3 existing + at least 2 from the user's recent games)
- Zero silent grammar gaps — every unrecognized line surfaces as an `UnknownMove` / `UnknownEffect` with context
- Coverage CLI reports ≥95% on the committed corpus
- Existing typecheck / test / lint gates all green
- `agent-patterns/game-parser.md` written so future work has canonical reference

## Open questions (for the plan, not the design)

- Exact combinator helper API surface (`seq` variadic vs tuple-return? `choice` short-circuit vs try-all?)
- Whether the coverage CLI is a `bin/` script or a vitest reporter — non-blocking, decide during implementation
- Fixture snapshot format — pretty-printed JSON is fine; consider whether a compact custom text format helps diff readability (defer unless snapshots turn out to be genuinely painful to review)
