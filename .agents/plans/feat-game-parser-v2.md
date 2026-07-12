# Game Parser v2 — Implementation Plan

> **Spec:** `docs/specs/2026-07-12-game-parser-v2.md`
> **Suggested branch:** `feat/game-parser-v2`
> **Convention:** every task ends with `pnpm --filter <pkg> test -- --run` (or narrower) + a semantic commit. All commits include `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`.

Legend for design tweaks discovered during Pass 2:
- **⚠️ NAMING:** `CardRef` is taken in `packages/types/src/pro-replay.ts` (requires `cardId`). New IR uses `GameCardRef` (optional `cardId`, populated by F2). All spec references to bare `CardRef` in `packages/logic/src/game/**` mean `GameCardRef`.

---

## Phase 0 — Land in-flight fixes on `main` and open worktree

### Task 0.1 — Committing the in-flight workshop fixes

**Behavior:** Split ~10 uncommitted files on `main` into semantic commits. Stash `CONTEXT.md` + the spec file first — those belong on the rewrite branch, not `main`.

**Preconditions:** cwd = repo root; `git branch --show-current` returns `main`.

**Exact sequence (run one command at a time, verify state between):**

```bash
# 0.1.a — Stash CONTEXT + spec so main only ships the code fixes
git stash push --include-untracked --message "context+spec for game-parser-v2 branch" -- \
  CONTEXT.md docs/specs/2026-07-12-game-parser-v2.md
git status --short
# Expected: no CONTEXT.md, no docs/specs/2026-07-12-game-parser-v2.md
# Expected: 10 modified code/lock files remain
```

```bash
# 0.1.b — Commit 1: pure bg-surface-raised styling fix
#   Files entirely about the class rename: ImportExportButtons.tsx + toolbelt.workshop._index.tsx
#   Files with mixed changes (use `git add -p` and pick ONLY the bg-surface hunks):
#     apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx   (4 hunks in the JSX)
#     apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx  (2 hunks in the JSX)
git add apps/web/app/features/workshop/ImportExportButtons.tsx \
        apps/web/app/routes/toolbelt.workshop._index.tsx \
        pnpm-lock.yaml
git add -p apps/web/app/routes/toolbelt.workshop.\$deckId._index.tsx
#   → accept all 4 `bg-surface` → `bg-surface-raised` hunks; SPLIT the load() hunk and REJECT it
git add -p apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx
#   → accept the 2 `bg-surface` → `bg-surface-raised` hunks; REJECT header/CopyButton/annotatedLog hunks
git status --short
# Expected staged: the 4 files above (partial for the two $deckId files)

git commit -m "fix(web): use valid bg-surface-raised class in workshop

The 'bg-surface' Tailwind class doesn't exist — the tokens in
packages/config/tailwind.config.ts define surface as { base, raised,
subdued, sunken } with no DEFAULT. Any bg-surface class compiles to
nothing, giving white inputs with white text in dark mode.

Also captures the pnpm lockfile update from installing idb-keyval
(already declared in apps/web/package.json but not installed).

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

```bash
# 0.1.c — Commit 2: concession parser
git add packages/logic/src/game-log/parsers/misc.ts \
        packages/logic/src/game-log/parsers/misc.test.ts
git diff --cached --stat
# Expected: 2 files, ~20 additions

pnpm --filter @pokedojo/logic test -- --run parsers/misc
# Expected: PASS (2 new concession tests green)

git commit -m "feat(logic): parse concessions as WIN/LOSE with conceded meta

PTCG Live emits '<loser> conceded. <winner> wins.' when a game ends
by concession. Previously only 'All Prize cards taken' / 'Opponent
took all of their Prize cards' matched WIN — so conceded games came
out as ties in the workshop.

Adds CONCEDE_RE + concede matcher, ordered after WIN_RE so prize-out
wins keep their existing shape. meta.conceded=true so the UI can
distinguish endings when we want to.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

```bash
# 0.1.d — Commit 3: auto-refresh stored summaries on deck load
git add -p apps/web/app/routes/toolbelt.workshop.\$deckId._index.tsx
#   → accept the load() re-derive block + the summariesEqual helper
git status --short
# Expected: nothing left staged with bg-surface diffs (already committed)

git commit -m "feat(web): auto-refresh stored game summaries on deck load

Re-derive game summaries from rawLog on the deck detail loader so
parser improvements (e.g. today's concession fix) apply to
previously-saved games without asking the user to re-import.

Uses Effect.orElseSucceed + Effect.ignoreLogged so a broken game
doesn't block the page. summariesEqual is a shallow-equal for the
GameSummary fields we display — only writes when something actually
changed.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

```bash
# 0.1.e — Commit 4: annotated log + Copy button
git add packages/logic/src/game-log/dispatcher.ts \
        packages/logic/src/game-log/parser.ts \
        packages/logic/src/game-log/types.ts \
        apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx
git status --short
# Expected: only these 4 files staged; nothing else modified in tree

pnpm --filter @pokedojo/logic test -- --run && \
  pnpm --filter @pokedojo/web typecheck
# Expected: PASS

git commit -m "feat(logic,web): emit annotated log and add Copy button on game page

Adds ParsedGameLog.annotatedLog — one line per source line, suffixed
with the matched entry kind + meta summary (or << UNPARSED). Built
from a lineNumber → entry disposition map threaded through
dispatchChunk (now also returns 'trace').

Workshop game page renders a 'Copy annotated log' button next to the
title so we can paste-into-agent for parser iteration. Includes DSL
context (raw + parse verdict) as we iterate on the grammar.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

```bash
# 0.1.f — Push and open PR
git push origin main   # or: gh pr create ... if you branch off first
# Expected: fast-forward push (or a small PR)
```

**Verification:** `git status` clean; `git log --oneline -5` shows the 4 semantic commits.

### Task 0.2 — Creating the `feat/game-parser-v2` worktree

**Behavior:** Fresh branch off updated `main`; unstash CONTEXT + spec into the new worktree; verify baseline is green.

```bash
# 0.2.a — Worktree
cd /Users/chris/Code/Personal/pokedojo.pro
git worktree add -b feat/game-parser-v2 ../pokedojo.pro-parser main

# 0.2.b — Move CONTEXT + spec to the new worktree via stash
# The stash from 0.1.a is repo-global; pop it in the new tree.
cd ../pokedojo.pro-parser
git stash pop
git status --short
# Expected: M CONTEXT.md, ?? docs/specs/2026-07-12-game-parser-v2.md

# 0.2.c — Baseline commit for the branch (CONTEXT + spec)
git add CONTEXT.md docs/specs/2026-07-12-game-parser-v2.md
git commit -m "docs(spec): game parser v2 — grammar-based Game IR

Adds the design spec and updates CONTEXT.md with new glossary terms
(Game IR, SavedGame, Move, Coverage, Parser fixture).

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"

# 0.2.d — Baseline verification
pnpm install
pnpm typecheck && pnpm --filter @pokedojo/logic test -- --run
# Expected: all green
```

