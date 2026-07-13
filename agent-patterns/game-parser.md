# Game Parser (grammar-based) — Agent Notes

> Read this before touching `packages/logic/src/game/`.

## What & why

`parseGame(source): Effect<GameIR.Game, ParseError>` turns a raw PTCG
Live log into a fully-typed IR tree. It replaces the old
regex-per-line matcher in `packages/logic/src/game-log/` (deleted).

The new parser is a classical **lexer → combinator → dispatch**
pipeline. It gives us:

- **Real data types** (`Turn`, `Move`, `Action`, `Event`, `Effect`)
  with source `Span`s, not a flat `GameLogEntry[]`.
- **Coverage as a first-class field** so we know which fixtures the
  grammar handles and which lines are still `UNKNOWN`.
- **A feedback loop**: paste a game into workshop → any `UNKNOWN`
  lines are visible → add a fixture and a production for that line.

## Layout

```
packages/logic/src/game/
  tokens.ts              — Token shape + TokenKind union
  lexer.ts               — string → Token[] (one token per source line)
  combinators.ts         — Parser<A>, choice, seq, many, optional, withSpan
  parser.ts              — parseGame (top-level; turn walker + setup + outcome)
  annotate.ts            — annotateGame renderer + unparsedMoves list
  summary.ts             — deriveGameSummary(game) for workshop UI
  productions/
    helpers.ts           — Ctx, playerFor, primaryMatching, subMatching
    effects.ts           — Effect productions (DRAW, SHUFFLE, DISCARD…)
    actions.ts           — Action productions (PLAY, ATTACK, RETREAT…)
    events.ts            — Event productions (KNOCK_OUT, DAMAGE, WIN…)
    index.ts             — anyMove dispatch (event → action → UnknownMove)
  __tests__/fixtures/    — anonymized real logs, snapshotted end-to-end
```

Types live in `packages/types/src/game/*` and are exported as the
`GameIR` namespace to avoid collisions with existing `Game` /
`GameAction` schemas.

## Adding a new production ("this line shows as UNKNOWN")

1. **Grab the fixture.** Copy the raw log into
   `packages/logic/src/game/__tests__/fixtures/<slug>.log`. Sanitize
   opponent handles (`opp01`, `opp02`…). Keep `cdierkens` as-is.
2. **Verify it lands as UNKNOWN.** `pnpm --filter @pokedojo/logic
   test -- --run game/__tests__/parser` should still pass — the
   fixture test just asserts coverage > 0.6 and a non-null winner.
3. **Pick the right production module:**
   - Under an existing Action? → add to `productions/effects.ts`.
   - A top-level Action? → `productions/actions.ts`.
   - An observable Event (no direct player choice)? →
     `productions/events.ts`.
4. **Add the regex + parser.** Model on the existing productions;
   most are 15-line functions using `primaryMatching(re)` or
   `subMatching(re)` + a small builder.
5. **Register in the local dispatch.** Add to the `parsers` array in
   `anyEffect` / `anyAction` / `anyEvent`. Order matters —
   more-specific patterns first (e.g. `attackAction` before
   `abilityAction`; `playPokemon` before `playItem`).
6. **Test.** `pnpm --filter @pokedojo/logic test -- --run game/`.
   Rerun the fixture suite to confirm coverage went up.

## Conventions

- **`GameCardRef`, not `CardRef`.** `pro-replay.ts` already exports
  `CardRef` (which requires `cardId`); the new IR uses `GameCardRef`
  (optional `cardId`, populated by F2 card resolution).
- **`Span` uses 1-based inclusive line numbers.** Use `withSpan`
  wrapper for automatic span computation, or build spans manually
  from `token.lineNumber`.
- **UNKNOWN is not an error.** Grammar gaps become `UnknownMove`
  (kind="UNKNOWN") nodes, not `ParseError`s. `ParseError` is reserved
  for empty input or malformed structural landmarks.
- **Effects live under Actions.** They never appear at the top level
  of a Turn. Effects consume `sub` or `bullet` tokens; Actions
  consume `primary` tokens then greedily collect trailing effects.
- **Handle detection is best-effort.** `parseGame` scans turn headers
  to enumerate players, prefers `cdierkens` as `self`, falls back to
  first-seen. If you paste a log with a different self-handle, the
  perspective flip has to happen at the caller (not implemented in
  F1).

## Coverage

`Game.coverage.ratio` is `recognizedLines / meaningfulLines`
(excluding blank + decoration lines). F1 aims for ≥ 60% on all
fixtures; the current 3-fixture corpus averages ~95% by line count
with 12-16 `UNKNOWN` move nodes each (typically checkup effects and
ability continuations not yet modeled).

The workshop UI shows the ratio and lists unparsed lines. Copy the
annotated log via the "Copy annotated log" button on the game page
and paste into a coding session to iterate on the grammar.

## What's not here (yet)

- **F2 card resolution.** `GameCardRef.cardId` is always `undefined`.
- **Board timeline.** `Game.boardTimeline` is unused in F1.
- **`initialActive` / `initialBench` from setup.** Populated as
  placeholders (`{ name: "?" }`); the raw log doesn't clearly state
  the bench composition in a machine-parseable way.
- **Damage breakdown aggregation.** `- Damage breakdown:` lines are
  currently treated as decoration; ATTACK actions don't carry a
  breakdown[].
- **Special conditions.** `SPECIAL_CONDITION_CHECK` is in the type
  union but has no production yet.
