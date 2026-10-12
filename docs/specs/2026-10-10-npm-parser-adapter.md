# Technical Spec — npm Battle-Log Parser Adapter

**Date:** 2026-10-10 · **Status:** Implemented (2026-10-11) · **Scope:** `packages/logic`
**See:** [ADR 0014](../adr/0014-consume-npm-battle-log-parser.md)

## Problem

`packages/logic/src/game-log/` duplicates the battle-log parser that is now
published as `@dierkens.dev/ptcgl-battle-log-parser` v1.1.0. The two copies
have drifted: the npm package fixes three bugs the internal copy still has
(player-name resolution on non-English logs, duplicate-placeholder
specificity, the `battle_draw` prefix bug) and uses a richer AST shape
(`kind`/`side` discriminated union vs. the flat `battlePhase` string).

PokeDojo is Effect-mandatory. The npm package is `Result`-only. Every consumer
calls `parseBattleLog(raw, { localPlayerName })` and receives an
`Effect<BattleLog, UnmatchedBattleLogLineError>`.

## Goal

Replace the internal parser implementation with the npm package, behind a
thin adapter that preserves every existing function signature. No consumer
changes. No behavior change visible to callers.

## Non-goals

- Changing any consumer (loaders, mutations, CLI, Tauri UI, tests' call sites). (the Tauri UI has since moved to [ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture), which uses the npm parser directly).
- Adopting the npm AST shape in `@pokedojo/types` (deferred; the adapter maps
  to the existing `BattleLog` schema).
- Migrating `detect-archetype` to the npm AST (it consumes PokeDojo's
  `BattleLog`, which the adapter still produces).
- Removing `template-matcher.ts`'s locale bundles yet (dead-code cleanup is
  phase 7 of the ADR; the adapter uses npm's bundles internally but the old
  module stays until tests are migrated).

## Module: `packages/logic/src/game-log/npm-adapter.ts` (new)

The single file that knows the npm package exists. Everything else in
`game-log/` either delegates to it or is re-exported from it.

### Imports

```ts
import {
  detectPlayers as npmDetectPlayers,
  deriveGameSummary as npmDeriveGameSummary,
  parseBattleLog as npmParseBattleLog,
  type BattleLog as NpmBattleLog,
  type BlogLocale,
  type DetectedPlayers as NpmDetectedPlayers,
  type GameSummary as NpmGameSummary,
  type PlayerDetectionError,
  type UnmatchedBattleLogLineError,
} from "@dierkens.dev/ptcgl-battle-log-parser";

import { Either, Effect } from "effect";

import type {
  BattleLog,
  BattleLogAnalysis,
  DetectedPlayers,
  GameSummary,
  MainEntry,
  Phase,
  SubEntry,
  TemplateEvent,
} from "@pokedojo/types";
```

### AST mapping

npm's `Phase` is a discriminated union; PokeDojo's is a flat struct. The
mapping is total and lossless:

```ts
function mapPhase(npmPhase: NpmPhase): Phase {
  switch (npmPhase.kind) {
    case "Setup":
      return {
        battlePhase: "Setup",
        displayTurnNumber: null,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
    case "Checkup":
      return {
        battlePhase: "Checkup",
        displayTurnNumber: null,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
    case "Turn":
      return {
        battlePhase: npmPhase.side === "self" ? "Player" : "Opponent",
        displayTurnNumber: npmPhase.displayTurnNumber,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
  }
}
```

`TemplateEvent`, `SubEntry`, `MainEntry` are structurally identical between
the two packages (same field names, same types) — they pass through with a
plain object spread or explicit reconstruction to satisfy the PokeDojo types.

### Exported functions

#### `parseBattleLog`

```ts
export interface ParseBattleLogOptions {
  locale?: BlogLocale;
  localPlayerName?: string;
  matcher?: TemplateMatcher;
}

export const parseBattleLog = (
  raw: string,
  options?: ParseBattleLogOptions,
): Effect.Effect<BattleLog, UnmatchedBattleLogLineError> => {
  const result = npmParseBattleLog(raw, {
    locale: options?.locale,
    playerName: options?.localPlayerName,
    matcher: options?.matcher,
  });

  if (result.ok) {
    return Effect.succeed({ phases: result.value.phases.map(mapPhase) });
  }
  return Effect.fail(result.error);
};
```