### Task 0.3 — Seeding fixture logs from existing IndexedDB games

**Behavior:** Copy 3 games from the user's workshop into `packages/logic/src/game/__tests__/fixtures/*.log`. These become the fuel for every production task.

**Files (new):**
- `packages/logic/src/game/__tests__/fixtures/.gitkeep` (until logs land)
- `packages/logic/src/game/__tests__/fixtures/game-01.log`
- `packages/logic/src/game/__tests__/fixtures/game-02.log`
- `packages/logic/src/game/__tests__/fixtures/game-03.log`

**Sourcing:** Open the workshop in the dev server, use the "Export" button on each deck to pull the JSON, extract `rawLog` fields, paste each into a `game-NN.log` file. **Sanitize:** replace opponent handle with the pseudonym `opp01`, `opp02`, `opp03` for privacy. Keep `cdierkens` as-is (self).

```bash
mkdir -p packages/logic/src/game/__tests__/fixtures
# (User pastes files; agent commits)
git add packages/logic/src/game/__tests__/fixtures/
git commit -m "test(logic): seed parser corpus with 3 workshop games

Anonymized (opp01/02/03) raw PTCG Live logs. Fuel for the game/
parser productions; expected snapshots land alongside each production
as it's implemented.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Phase 1 — Types

### Task 1.1 — Renaming stored workshop record `Game` → `SavedGame`

**Files touched (12):**
- `packages/types/src/game.ts` → renamed to `packages/types/src/saved-game.ts`
- `packages/types/src/index.ts`
- `apps/web/app/features/workshop/ImportExportButtons.tsx`
- `apps/web/app/lib/indexeddb-workspace-store.ts`
- `apps/web/app/lib/indexeddb-workspace-store.test.ts`
- `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
- `packages/logic/src/workshop/in-memory-workspace-store.ts`
- `packages/logic/src/workshop/in-memory-workspace-store.test.ts`
- `packages/logic/src/workshop/workspace-store.ts`

#### Edit 1.1.1 — Rename file and update contents

```bash
git mv packages/types/src/game.ts packages/types/src/saved-game.ts
```

**File:** `packages/types/src/saved-game.ts`

old_str:
```
import { Schema as S } from "effect";

import { GameSummarySchema } from "./game-summary.js";

/**
 * A saved game log attached to a deck. `rawLog` is the pasted PTCG
 * Live text so we can re-parse deterministically if the parser
 * improves. `summary` is derived at save time as a fast rendering
 * shortcut.
 */

export const GameSchema = S.Struct({
  createdAt: S.Number,
  deckId: S.String,
  id: S.String,
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
});

export type Game = S.Schema.Type<typeof GameSchema>;
```

new_str:
```
import { Schema as S } from "effect";

import { GameSummarySchema } from "./game-summary.js";

/**
 * A saved game log attached to a deck. `rawLog` is the pasted PTCG
 * Live text so we can re-parse deterministically if the parser
 * improves. `summary` is derived at save time as a fast rendering
 * shortcut.
 *
 * NOTE: this is the *stored* record. The parsed in-memory IR is
 * `Game` from `./game/game.js` — different shape, different concern.
 */

export const SavedGameSchema = S.Struct({
  createdAt: S.Number,
  deckId: S.String,
  id: S.String,
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
});

export type SavedGame = S.Schema.Type<typeof SavedGameSchema>;
```

#### Edit 1.1.2 — `packages/types/src/index.ts`: swap the Game export

old_str:
```
export { GameSchema } from "./game.js";
export type { Game } from "./game.js";
```

new_str:
```
export { SavedGameSchema } from "./saved-game.js";
export type { SavedGame } from "./saved-game.js";
```

#### Edits 1.1.3–1.1.11 — Rename `Game` → `SavedGame` in all importers

Same shape everywhere. For each file below, replace:

- `import type { … Game … } from "@pokedojo/types"` → replace `Game` with `SavedGame`
- `import { … GameSchema … } from "@pokedojo/types"` → replace `GameSchema` with `SavedGameSchema`
- All usages of the type `Game` in signatures → `SavedGame`
- All usages of `GameSchema` in schema decodes → `SavedGameSchema`

Files (mechanical `sed` acceptable):
- `apps/web/app/features/workshop/ImportExportButtons.tsx`
- `apps/web/app/lib/indexeddb-workspace-store.ts`
- `apps/web/app/lib/indexeddb-workspace-store.test.ts`
- `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
- `packages/logic/src/workshop/in-memory-workspace-store.ts`
- `packages/logic/src/workshop/in-memory-workspace-store.test.ts`
- `packages/logic/src/workshop/workspace-store.ts`

**Mechanical script (verify after with grep):**
```bash
for f in \
  apps/web/app/features/workshop/ImportExportButtons.tsx \
  apps/web/app/lib/indexeddb-workspace-store.ts \
  apps/web/app/lib/indexeddb-workspace-store.test.ts \
  apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx \
  apps/web/app/routes/toolbelt.workshop.\$deckId._index.tsx \
  packages/logic/src/workshop/in-memory-workspace-store.ts \
  packages/logic/src/workshop/in-memory-workspace-store.test.ts \
  packages/logic/src/workshop/workspace-store.ts; do
    # Order matters: Schema before bare name to avoid double-rename
    perl -i -pe 's/\bGameSchema\b/SavedGameSchema/g; s/\bGame\b/SavedGame/g' "$f"
done

# Guard: no stray `Game` from this rename should remain in workshop code
grep -nR '\bGame\b' apps/web/app/features/workshop apps/web/app/lib/indexeddb-workspace-store.ts \
  packages/logic/src/workshop \
  | grep -v SavedGame | grep -v GameSummary | grep -v GameLogEntry
# Expected: empty (or only legitimate hits like GameSummary/GameLogEntry that stay)
```

**⚠️ Caution:** the perl replace will also hit `Game` inside comments and inside type union imports like `Game, GameLogEntry`. Both are OK — `SavedGame, GameLogEntry` is what we want.

**Verification:**
```bash
pnpm typecheck
# Expected: PASS
```

**Commit:**
```bash
git add -A
git commit -m "refactor(types): rename stored workshop record Game → SavedGame

Frees the name 'Game' for the parsed IR landing in the next commits.
Type-only rename; no runtime behavior change.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

