# ADR 0014: Consume `@dierkens.dev/ptcgl-battle-log-parser`

- **Status:** Accepted (2026-10-11)
- **Author:** cdierkens

## Context

Two implementations of the battle-log parser now exist and must be kept in
sync by hand:

1. **PokeDojo internal** — `packages/logic/src/game-log/` on `main`. Effect-TS,
   `@pokedojo/types` schemas, returns `Effect<BattleLog, UnmatchedBattleLogLineError>`.
   AST: `Phase { battlePhase: "Setup" | "Player" | "Opponent" | "Checkup", … }`.

2. **npm package** — `@dierkens.dev/ptcgl-battle-log-parser` v1.1.0 (published
   2026-10-09). Zero runtime dependencies, plain TypeScript, `Result` union +
   `unwrap`. AST: `Phase = SetupPhase | CheckupPhase | TurnPhase` where
   `TurnPhase` carries `kind: "Turn"`, `side: "self" | "opponent"`, `sideSource`,
   `playerName`, `displayTurnNumber`.

The npm package is the canonical published artifact: it is MIT, public, has a
frozen two-tier API contract (ADR-0002 in that repo), 7 locales with
auto-detection, and a 100%-pinned export surface enforced by a test. The
internal copy is private, Effect-bound, and has drifted behind (it still uses
the old `battlePhase` string union that the npm package deliberately replaced
with a `kind`/`side` discriminated union — see ADR-0005 there — a design fix,
not a regression).

No ADR existed for making PokeDojo consume the npm package. This ADR proposes
the migration path.

### The four tensions

| # | Tension | Detail |
|---|---|---|
| 1 | **AST shape** | `battlePhase: "Player"\|"Opponent"` vs. `kind: "Turn"` + `side: "self"\|"opponent"`. Projection: `side: "self"` → `"Player"`, `side: "opponent"` → `"Opponent"`. |
| 2 | **Effect vs. Result** | PokeDojo is Effect-mandatory. npm is `Result`-only. Every consumer uses `yield* parseBattleLog(…)` inside `Effect.gen`. |
| 3 | **`detect-archetype`** | PokeDojo-specific; operates on the parsed AST + Firestore archetype profiles. Not in npm. |
| 4 | **`feat/game-parser-v2` worktree** | A competing rewrite (lexer → parser combinators → Game IR) that deleted `game-log/` entirely. Stale vs. `main`, diverged. If it lands, this migration is moot. |

## Decision

Adopt the npm package as the canonical parser. Bridge it into PokeDojo with a
thin **adapter** inside `packages/logic` that:

1. Calls npm's `parseBattleLog`, `detectPlayers`, `deriveGameSummary`.
2. Converts `Result<T, E>` → `Effect<A, E>` / `Either<A, E>` at the boundary.
3. Maps npm's AST shape → PokeDojo's `BattleLog` schema (lossless).
4. Re-exports the same function signatures consumers already use.

`detect-archetype` and `refresh-game` continue to consume PokeDojo's `BattleLog`
type unchanged — they sit above the adapter.

### Why an adapter (not a direct swap)

- **Zero consumer changes.** `apps/web` loaders, mutations, CLI, Tauri UI, and
  tests all keep calling `parseBattleLog(raw, { localPlayerName })` and getting
  an `Effect` back. The adapter is the only place that knows npm exists.
  The Tauri UI has since moved to
  [ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker), which
  uses the npm parser directly.
- **Reversible.** If `feat/game-parser-v2` lands, the adapter is deleted and
  its Game IR replaces the AST entirely. The adapter is a bridge, not a
  commitment.
- **No permanent mapping tax.** Option B (keep both AST shapes indefinitely) was
  rejected: it means maintaining two ASTs forever with no path to convergence.

### AST mapping

```
npm                              →  PokeDojo
─────────────────────────────────────────────────────────
SetupPhase { kind: "Setup" }         Phase { battlePhase: "Setup" }
CheckupPhase { kind: "Checkup" }     Phase { battlePhase: "Checkup" }
TurnPhase { kind: "Turn",
            side: "self" }           Phase { battlePhase: "Player" }
TurnPhase { kind: "Turn",
            side: "opponent" }       Phase { battlePhase: "Opponent" }
```

`displayTurnNumber`, `mainEntries`, `plainTextPhaseTitle` map 1:1. The mapping
is total and lossless.

### Option name change

npm's `parseBattleLog` accepts `{ playerName }`; PokeDojo's accepts
`{ localPlayerName }`. The adapter translates the option name so callers are
unaffected.

## Considered Options

### A. Adopt npm's AST shape in PokeDojo

Update `@pokedojo/types` schemas to match npm's `Phase` union. Rewrite
`summary.ts`, `analyze-battle-log.ts`, `detect-archetype.ts`, the game review
route's JSX, and the goldens to use `kind`/`side`.

- **Rejected:** too invasive for a migration whose only goal is to stop
  maintaining two parsers. Touches types, UI, goldens, and tests across the
  monorepo. If `game-parser-v2` lands, this work is thrown away.

### B. Keep PokeDojo's AST, map npm → PokeDojo permanently

Use npm for parsing, map its output to PokeDojo's `BattleLog` schema in a
shared mapping module. Consumers unchanged.

- **Rejected:** maintains two AST shapes indefinitely with no path to
  convergence. The mapping becomes a permanent tax rather than a bridge.

### C. Adapter package wrapping npm in Effect (chosen)

A single adapter module in `packages/logic` that wraps npm calls, converts
`Result` → `Effect`/`Either`, and maps the AST. All existing function
signatures preserved.

- **Chosen:** minimal blast radius, reversible, and isolates the npm boundary to
  one file.

## Consequences

### Positive

- **Single source of truth.** Parser improvements land in the npm package;
  PokeDojo picks them up by bumping the dependency.
- **No Effect/schema coupling in the parser.** The npm package is zero-dep;
  PokeDojo's adapter is the only place that touches Effect.
- **`detect-archetype` is unaffected.** It consumes PokeDojo's `BattleLog`,
  which the adapter still produces.

### Negative / risks

- **Adapter is a new module to maintain** — but it is ~100 lines and changes
  only when npm's API changes.
- **`feat/game-parser-v2` may land first** — the adapter would be deleted.
  Mitigation: the adapter is small and self-contained; deletion is trivial.
- **Template bundle divergence** — npm's bundles are hand-maintained; PokeDojo's
  were generated from a local PTCG Live install. The adapter uses npm's
  bundles, so PokeDojo's copies become dead code and should be removed.

## Migration phases

1. **ADR approval** — this document.
2. **Add dependency** — `@dierkens.dev/ptcgl-battle-log-parser` in
   `packages/logic/package.json`.
3. **Write adapter** — `packages/logic/src/game-log/npm-adapter.ts`.
4. **Re-export from index** — consumers see no change.
5. **Replace internal modules** — `parse-battle-log.ts`, `detect-players.ts`,
   `summary.ts`, `analyze-battle-log.ts` delegate to the adapter (or are
   deleted in favor of re-exports).
6. **Update tests** — regenerate goldens from npm; update assertions.
7. **Remove dead code** — PokeDojo's template bundles, `Schema as S` imports.

## Open questions

- **`feat/game-parser-v2`:** land the adapter first (low-risk, reversible),
  then rebase `game-parser-v2` on top? Or land `game-parser-v2` first and skip
  the adapter? — **TBD by cdierkens.**
- **Version pinning:** exact pin vs. caret range for the npm dependency.
  PokeDojo pins everything exactly; the npm package uses changesets. — **TBD.**