- Option name translation: `localPlayerName` → `playerName`.
- Error passes through unchanged (npm's `UnmatchedBattleLogLineError` is
  structurally compatible with PokeDojo's — same `_tag`, same fields).

#### `detectPlayers`

```ts
export const detectPlayers = (
  parsed: BattleLog,
): Either.Either<DetectedPlayers, PlayerDetectionError> => {
  // Re-derive the npm AST from the PokeDojo BattleLog, or
  // accept the npm AST directly if called internally.
  const result = npmDetectPlayers(toNpmBattleLog(parsed));

  if (result.ok) {
    return Either.right({
      localPlayerName: result.value.playerName,
      opponentName: result.value.opponentName,
    });
  }
  return Either.left(result.error);
};
```

**Design note:** `detectPlayers` in the internal copy takes PokeDojo's
`BattleLog`. The npm version takes its own `BattleLog`. The adapter converts
PokeDojo's AST back to npm's shape (the inverse of `mapPhase`). This is
lossless because `battlePhase: "Player"` → `side: "self"`,
`battlePhase: "Opponent"` → `side: "opponent"`, and `displayTurnNumber` /
`playerName` are already present on PokeDojo's `Phase`.

#### `deriveGameSummary`

```ts
export const deriveGameSummary = (
  log: BattleLog,
  options: { localPlayerName: string },
): GameSummary =>
  npmDeriveGameSummary(toNpmBattleLog(log), {
    playerName: options.localPlayerName,
  });
```

Not fallible — passes through directly.

#### `analyzeBattleLog`

**Design decision:** `analyzeBattleLog` works entirely in npm-land. It calls
npm's `parseBattleLog` directly and operates on the npm AST throughout,
avoiding a lossy PokeDojo→npm→PokeDojo round-trip. This is strictly better
than composing the adapter's own `parseBattleLog` → `detectPlayers` →
`deriveGameSummary` because:
- npm's `Phase.playerName` is resolved at parse time against the source
  locale's bundle — no re-matching needed.
- The composed path would require `unmapPhase` to re-extract `playerName`
  from `plainTextPhaseTitle` via `extractPlayerNameFromTitle`, which can
  return `null` for custom-matcher parses.

The exported `detectPlayers` and `deriveGameSummary` still accept PokeDojo's
`BattleLog` for API compatibility and convert internally via `unmapBattleLog`.

```ts
export interface AnalyzeBattleLogOptions {
  locale?: BlogLocale;
  playerName?: string;
}

export type AnalyzeBattleLogError = PlayerDetectionError | UnmatchedBattleLogLineError;

export const analyzeBattleLog = (
  raw: string,
  options?: AnalyzeBattleLogOptions,
): Effect.Effect<BattleLogAnalysis, AnalyzeBattleLogError> =>
  Effect.gen(function* () {
    const locale = options?.locale ?? detectBattleLogLanguage(raw);
    const npmResult = npmParseBattleLog(raw, { locale, playerName: options?.playerName });
    if (!npmResult.ok) return yield* Effect.fail(npmResult.error);
    const npmParsed = npmResult.value;

    let playerName: string;
    let opponentName: null | string;

    if (options?.playerName !== undefined) {
      playerName = options.playerName;
      opponentName = deriveOpponentNameFromNpm(npmParsed);
    } else {
      const players = npmDetectPlayers(npmParsed);
      if (!players.ok) return yield* Effect.fail(players.error);
      playerName = players.value.playerName;
      opponentName = players.value.opponentName;
    }

    const summary = npmDeriveGameSummary(npmParsed, { playerName });

    return {
      archetype: null, // filled by detect-archetype downstream
      locale,
      opponentName,
      playerName,
      summary,
    };
  });
```

**Note:** The internal `analyzeBattleLog` currently includes `archetype` in
its return type. The npm package's `analyzeBattleLog` does not. The adapter
sets `archetype: null` and lets `refresh-game.ts` / `detect-archetype` fill
it in downstream, preserving the existing `BattleLogAnalysis` shape.

**Known degradation:** When a custom `matcher` is passed to `parseBattleLog`,
`extractPlayerNameFromTitle` may return `null` for turn-phase titles that none
of the 7 shipped locale bundles match. In that case, the npm `TurnPhase.playerName`
becomes `""` and `npmDetectPlayers` treats the turn as nameless. This affects
the exported `detectPlayers`/`deriveGameSummary` (which accept PokeDojo's `BattleLog`
and convert internally) but NOT `analyzeBattleLog` (which works in npm-land
and uses the original npm AST with parse-time-resolved names).

**Error class identity:** The adapter uses npm's `UnmatchedBattleLogLineError`
and `PlayerDetectionError` classes (plain `Error` subclasses with `_tag`)
rather than PokeDojo's `Data.TaggedError`/`S.TaggedError` equivalents. The
`_tag` values and field shapes are identical, so all `_tag`-based narrowing
works unchanged. `instanceof` against the legacy PokeDojo classes will no
longer match — no current consumer does this.

**Locale detector divergence:** `analyzeBattleLog` uses PokeDojo's
`detectBattleLogLanguage` (from `template-matcher.ts`) to pick the locale,
while npm's `parseBattleLog` has its own internal detector. These are
independent scoring heuristics that could theoretically diverge. This is
resolved in Phase 4 when PokeDojo's template bundles are removed.

### Re-exports

The adapter re-exports the following from their existing modules so that
`packages/logic/src/index.ts` can re-export from a single place:

- `detectBattleLogLanguage` from `template-matcher.ts` (unchanged)
- `blogTemplateBundles`, `blogTemplateMatchers`, `ALL_BLOG_LOCALES`,
  `BlogLocale` from `template-matcher.ts` (unchanged)
- `compileTemplate`, `createTemplateMatcher` from `template-matcher.ts`
  (unchanged)

These are pure functions with no Effect/Result coupling; they stay in
`template-matcher.ts` and are re-exported through the adapter or directly
from `index.ts`.

## Dependency changes

### `packages/logic/package.json`

```json
{
  "dependencies": {
    "@dierkens.dev/ptcgl-battle-log-parser": "^1.1.0",
    "@pokedojo/types": "workspace:*",
    "effect": "catalog:",
    "xstate": "^5.31.1"
  }
}
```

**Version pinning:** caret range (`^1.1.0`) is appropriate here because
the npm package uses changesets and its Tier-1 API is frozen by ADR-0002 in
that repo. PokeDojo's exact-pin convention applies to first-party packages;
third-party deps use caret. (This is the existing convention for `xstate`.)

## Migration phases

### Phase 1 — Adapter module (this spec)

1. Add `@dierkens.dev/ptcgl-battle-log-parser` to `packages/logic/package.json`.
2. Create `packages/logic/src/game-log/npm-adapter.ts` with the four exported
   functions above.
3. Re-export from `packages/logic/src/index.ts` — consumers see no change.
4. Write unit tests for the adapter: AST mapping (all four phase kinds),
   option-name translation, error pass-through.

### Phase 2 — Delegate internal modules

5. Replace `parse-battle-log.ts` body with a re-export from `npm-adapter.ts`.
6. Replace `detect-players.ts` body with a re-export from `npm-adapter.ts`.
7. Replace `summary.ts` body with a re-export from `npm-adapter.ts`.
8. Replace `analyze-battle-log.ts` body with a re-export from `npm-adapter.ts`.
9. Run existing tests — they should pass unchanged (same signatures, same
   behavior on English logs).

### Phase 3 — Tests + goldens

10. Add a test that runs the four fixture logs through both the old and new
    implementations and asserts deep equality (before deleting the old
    implementation).
11. Regenerate goldens from the npm package's output (the AST shape is
    identical after mapping; only the internal representation changed).