### Task 1.2 — Adding IR primitives (`Span`, `Side`, `PlayerRef`, `GameCardRef`)

**File (new):** `packages/types/src/game/primitives.ts`

new_str (complete file):
```
import { Schema as S } from "effect";

/** Which player took the action / owns the object. */
export const SideSchema = S.Literal("self", "opponent");
export type Side = S.Schema.Type<typeof SideSchema>;

/** 1-based inclusive source-line range. */
export const SpanSchema = S.Struct({
  endLine: S.Number,
  startLine: S.Number,
});
export type Span = S.Schema.Type<typeof SpanSchema>;

/** A player handle as it appears in the log. */
export const PlayerRefSchema = S.Struct({
  handle: S.String,
});
export type PlayerRef = S.Schema.Type<typeof PlayerRefSchema>;

/**
 * Card reference used by the game parser. `cardId` is left blank in
 * F1 and populated by a downstream card-resolution service in F2.
 *
 * NOTE: intentionally NOT `CardRef` — that name is taken by
 * `./pro-replay.ts` where `cardId` is required.
 */
export const GameCardRefSchema = S.Struct({
  cardId: S.optional(S.String),
  name: S.String,
});
export type GameCardRef = S.Schema.Type<typeof GameCardRefSchema>;
```

**Verification:**
```bash
pnpm --filter @pokedojo/types typecheck
# Expected: PASS
```

**Commit:** `feat(types): add game IR primitives (Span, Side, PlayerRef, GameCardRef)`

### Task 1.3 — Adding `Effect` schema

**File (new):** `packages/types/src/game/effect.ts`

new_str (complete file):
```
import { Schema as S } from "effect";

import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const EFFECT_KINDS = [
  "DRAW",
  "REVEAL",
  "SHUFFLE",
  "DISCARD_FROM_HAND",
  "DISCARD_FROM_POKEMON",
  "PUT_ON_TOP",
  "PUT_ON_BOTTOM",
  "RECOVER_TO_HAND",
  "ADD_TO_HAND",
  "SEARCH_DECK",
  "MENU_CHOICE",
  "ITEM_ACTIVATED",
  "TOOL_ACTIVATED",
] as const;

export const EffectKindSchema = S.Literal(...EFFECT_KINDS);
export type EffectKind = S.Schema.Type<typeof EffectKindSchema>;

/**
 * Sub-action triggered by an Action (draw from Professor's Research,
 * shuffle after search, reveal from Iono, etc.). Effects are nested
 * under their triggering Action — they never appear at the top level.
 *
 * `meta` is intentionally an open Record here; per-kind refinement
 * happens at production sites where we know which fields make sense.
 * We can tighten this to a discriminated union once the corpus tells
 * us the shape is stable.
 */
export const GameEffectSchema = S.Struct({
  actor: SideSchema,
  cards: S.optional(S.Array(GameCardRefSchema)),
  count: S.optional(S.Number),
  kind: EffectKindSchema,
  raw: S.String,
  span: SpanSchema,
});
export type GameEffect = S.Schema.Type<typeof GameEffectSchema>;
```

**Verification:** `pnpm --filter @pokedojo/types typecheck`
**Commit:** `feat(types): add GameEffect schema (13 EffectKind variants)`

### Task 1.4 — Adding `Action` and `Event` schemas

**File (new):** `packages/types/src/game/action.ts`

new_str (complete file):
```
import { Schema as S } from "effect";

import { GameEffectSchema } from "./effect.js";
import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const ACTION_KINDS = [
  "PLAY_ITEM",
  "PLAY_SUPPORTER",
  "PLAY_STADIUM",
  "PLAY_TOOL",
  "PLAY_POKEMON",
  "EVOLVE",
  "ATTACH_ENERGY",
  "RETREAT",
  "ATTACK",
  "USE_ABILITY",
  "SWITCH_ACTIVE",
  "PROMOTE",
  "TAKE_PRIZE",
  "PASS",
  "CONCEDE",
  "UNKNOWN",
] as const;

export const ActionKindSchema = S.Literal(...ACTION_KINDS);
export type ActionKind = S.Schema.Type<typeof ActionKindSchema>;

export const GameActionSchema = S.Struct({
  actor: SideSchema,
  card: S.optional(GameCardRefSchema),
  context: S.optional(S.Array(S.String)),
  effects: S.Array(GameEffectSchema),
  kind: ActionKindSchema,
  raw: S.String,
  span: SpanSchema,
  type: S.Literal("action"),
});
export type GameAction = S.Schema.Type<typeof GameActionSchema>;
```

**File (new):** `packages/types/src/game/event.ts`

new_str (complete file):
```
import { Schema as S } from "effect";

import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const EVENT_KINDS = [
  "KNOCK_OUT",
  "DRAW_FOR_TURN",
  "COIN_FLIP",
  "MULLIGAN",
  "DECK_OUT",
  "BENCH_OUT",
  "SPECIAL_CONDITION_CHECK",
  "DAMAGE",
  "WIN",
  "LOSE",
] as const;

export const EventKindSchema = S.Literal(...EVENT_KINDS);
export type EventKind = S.Schema.Type<typeof EventKindSchema>;

export const GameEventSchema = S.Struct({
  actor: SideSchema,
  amount: S.optional(S.Number),
  card: S.optional(GameCardRefSchema),
  kind: EventKindSchema,
  raw: S.String,
  span: SpanSchema,
  type: S.Literal("event"),
});
export type GameEvent = S.Schema.Type<typeof GameEventSchema>;
```

**⚠️ NAMING CLASH:** `GameActionSchema`, `GameEventSchema` already exist in `packages/types/src/game-action.ts` (LLM-extraction taxonomy). To avoid collision at the barrel export, DO NOT export these from `packages/types/src/index.ts` by their bare names. Export them namespaced:

**Edit 1.4.3 — `packages/types/src/index.ts`: add namespaced re-export block**

Append at end of file (before or after existing exports, either works):

```
export * as GameIR from "./game/index.js";
```

Then downstream code imports as `GameIR.GameActionSchema`, `GameIR.GameEventSchema`, `GameIR.Game`, etc. Clean separation, no collision.

Also need a barrel file:

**File (new):** `packages/types/src/game/index.ts`

new_str:
```
export * from "./primitives.js";
export * from "./effect.js";
export * from "./action.js";
export * from "./event.js";
export * from "./move.js";
export * from "./turn.js";
export * from "./setup.js";
export * from "./outcome.js";
export * from "./coverage.js";
export * from "./game.js";
```

(Barrel targets files created in the next task.)

**Verification:** deferred to end of Phase 1 (barrel needs Task 1.5 files).
**Commit:** `feat(types): add GameAction and GameEvent schemas for IR`

### Task 1.5 — Adding `Move`, `Turn`, `Setup`, `Outcome`, `Coverage`, `Game` schemas

**File (new):** `packages/types/src/game/move.ts`

```
import { Schema as S } from "effect";

import { GameActionSchema } from "./action.js";
import { GameEventSchema } from "./event.js";

export const MoveSchema = S.Union(GameActionSchema, GameEventSchema);
export type Move = S.Schema.Type<typeof MoveSchema>;
```

**File (new):** `packages/types/src/game/turn.ts`

```
import { Schema as S } from "effect";

import { MoveSchema } from "./move.js";
import { SideSchema, SpanSchema } from "./primitives.js";

export const TurnSchema = S.Struct({
  actor: SideSchema,
  end: S.NullOr(
    S.Struct({
      kind: S.Literal("TURN_END", "GAME_END"),
      span: SpanSchema,
    }),
  ),
  moves: S.Array(MoveSchema),
  span: SpanSchema,
  turnNumber: S.Number,
});
export type Turn = S.Schema.Type<typeof TurnSchema>;
```

**File (new):** `packages/types/src/game/setup.ts`

```
import { Schema as S } from "effect";

import { GameCardRefSchema, SpanSchema } from "./primitives.js";

const SideSetupSchema = S.Struct({
  initialActive: GameCardRefSchema,
  initialBench: S.Array(GameCardRefSchema),
  mulligans: S.Number,
  openingHand: S.NullOr(S.Array(GameCardRefSchema)),
});

export const SetupSchema = S.Struct({
  opponent: SideSetupSchema,
  self: SideSetupSchema,
  span: SpanSchema,
});
export type Setup = S.Schema.Type<typeof SetupSchema>;
```

**File (new):** `packages/types/src/game/outcome.ts`

```
import { Schema as S } from "effect";

import { SideSchema, SpanSchema } from "./primitives.js";

export const OutcomeSchema = S.Struct({
  endedAtTurn: S.NullOr(S.Number),
  reason: S.NullOr(
    S.Literal("concede", "prize-out", "deck-out", "bench-out"),
  ),
  span: S.NullOr(SpanSchema),
  winner: S.NullOr(SideSchema),
});
export type Outcome = S.Schema.Type<typeof OutcomeSchema>;
```

**File (new):** `packages/types/src/game/coverage.ts`

```
import { Schema as S } from "effect";

export const CoverageSchema = S.Struct({
  ratio: S.Number,
  recognizedLines: S.Number,
  totalLines: S.Number,
  unknownNodes: S.Number,
});
export type Coverage = S.Schema.Type<typeof CoverageSchema>;
```

**File (new):** `packages/types/src/game/game.ts`

```
import { Schema as S } from "effect";

import { CoverageSchema } from "./coverage.js";
import { OutcomeSchema } from "./outcome.js";
import { GameCardRefSchema, PlayerRefSchema, SideSchema } from "./primitives.js";
import { SetupSchema } from "./setup.js";
import { TurnSchema } from "./turn.js";

/**
 * Parsed in-memory representation of a PTCG Live game log.
 *
 * Produced by `packages/logic/src/game/parser.parseGame`. This is the
 * IR consumed by workshop UI, feedback tooling, and (F2) the
 * board-state evaluator. It is NOT the stored workshop record — that
 * is `SavedGame` from `../saved-game.js`.
 */
export const GameSchema = S.Struct({
  boardTimeline: S.optional(S.Array(S.Unknown)),
  coinFlip: S.Struct({
    call: S.Literal("heads", "tails"),
    caller: SideSchema,
    winner: SideSchema,
  }),
  coverage: CoverageSchema,
  outcome: OutcomeSchema,
  perspective: SideSchema,
  players: S.Struct({
    opponent: PlayerRefSchema,
    self: PlayerRefSchema,
  }),
  setup: SetupSchema,
  source: S.String,
  turnOrder: S.Struct({ first: SideSchema }),
  turns: S.Array(TurnSchema),
});
export type Game = S.Schema.Type<typeof GameSchema>;
```

**Verification:**
```bash
pnpm --filter @pokedojo/types typecheck
# Expected: PASS
```

**Commit:** `feat(types): add Game IR schemas (Move, Turn, Setup, Outcome, Coverage, Game)`

### Task 1.6 — Barrel + docs

Barrel already created in 1.4. Sanity-check exports:

```bash
node -e "import('./packages/types/dist/index.js').then(m => console.log(Object.keys(m.GameIR).sort()))"
# Expected: includes GameSchema, TurnSchema, MoveSchema, SetupSchema, ... (may need `pnpm --filter @pokedojo/types build` first)
```

**No commit required if empty diff.**

---

## Phase 2 — Parser scaffolding

### Task 2.1 — Token types

**File (new):** `packages/logic/src/game/tokens.ts`

```
/**
 * Result of the lexer: one Token per non-blank source line, with
 * position for source spans and a coarse kind for the parser to
 * dispatch on.
 */

export type TokenKind =
  | "blank"
  | "bullet"
  | "decoration"
  | "primary"
  | "setup-header"
  | "sub"
  | "turn-header";

export interface Token {
  readonly indent: number;      // leading spaces, before text
  readonly kind: TokenKind;
  readonly lineNumber: number;  // 1-based
  readonly raw: string;         // verbatim source line (no trailing \n)
  readonly text: string;        // trimmed content, empty for blank
}
```

**Commit:** `feat(logic): add game parser Token types`

### Task 2.2 — Lexer

**File (new):** `packages/logic/src/game/lexer.ts`

Behavior mirrors the classification in `packages/logic/src/game-log/tokenizer.ts` but returns the new `Token[]` shape (rather than the entry-oriented tokens the old code emitted). Rules:
- Blank line → `kind: "blank"`
- Trimmed line starts with `•` or `- ` → `kind: "bullet"`, `indent` = leading spaces
- Indent ≥ 2 spaces and previous non-blank was primary/bullet/sub → `kind: "sub"`
- Line matches `/^Setup$/` → `kind: "setup-header"`
- Line matches `/^\S+'s Turn$/` → `kind: "turn-header"`
- `isDecoration(text)` (port from `packages/logic/src/game-log/parser.ts:isDecoration`) → `kind: "decoration"`
- Otherwise → `kind: "primary"`

**File (new):** `packages/logic/src/game/lexer.test.ts`

Snapshot-style: each fixture from Phase 0 → lex → assert kind counts (`primary`, `sub`, `bullet`, `turn-header`, `setup-header`, `decoration`, `blank` totals) match a small inline expectation.

**Verification:**
```bash
pnpm --filter @pokedojo/logic test -- --run lexer
# Expected: PASS with 3 fixture-driven test cases
```