12. Update `parse-battle-log.test.ts` assertions if any depend on npm-specific
    error messages.

### Phase 4 — Cleanup ✅ (2026-10-11)

13. ~~Remove `template-matcher.ts`'s locale bundles~~ — **superseded:** the
    whole module was deleted instead, along with its 7 bundles and its
    `locale.test.ts` / `template-matcher.test.ts` suites (npm's own 53+22
    locale/matcher tests cover the same ground). The adapter re-exports
    npm's Tier-2 template API so `@pokedojo/logic` consumers keep working.
14. ~~Remove `Schema as S` imports from game-log modules~~ — moot: every
    module that imported them is deleted. `game-log/` now contains only
    `npm-adapter.ts`, `detect-archetype.ts`, and tests.
15. ~~Remove the old modules~~ — done. Additionally `refresh-game.ts` and
    all game-log tests were re-pointed at `npm-adapter.ts`.
16. Update `docs/INDEX.md` and `CONTEXT.md` to note the npm dependency.

## Risks

| Risk | Mitigation |
|---|---|
| npm's `detectPlayers` behaves differently on edge cases | Phase 3 step 10 — dual-run test before deleting old code |
| `analyzeBattleLog`'s `archetype: null` breaks a consumer | `refresh-game.ts` already handles `archetype: null` (it fills from `detect-archetype`) |
| Template bundle divergence (PokeDojo's were generated from a local install; npm's are hand-maintained) | Adapter uses npm's bundles; PokeDojo's become dead code in phase 4 |
| `feat/game-parser-v2` lands first | Adapter is ~150 lines, self-contained, trivial to delete |

## Open questions

- **`toNpmBattleLog` conversion:** The inverse mapping (PokeDojo → npm) is
  needed for `detectPlayers` and `deriveGameSummary`. It must reconstruct
  `side: "self" | "opponent"` from `battlePhase: "Player" | "Opponent"` and
  re-attach `playerName` from `displayTurnNumber` context. This is lossless
  but requires care with the `playerName` field on `TurnPhase`. — **TBD:
  confirm npm's `deriveGameSummary` only needs `playerName` at the top level
  (it does, per its options type), making the per-phase `playerName`
  reconstruction unnecessary for summary but required for `detectPlayers`.**