**Commit:** `feat(logic): implement game log lexer`

### Task 2.3 — Combinator helpers

**File (new):** `packages/logic/src/game/combinators.ts`

Cursor-based, ~150 LOC. Exports:

```
export interface Cursor {
  readonly index: number;
  readonly tokens: readonly Token[];
}

export type Result<A> =
  | { ok: false; error: ParseError; cursor: Cursor }
  | { ok: true; value: A; cursor: Cursor };

export type Parser<A> = (cursor: Cursor) => Result<A>;

// Peek current token without advancing
export const peek: Parser<Token | null>;

// Match if predicate is true; advance
export const satisfy: (pred: (t: Token) => boolean, label: string) => Parser<Token>;

// Match a specific TokenKind
export const kind: (k: TokenKind) => Parser<Token>;

// Sequence: run all parsers, collect results in a tuple
export const seq: <A extends readonly unknown[]>(
  ...parsers: { [K in keyof A]: Parser<A[K]> }
) => Parser<A>;

// Try each parser; return first success. All-fail returns the deepest failure.
export const choice: <A>(...parsers: readonly Parser<A>[]) => Parser<A>;

// Optional: never fails; returns null on no-match
export const optional: <A>(p: Parser<A>) => Parser<A | null>;

// Zero-or-more; stops when p fails without advancing cursor
export const many: <A>(p: Parser<A>) => Parser<readonly A[]>;

// Fail if p doesn't match; useful for structural landmarks
export const expect: <A>(p: Parser<A>, reason: string) => Parser<A>;

// Wrap: attach a Span to the returned value based on first/last consumed token
export const withSpan: <A>(
  p: Parser<A>,
  build: (value: A, span: Span) => A,
) => Parser<A>;

// Convert Result → Effect for the top-level parseGame entry
export const runParser: <A>(p: Parser<A>, tokens: readonly Token[]) => Effect.Effect<A, ParseError>;
```

**File (new):** `packages/logic/src/game/combinators.test.ts`

Small unit suite: `choice` short-circuits, `optional` doesn't advance on fail, `many` bounds correctly, `withSpan` yields correct start/end lines.

**Verification:**
```bash
pnpm --filter @pokedojo/logic test -- --run combinators
# Expected: PASS
```

**Commit:** `feat(logic): add parser combinators (seq, choice, optional, many, withSpan)`

### Task 2.4 — `ParseError` + top-level `parseGame` skeleton

**File (new):** `packages/logic/src/game/errors.ts`

```
import { Data } from "effect";

import type { Span } from "@pokedojo/types";

export class ParseError extends Data.TaggedError("ParseError")<{
  readonly reason: string;
  readonly span?: Span;
}> {}
```

**File (new):** `packages/logic/src/game/parser.ts`

```
import { Effect } from "effect";

import type { Game } from "@pokedojo/types";

import { lex } from "./lexer.js";
import { ParseError } from "./errors.js";

/**
 * Top-level entry point. Lex → parse → return a fully-typed Game IR.
 *
 * F1 skeleton: returns a stub Game for non-empty input; empty input
 * fails with ParseError. Productions land in Phase 3.
 */
export function parseGame(source: string): Effect.Effect<Game, ParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new ParseError({ reason: "empty log" }));
    }
    const _tokens = lex(source);
    return {
      boardTimeline: undefined,
      coinFlip: { call: "heads", caller: "self", winner: "self" },
      coverage: { ratio: 0, recognizedLines: 0, totalLines: _tokens.length, unknownNodes: 0 },
      outcome: { endedAtTurn: null, reason: null, span: null, winner: null },
      perspective: "self",
      players: { opponent: { handle: "unknown" }, self: { handle: "cdierkens" } },
      setup: {
        opponent: { initialActive: { name: "?" }, initialBench: [], mulligans: 0, openingHand: null },
        self: { initialActive: { name: "?" }, initialBench: [], mulligans: 0, openingHand: null },
        span: { endLine: 1, startLine: 1 },
      },
      source,
      turnOrder: { first: "self" },
      turns: [],
    };
  });
}
```

**File (new):** `packages/logic/src/game/parser.test.ts`

```
import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { parseGame } from "./parser.js";

describe("parseGame skeleton", () => {
  it("fails on empty input", async () => {
    const result = await Effect.runPromiseExit(parseGame(""));
    expect(Exit.isFailure(result)).toBe(true);
  });

  it("returns a stub Game for non-empty input", async () => {
    const game = await Effect.runPromise(parseGame("Setup\n"));
    expect(game.source).toBe("Setup\n");
    expect(game.turns).toEqual([]);
  });
});
```

**Verification:**
```bash
pnpm --filter @pokedojo/logic test -- --run game/parser
pnpm typecheck
# Expected: PASS
```

**Commit:** `feat(logic): add parseGame skeleton with ParseError and top-level Effect entry`

---

## Phase 3 — Productions (task cards, not exact edits)

**Execution model:** each 3.x task runs as its own `test-driven-development` cycle:

1. Pick a fixture line variant not yet covered
2. Add a failing production-level unit test in `packages/logic/src/game/productions/<file>.test.ts` asserting the expected `Action | Event | Effect` for that input
3. Write the production (typed parser using combinators) in `productions/<file>.ts`
4. Register it in the dispatch table (`productions/index.ts` — created in 3.17)
5. Green the test
6. Run the full fixture suite (from 4.4 onwards) to verify no regressions
7. Commit

**Reference materials for each production:**
- Old regex patterns: `packages/logic/src/game-log/parsers/<matching-file>.ts`
- Real log lines: `packages/logic/src/game/__tests__/fixtures/*.log`
- Type target: `GameAction` / `GameEvent` / `GameEffect` from `@pokedojo/types` (namespaced as `GameIR.*`)

**Task cards** (one line per production module — file targets in the spec):

| # | Kind category | Old regex source | Target file |
|---|---|---|---|
| 3.1 | Setup | `parsers/setup.ts` | `productions/setup.ts` |
| 3.2 | Turn/Statement | `parser.ts` chunk logic | `productions/turns.ts` |
| 3.3 | Effect: draws | `parsers/draws.ts` | `productions/effects/draws.ts` |
| 3.4 | Effect: deck | `parsers/shuffle.ts`, `parsers/deck.ts` | `productions/effects/deck.ts` |
| 3.5 | Effect: hand | `parsers/hand.ts`, `parsers/search.ts` | `productions/effects/hand.ts` |
| 3.6 | Effect: pokemon | `parsers/pokemon.ts` | `productions/effects/pokemon.ts` |
| 3.7 | Effect: menu | `parsers/misc.ts` (menuChoice) | `productions/effects/menu.ts` |
| 3.8 | Action: plays | `parsers/plays.ts`, `parsers/energy.ts` | `productions/actions/plays.ts` |
| 3.9 | Action: combat | `parsers/attack.ts`, `parsers/ability.ts`, `parsers/retreat.ts` | `productions/actions/combat.ts` |
| 3.10 | Action: transitions | `parsers/switch.ts` | `productions/actions/transitions.ts` |
| 3.11 | Action: prizes | `parsers/prize.ts` | `productions/actions/prizes.ts` |
| 3.12 | Action: lifecycle | `parsers/misc.ts` (pass, concede) | `productions/actions/lifecycle.ts` |
| 3.13 | Event: outcomes | `parsers/misc.ts` (WIN/LOSE), new for DECK_OUT/BENCH_OUT | `productions/events/outcomes.ts` |
| 3.14 | Event: knockouts | `parsers/knockout.ts`, `parsers/damage.ts` | `productions/events/knockouts.ts` |
| 3.15 | Event: setup-events | `parsers/coin.ts`, `parsers/mulligan.ts`, `parsers/draw.ts` | `productions/events/setup-events.ts` |
| 3.16 | Event: checkup | `parsers/checkup.ts` | `productions/events/checkup.ts` |
| 3.17 | Dispatch table | new: `productions/index.ts` | wires everything |

**Contract for every production:** input is a `Parser<Action>` / `Parser<Event>` / `Parser<Effect>`. Failure returns cursor unchanged (so `choice` can try alternatives). Success advances cursor past all consumed tokens and returns a fully-typed IR node with a `span` computed via `withSpan`.

**Unknown-tolerant fallback (Task 3.17):** if no Action/Event parser claims a `primary` token, dispatch emits an `UnknownMove`:
```ts
{
  actor: /* inherited from turn */,
  context: [/* production stack */],
  effects: [],
  kind: "UNKNOWN",
  raw: token.raw,
  span: { startLine: token.lineNumber, endLine: token.lineNumber },
  type: "action",
}
```

Similarly for `UnknownEffect` under an Action.

**Progress tracking:** each 3.x task commits with `feat(logic): implement <category> production for game parser`. Skip separate PRs — this is one branch.

---

## Phase 4 — Post-passes

### Task 4.1 — Deriving `Outcome` from Events

**File (new):** `packages/logic/src/game/outcome.ts`

```
import type { Game, Outcome, Turn } from "@pokedojo/types";

/**
 * Post-pass: walk turns for a terminating Event (WIN/LOSE, DECK_OUT,
 * BENCH_OUT) or lifecycle Action (CONCEDE) and derive the Outcome.
 * Ambiguity (both players win?) → winner null, reason null.
 */
export function deriveOutcome(
  turns: readonly Turn[],
  perspective: Game["perspective"],
): Outcome {
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    for (const move of turn.moves) {
      if (move.type === "action" && move.kind === "CONCEDE") {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "concede",
          span: move.span,
          winner: move.actor === perspective ? oppositeOf(perspective) : perspective,
        };
      }
      if (move.type === "event" && (move.kind === "WIN" || move.kind === "LOSE")) {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "prize-out",
          span: move.span,
          winner: move.kind === "WIN" ? "self" : "opponent",
        };
      }
      if (move.type === "event" && move.kind === "DECK_OUT") {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "deck-out",
          span: move.span,
          winner: move.actor === "self" ? "opponent" : "self",
        };
      }
      if (move.type === "event" && move.kind === "BENCH_OUT") {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "bench-out",
          span: move.span,
          winner: move.actor === "self" ? "opponent" : "self",
        };
      }
    }
  }
  return { endedAtTurn: null, reason: null, span: null, winner: null };
}

function oppositeOf(side: "self" | "opponent"): "self" | "opponent" {
  return side === "self" ? "opponent" : "self";
}
```

**File (new):** `packages/logic/src/game/outcome.test.ts` — 6 cases (each winning path + tie).

**Commit:** `feat(logic): derive Game outcome from moves`

### Task 4.2 — Computing `Coverage` from source + tree

**File (new):** `packages/logic/src/game/coverage.ts`

```
import type { Coverage, Game, Turn } from "@pokedojo/types";

export function computeCoverage(source: string, turns: readonly Turn[]): Coverage {
  const lines = source.split("\n");
  const totalLines = lines.filter((l) => l.trim().length > 0 && !isDecoration(l.trim())).length;

  let recognizedLines = 0;
  let unknownNodes = 0;
  for (const turn of turns) {
    for (const move of turn.moves) {
      const span = move.span;
      const width = span.endLine - span.startLine + 1;
      if (move.type === "action" && move.kind === "UNKNOWN") {
        unknownNodes += 1;
      } else {
        recognizedLines += width;
      }
      if (move.type === "action") {
        for (const eff of move.effects) {
          const effWidth = eff.span.endLine - eff.span.startLine + 1;
          recognizedLines += effWidth;
        }
      }
    }
  }
  return {
    ratio: totalLines === 0 ? 1 : Math.min(1, recognizedLines / totalLines),
    recognizedLines,
    totalLines,
    unknownNodes,
  };
}

// Port from packages/logic/src/game-log/parser.ts
function isDecoration(text: string): boolean {
  return (
    text === "Setup" ||
    /^\S+'s Turn$/.test(text) ||
    text === "Pokémon Checkup" ||
    text === "Damage breakdown:" ||
    /^\S+ went first\.$/.test(text) ||
    /^\d+ drawn cards\.$/.test(text) ||
    /to become the Active Pokémon\.$/.test(text)
  );
}
```

**File (new):** `packages/logic/src/game/coverage.test.ts` — cases: empty log, all recognized, one unknown, decoration excluded.

**Commit:** `feat(logic): compute parser coverage as first-class Game field`

### Task 4.3 — Rewriting `deriveGameSummary(game: Game): GameSummary`

**Files:**
- `packages/logic/src/game/summary.ts` (new)
- `packages/logic/src/game/summary.test.ts` (new)

**Contract:** input is a `Game` IR; output is the existing `GameSummary` shape (unchanged so consumers keep working).

new_str (`packages/logic/src/game/summary.ts`):
```
import type { Game, GameSummary } from "@pokedojo/types";

export function deriveGameSummary(game: Game): GameSummary {
  let selfPrizes = 0;
  let oppPrizes = 0;
  let selfKOs = 0;
  let oppKOs = 0;
  let totalEntries = 0;

  for (const turn of game.turns) {
    for (const move of turn.moves) {
      totalEntries += 1;
      if (move.type === "action" && move.kind === "TAKE_PRIZE") {
        if (move.actor === "self") selfPrizes += 1;
        else oppPrizes += 1;
      }
      if (move.type === "event" && move.kind === "KNOCK_OUT") {
        // A knockout of my active means my opponent scored the KO
        if (move.actor === "self") oppKOs += 1;
        else selfKOs += 1;
      }
    }
  }

  return {
    knockoutsByPlayer: { opponent: oppKOs, self: selfKOs },
    prizesByPlayer: { opponent: oppPrizes, self: selfPrizes },
    totalEntries,
    turnCount: game.turns.length,
    winner: game.outcome.winner,
  };
}
```

**⚠️ Verify GameSummary fields before writing** — read `packages/types/src/game-summary.ts` and adjust field names if they don't match. If new fields exist (e.g. `entriesByKind`), add computation.

**Tests:** two fixture-derived cases — a WIN and a LOSE — assert winner + prize counts.

**Commit:** `feat(logic): rewrite deriveGameSummary against Game IR`

### Task 4.4 — Full-fixture snapshot suite

**File (new):** `packages/logic/src/game/__tests__/parser.test.ts`

```
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { parseGame } from "../parser.js";

const fixturesDir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const logs = readdirSync(fixturesDir).filter((f) => f.endsWith(".log"));

describe("parseGame fixture corpus", () => {
  for (const fixture of logs) {
    it(fixture, async () => {
      const source = readFileSync(join(fixturesDir, fixture), "utf8");
      const game = await Effect.runPromise(parseGame(source));
      // Snapshot the shape (deterministic modulo source)
      expect(game).toMatchSnapshot();
    });
  }
});
```

Snapshots land in `packages/logic/src/game/__tests__/__snapshots__/parser.test.ts.snap` on first run (with `-u`).

**Verification:**
```bash
pnpm --filter @pokedojo/logic test -- --run --update-snapshot game/__tests__/parser
# Review the snapshots. Coverage ≥ 95% per fixture is the acceptance bar.
pnpm --filter @pokedojo/logic test -- --run game/__tests__/parser
# Expected: PASS on second run (no snapshot drift)
```

**Commit:** `test(logic): add fixture-driven snapshot suite for parseGame`

---

## Phase 5 — Consumers

### Task 5.1 — Annotated-log renderer against `Game` IR

**File (new):** `packages/logic/src/game/annotate.ts`

Design: reuse the disposition-map approach from Phase 0's annotated log, but source line kinds from the `Game` IR (every node has a `span`, so a `Map<lineNumber, Move>` falls out naturally).

Format from spec:
```
  47 | Kingofslowbros conceded. cdierkens wins.    << UNKNOWN
       └─ context: Turn → Statement
       └─ expected: primary (Action or Event) or turn-end
```

**File (new):** `packages/logic/src/game/annotate.test.ts` — one fixture, one known-unknown line, assert output contains the enriched suffix.

**Commit:** `feat(logic): render annotated log with context-stack diagnostics`

### Task 5.2 — Migrating workshop deck-page loader

**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

**Nature of edit:** the `load()` function currently calls `parseGameLog` + `deriveGameSummary` (old signatures). After Task 1.1 imports are already updated to `SavedGame`. This task swaps parser + summary imports and adds sort-by-coverage.

Concrete edits:

#### Edit 5.2.1 — Swap imports

old_str:
```
import { parseGameLog } from "@pokedojo/logic/src/game-log/parser";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
```

new_str:
```
import { parseGame } from "@pokedojo/logic/src/game/parser";
import { deriveGameSummary } from "@pokedojo/logic/src/game/summary";
```

#### Edit 5.2.2 — Swap the call in `load()`

old_str:
```
            const parsed = yield* parseGameLog(game.rawLog, "cdierkens").pipe(
              Effect.orElseSucceed(() => null),
            );
            if (parsed === null) return game;
            const nextSummary = deriveGameSummary(parsed);
```

new_str:
```
            const parsed = yield* parseGame(game.rawLog).pipe(
              Effect.orElseSucceed(() => null),
            );
            if (parsed === null) return game;
            const nextSummary = deriveGameSummary(parsed);
```

*(`deriveGameSummary` now takes `Game` instead of `ParsedGameLog` — the call site is identical because both are the sole positional arg.)*

#### Edit 5.2.3 — Sort by worst coverage first

Add after the `refreshed` computation in `load()`, before the return:

```ts
const sortedByCoverage = [...refreshed].sort(
  (a, b) => coverageRatioFor(a) - coverageRatioFor(b),
);
```

Add helper at file scope:
```ts
function coverageRatioFor(_g: SavedGame): number {
  // TODO: SavedGame.summary doesn't include coverage yet — pipe it through
  // in a follow-up. For now, return 1 so ordering is stable.
  return 1;
}
```

**⚠️ FOLLOW-UP HOOK:** coverage isn't in `GameSummary` yet. Two paths:
- **Option A** (recommended): extend `GameSummary` with `coverage: number` in a mini follow-up task before this one — 3-line change.
- **Option B**: parse on load in the loader and pass down separately.

Recommend Option A. Add it as Task 5.1a:

**Task 5.1a — Adding `coverage` to `GameSummary`**
- Edit `packages/types/src/game-summary.ts`: add `coverage: S.Number` (0–1)
- Edit `packages/logic/src/game/summary.ts`: `return { ...prev, coverage: game.coverage.ratio }`
- Commit: `feat(types): add coverage to GameSummary`

Then 5.2.3 becomes: `(a, b) => a.summary.coverage - b.summary.coverage`.

**Verification (after 5.2 complete):**
```bash
pnpm --filter @pokedojo/web typecheck
pnpm --filter @pokedojo/web test -- --run
# Start dev server, visit /toolbelt/workshop/<deckId>, verify games still list
```

**Commit:** `feat(web): migrate workshop deck loader to Game IR + sort by coverage`

### Task 5.3 — Migrating workshop game-page

**File:** `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`

Full rewrite of the `LoadResult` shape and the JSX loop. Because this file was heavily modified in Phase 0, and Phase 3 productions determine the exact `Move` render, defer the exact edits until Phase 3 is complete. Pattern:

- Import `Game` from `@pokedojo/types` (as `GameIR.Game`)
- Replace `entries: readonly GameLogEntry[]` in `LoadResult` with `game: GameIR.Game` (or add it alongside SavedGame)
- Replace `groupByTurn(entries)` logic with `game.turns` iteration
- Render each `Turn` heading; inside, render each `Move` (Action/Event/UnknownMove) with its meta
- Coverage badge in the header: `<CoverageBadge ratio={game.coverage.ratio} unknowns={game.coverage.unknownNodes} />`
- Copy-annotated-log button consumes the new `annotate(game)` from Task 5.1

**Commit:** `feat(web): render Game IR on workshop game page with coverage badge`

### Task 5.4 — "Save as parser fixture" (CLI, not endpoint)

**File (new):** `packages/logic/bin/save-fixture.ts`

Behavior:
- `pnpm --filter @pokedojo/logic run parser:save-fixture <slug> < path/to/raw.log`
- Writes `packages/logic/src/game/__tests__/fixtures/<slug>.log` (raw stdin)
- Rejects if `<slug>.log` already exists
- Reminds user to run `pnpm --filter @pokedojo/logic test -- -u` to snapshot

**File edit:** `packages/logic/package.json` — add script `"parser:save-fixture": "tsx bin/save-fixture.ts"`.

Workshop UI addition (game page): a "Copy as fixture" button that copies `rawLog` to clipboard. Simpler than a route; user pastes into the CLI.

**Commit:** `feat(logic): parser:save-fixture CLI for growing the corpus`

### Task 5.5 — Coverage CLI

**File (new):** `packages/logic/bin/parser-coverage.ts`

```
#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Effect } from "effect";

import { parseGame } from "../src/game/parser.js";

const fixturesDir = fileURLToPath(new URL("../src/game/__tests__/fixtures/", import.meta.url));

const logs = readdirSync(fixturesDir).filter((f) => f.endsWith(".log"));
let totalRecognized = 0;
let totalLines = 0;

for (const fixture of logs) {
  const source = readFileSync(join(fixturesDir, fixture), "utf8");
  const game = await Effect.runPromise(parseGame(source));
  const pct = (game.coverage.ratio * 100).toFixed(1);
  console.log(`${fixture.padEnd(30)} ${pct}%  (${String(game.coverage.recognizedLines)}/${String(game.coverage.totalLines)}, ${String(game.coverage.unknownNodes)} unknowns)`);
  totalRecognized += game.coverage.recognizedLines;
  totalLines += game.coverage.totalLines;
}

const agg = totalLines === 0 ? 100 : (totalRecognized / totalLines) * 100;
console.log("─".repeat(60));
console.log(`Aggregate: ${agg.toFixed(1)}%`);
```

**Edit:** `packages/logic/package.json` — add `"parser:coverage": "tsx bin/parser-coverage.ts"`.

**Commit:** `feat(logic): parser:coverage CLI`

---

## Phase 6 — Cleanup

### Task 6.1 — Deleting `packages/logic/src/game-log/`

**Preconditions:** grep for any remaining consumers.

```bash
grep -rn "game-log/parser\|game-log/summary\|game-log/dispatch\|GameLogEntry" \
  --include='*.ts' --include='*.tsx' \
  apps packages | grep -v packages/logic/src/game-log | grep -v packages/types/src/game-log
# Expected: empty
```

If clean:
```bash
git rm -r packages/logic/src/game-log
pnpm typecheck && pnpm --filter @pokedojo/logic test -- --run
# Expected: PASS
```

**Commit:** `chore(logic): remove old regex-based game-log parser`

### Task 6.2 — Deleting `packages/types/src/game-log.ts`

```bash
# Verify no importers
grep -rn "GameLogEntry\|game-log" packages/types packages/logic apps --include='*.ts' --include='*.tsx'
# Expected: empty (excluding this task's own targets)

git rm packages/types/src/game-log.ts packages/types/src/game-log.test.ts
```

Edit `packages/types/src/index.ts`: remove the `GameLogEntry` block:

old_str:
```
export {
  GAME_LOG_ENTRY_KINDS,
  GameLogEntrySchema,
} from "./game-log.js";
export type {
  GameLogEntry,
  GameLogEntryKind,
} from "./game-log.js";
```

new_str: *(empty — delete the block)*

**Verification:** `pnpm typecheck && pnpm test`
**Commit:** `chore(types): remove GameLogEntry (replaced by Game IR)`

### Task 6.3 — Full baseline

```bash
pnpm typecheck && pnpm test && pnpm lint
# Expected: all green
```

No commit — verification only.

---

## Phase 7 — Docs

### Task 7.1 — Writing `agent-patterns/game-parser.md`

**File (new):** `agent-patterns/game-parser.md`

Sections:
1. **Pipeline overview** — ASCII diagram: `raw log → lexer → tokens → parser → Game`
2. **Type map** — `Game`, `Turn`, `Move (Action | Event)`, `Effect`, spans on every node
3. **Adding a production** — recipe: fixture → failing test → combinator implementation → dispatch registration
4. **Fixture workflow** — how to save (CLI), how to snapshot, how to review
5. **Coverage semantics** — what counts, what doesn't
6. **Common pitfalls** — collision with pro-replay `CardRef`; namespace `GameIR.*` on import; unknowns are OK, silent drops are NOT
7. **F2 hooks** — `GameCardRef.cardId`, `Game.boardTimeline`

**Commit:** `docs(agent-patterns): add game-parser.md`

### Task 7.2 — Opening the PR

```bash
gh pr create --base main --head feat/game-parser-v2 \
  --title "feat: grammar-based game parser producing Game IR" \
  --body "$(cat <<'EOF'
Rewrites the PTCG Live game-log parser as a lexer → recursive-descent
pipeline emitting a `Game` IR (turns → moves → nested effects, source
spans everywhere).

**Spec:** [docs/specs/2026-07-12-game-parser-v2.md](./docs/specs/2026-07-12-game-parser-v2.md)
**Plan:** [.agents/plans/feat-game-parser-v2.md](./.agents/plans/feat-game-parser-v2.md)
**Glossary updates:** `Game (parsed IR)`, `SavedGame`, `Move`, `Coverage (parser)`, `Parser fixture` — see `CONTEXT.md`.

Highlights:
- Every AST node carries a source `Span`
- `Coverage` is a first-class field on `Game`; workshop sorts by worst first
- Unknown-tolerant: grammar gaps become typed `UnknownMove` / `UnknownEffect` with a context stack — never silently dropped
- Feedback loop: fixture corpus + snapshot suite + `parser:save-fixture` CLI + `parser:coverage` CLI + enriched annotated-log renderer
- F2 hooks reserved: `GameCardRef.cardId?`, `Game.boardTimeline?`

Deletes ~1600 LOC of regex matchers.
EOF
)"
```

---

## Total task count

Phase 0: 3 · Phase 1: 6 · Phase 2: 4 · Phase 3: 17 · Phase 4: 4 · Phase 5: 6 (incl. 5.1a) · Phase 6: 3 · Phase 7: 2 = **45 tasks**.

Estimated wall time: ~1 focused day if Phase 3 productions go smoothly, ~2 days with iteration.
