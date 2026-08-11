# Matchup Dossier M1 — Implementation Plan

Pass 2 plan for `docs/specs/2026-08-10-matchup-dossier.md`, M1 only. Follow the approved 15-task breakdown exactly. Every task uses RED → GREEN ordering and ends with one commit.

Micro-decisions fixed by this plan:
- Player detection treats any `blog_loc_draw_opening_hand` sub-entry with `subString !== null` as the local player's reveal. If two different players have reveals, detection returns `ambiguous`.
- Archetype confidence is `signatureHits / signatureCards.length`; core-card weighted inclusion is only a descending tiebreaker. Empty signature profiles score `0` and are omitted. `CONFIDENCE_THRESHOLD = 0.5`.
- Opponent card collection only adds cards from opponent-attributed template groups and bullet reveal strings under opponent-attributed entries. It does not attempt card-name dictionaries.
- `MatchupRow.avgTurnCount` is rounded to one decimal place.
- `MatchupRow.firstKoBySelf` counts games whose summary `firstKnockoutBy === "self"`; opponent/no-KO games do not increment it.
- Limitless matchup source stores one raw row per archetype page in BQ with `content_type: "matchup_baseline"`; the transformer explodes `metadata.matchups` into Firestore docs.
- Firestore document ids for `matchup_baselines` are `${slugify(archetype)}__${slugify(opponentArchetype)}`.
- Web unknown selection writes `opponentArchetype: null`; detected suggestion remains in `opponentArchetypeDetected` for audit.
- Spec deviation: source registration must edit `apps/ingest/src/main.ts` and `apps/ingest/src/sources/index.ts`; `registry.ts` is only a generic map factory and has no hardcoded source list.

## Task 1: Adding detect-players tests (RED)
**Files:** `packages/logic/src/game-log/detect-players.test.ts`

### Edit 1.1: Add RED tests for deterministic and failure player detection
**File:** `packages/logic/src/game-log/detect-players.test.ts`

New file contents:
```ts
import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { parseBattleLog } from "./parse-battle-log.js";
import { detectPlayers } from "./detect-players.js";

const NORMAL_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
Izunzun took a mulligan.
- Cards revealed from Mulligan 1
   • Poké Pad, Buddy-Buddy Poffin, Team Rocket's Petrel, Basic Darkness Energy, Spikemuth Gym, Rare Candy, Special Red Card
cdierkens drew 1 more card because Izunzun took at least 1 mulligan.
- cdierkens drew Secret Box.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const SINGLE_PLAYER_LOG = `Setup
cdierkens chose tails for the opening coin flip.
cdierkens decided to go first.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens ended their turn.
`;

describe("detectPlayers", () => {
  it("identifies local player from the opening-hand reveal", () => {
    const parsed = Effect.runSync(parseBattleLog(NORMAL_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isRight(result)).toBe(true);
    if (Either.isRight(result)) {
      expect(result.right).toEqual({
        localPlayerName: "cdierkens",
        opponentName: "Izunzun",
      });
    }
  });

  it("returns ambiguous when two players are present but no local hand is revealed", () => {
    const parsed = Effect.runSync(parseBattleLog(AMBIGUOUS_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("ambiguous");
    }
  });

  it("returns single-player when only one player name is present", () => {
    const parsed = Effect.runSync(parseBattleLog(SINGLE_PLAYER_LOG));
    const result = detectPlayers(parsed);
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("single-player");
    }
  });

  it("returns no-players-found for an empty parsed log", () => {
    const result = detectPlayers({ phases: [] });
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.reason).toBe("no-players-found");
    }
  });
});
```

### Test: confirm RED
```bash
pnpm --filter @pokedojo/logic test -- detect-players.test.ts
# Expected: FAIL before Task 2 because detect-players.ts does not exist.
```

### Commit
```bash
git add packages/logic/src/game-log/detect-players.test.ts && git commit -m "test(logic): cover game-log player detection

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 2: Implementing detectPlayers (GREEN)
**Files:** `packages/logic/src/game-log/detect-players.ts`, `packages/logic/src/index.ts`

### Edit 2.1: Add pure player detection module
**File:** `packages/logic/src/game-log/detect-players.ts`

New file contents:
```ts
import type { BattleLog, MainEntry, SubEntry } from "@pokedojo/types";

import { Either, Schema as S } from "effect";

import { defaultTemplateMatcher } from "./template-matcher.js";

export interface DetectedPlayers {
  readonly localPlayerName: string;
  readonly opponentName: string;
}

export class PlayerDetectionError extends S.TaggedError<PlayerDetectionError>()(
  "PlayerDetectionError",
  { reason: S.Literal("no-players-found", "ambiguous", "single-player") },
) {}

type PlayerDetectionReason = "ambiguous" | "no-players-found" | "single-player";

export const detectPlayers = (
  parsed: BattleLog,
): Either.Either<DetectedPlayers, PlayerDetectionError> => {
  const players = collectPlayerNames(parsed);
  if (players.size === 0) return playerDetectionFailure("no-players-found");
  if (players.size === 1) return playerDetectionFailure("single-player");

  const localCandidates = collectOpeningHandRevealOwners(parsed);
  if (localCandidates.size !== 1) return playerDetectionFailure("ambiguous");

  const localPlayerName = first(localCandidates);
  if (localPlayerName === null) return playerDetectionFailure("ambiguous");
  const opponentName = [...players].find((player) => player !== localPlayerName) ?? null;
  if (opponentName === null) return playerDetectionFailure("ambiguous");

  return Either.right({ localPlayerName, opponentName });
};

function collectPlayerNames(parsed: BattleLog): Set<string> {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const phaseMatch = defaultTemplateMatcher.match(phase.plainTextPhaseTitle);
    addName(names, phaseMatch?.groups.playerName);
    for (const main of phase.mainEntries) {
      collectNamesFromEvent(names, main);
      for (const sub of main.subEntries) collectNamesFromEvent(names, sub);
    }
  }
  return names;
}

function collectNamesFromEvent(names: Set<string>, node: MainEntry | SubEntry): void {
  const groups = node.event.groups;
  addName(names, groups.playerName);
  addName(names, groups.opponentName);
  addName(names, groups.sourcePlayerName);
  addName(names, groups.targetPlayerName);
  addName(names, groups.attackingPlayerName);
  addName(names, groups.defendingPlayerName);
}

function collectOpeningHandRevealOwners(parsed: BattleLog): Set<string> {
  const candidates = new Set<string>();
  for (const phase of parsed.phases) {
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (main.event.templateKey === "blog_loc_draw_opening_hand" && playerName !== undefined) {
        const revealed = main.subEntries.some(
          (sub) => sub.event.templateKey === "blog_loc_drawn_cards" && sub.subString !== null,
        );
        if (revealed) addName(candidates, playerName);
      }
    }
  }
  return candidates;
}

function addName(names: Set<string>, value: string | undefined): void {
  const trimmed = value?.trim();
  if (trimmed !== undefined && trimmed.length > 0) names.add(trimmed);
}

function first(values: Set<string>): string | null {
  for (const value of values) return value;
  return null;
}

function playerDetectionFailure(reason: PlayerDetectionReason): Either.Either<DetectedPlayers, PlayerDetectionError> {
  return Either.left(new PlayerDetectionError({ reason }));
}
```

### Edit 2.2: Export game-log detection from the package root
**File:** `packages/logic/src/index.ts`
old_str:
```ts
export * from "./deck-audit/index.js";
export * from "./dojo/index.js";
export * from "./glossary.js";
```
new_str:
```ts
export * from "./deck-audit/index.js";
export * from "./dojo/index.js";
export * from "./game-log/detect-players.js";
export * from "./glossary.js";
```

### Test: confirm GREEN
```bash
pnpm --filter @pokedojo/logic test -- detect-players.test.ts
# Expected: PASS.
```

### Commit
```bash
git add packages/logic/src/game-log/detect-players.ts packages/logic/src/index.ts && git commit -m "feat(logic): detect game-log players

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 3: Extending GameSummary with firstKnockoutBy
**Files:** `packages/types/src/game-summary.ts`, `packages/types/src/workshop.test.ts`, `packages/logic/src/game-log/summary.ts`, `packages/logic/src/game-log/summary.test.ts`

### Edit 3.1: Add `firstKnockoutBy` to the summary schema
**File:** `packages/types/src/game-summary.ts`
old_str:
```ts
export const GameSummarySchema = S.Struct({
  knockoutsByPlayer: PlayerCounts,
  prizesByPlayer: PlayerCounts,
  totalEntries: S.Number,
  turnCount: S.Number,
  winner: S.NullOr(S.Literal("opponent", "self")),
});
```
new_str:
```ts
export const GameSummarySchema = S.Struct({
  firstKnockoutBy: S.NullOr(S.Literal("opponent", "self")),
  knockoutsByPlayer: PlayerCounts,
  prizesByPlayer: PlayerCounts,
  totalEntries: S.Number,
  turnCount: S.Number,
  winner: S.NullOr(S.Literal("opponent", "self")),
});
```

### Edit 3.2: Make types schema tests expect first KO field
**File:** `packages/types/src/workshop.test.ts`
old_str:
```ts
    const summary = {
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 12,
      turnCount: 1,
      winner: null,
    };
```
new_str:
```ts
    const summary = {
      firstKnockoutBy: null,
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 12,
      turnCount: 1,
      winner: null,
    };
```

### Edit 3.3: Make game schema fixture include first KO field
**File:** `packages/types/src/workshop.test.ts`
old_str:
```ts
      summary: {
        knockoutsByPlayer: { opponent: 3, self: 5 },
        prizesByPlayer: { opponent: 3, self: 6 },
        totalEntries: 243,
        turnCount: 9,
        winner: "self" as const,
      },
```
new_str:
```ts
      summary: {
        firstKnockoutBy: "self" as const,
        knockoutsByPlayer: { opponent: 3, self: 5 },
        prizesByPlayer: { opponent: 3, self: 6 },
        totalEntries: 243,
        turnCount: 9,
        winner: "self" as const,
      },
```

### Edit 3.4: Derive first KO attribution from the earliest knockout event
**File:** `packages/logic/src/game-log/summary.ts`
old_str:
```ts
  let turnCount = 0;
  let totalEntries = 0;
  let winner: Credit | null = null;
```
new_str:
```ts
  let firstKnockoutBy: Credit | null = null;
  let turnCount = 0;
  let totalEntries = 0;
  let winner: Credit | null = null;
```

### Edit 3.5: Return first KO in the summary
**File:** `packages/logic/src/game-log/summary.ts`
old_str:
```ts
  return {
    knockoutsByPlayer: knockouts,
    prizesByPlayer: prizes,
    totalEntries,
    turnCount,
    winner,
  };
```
new_str:
```ts
  return {
    firstKnockoutBy,
    knockoutsByPlayer: knockouts,
    prizesByPlayer: prizes,
    totalEntries,
    turnCount,
    winner,
  };
```

### Edit 3.6: Set first KO when applying knockout events
**File:** `packages/logic/src/game-log/summary.ts`
old_str:
```ts
        const owner = creditOf(groups.playerName);
        knockouts[otherOf(owner)] += 1;
        return;
```
new_str:
```ts
        const owner = creditOf(groups.playerName);
        const credited = otherOf(owner);
        knockouts[credited] += 1;
        if (firstKnockoutBy === null) firstKnockoutBy = credited;
        return;
```

### Edit 3.7: Extend summary tests
**File:** `packages/logic/src/game-log/summary.test.ts`
old_str:
```ts
    expect(summary).toEqual({
      knockoutsByPlayer: { opponent: 3, self: 5 },
      prizesByPlayer: { opponent: 3, self: 6 },
      totalEntries: summary.totalEntries,
      turnCount: 9,
      winner: "self",
    });
```
new_str:
```ts
    expect(summary).toEqual({
      firstKnockoutBy: "self",
      knockoutsByPlayer: { opponent: 3, self: 5 },
      prizesByPlayer: { opponent: 3, self: 6 },
      totalEntries: summary.totalEntries,
      turnCount: 9,
      winner: "self",
    });
```

### Edit 3.8: Assert unfinished games have no first KO
**File:** `packages/logic/src/game-log/summary.test.ts`
old_str:
```ts
    expect(summary.winner).toBeNull();
    expect(summary.turnCount).toBe(0);
    expect(summary.knockoutsByPlayer).toEqual({ opponent: 0, self: 0 });
```
new_str:
```ts
    expect(summary.winner).toBeNull();
    expect(summary.firstKnockoutBy).toBeNull();
    expect(summary.turnCount).toBe(0);
    expect(summary.knockoutsByPlayer).toEqual({ opponent: 0, self: 0 });
```

### Test: confirm RED then GREEN
```bash
pnpm --filter @pokedojo/types test -- workshop.test.ts && pnpm --filter @pokedojo/logic test -- summary.test.ts
# Expected after all edits: PASS.
```

### Commit
```bash
git add packages/types/src/game-summary.ts packages/types/src/workshop.test.ts packages/logic/src/game-log/summary.ts packages/logic/src/game-log/summary.test.ts && git commit -m "feat(types): track first knockout in game summaries

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 4: Adding nullable Game schema fields
**Files:** `packages/types/src/game.ts`, `packages/types/src/workshop.test.ts`, `packages/logic/src/workshop/in-memory-workspace-store.test.ts`, `apps/web/app/lib/indexeddb-workspace-store.test.ts`

### Edit 4.1: Add nullable optional-with-default game fields
**File:** `packages/types/src/game.ts`
old_str:
```ts
  id: S.String,
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
```
new_str:
```ts
  id: S.String,
  localPlayerName: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentArchetype: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentArchetypeDetected: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
```

### Edit 4.2: Update GameSchema roundtrip fixture
**File:** `packages/types/src/workshop.test.ts`
old_str:
```ts
      id: "game-1",
      opponentName: "Wonder_Squid",
      rawLog: "Setup\n...\n",
```
new_str:
```ts
      id: "game-1",
      localPlayerName: "cdierkens",
      opponentArchetype: "beedrill",
      opponentArchetypeDetected: "beedrill",
      opponentName: "Wonder_Squid",
      rawLog: "Setup\n...\n",
```

### Edit 4.3: Add legacy decode assertion
**File:** `packages/types/src/workshop.test.ts`
old_str:
```ts
    expect(S.decodeUnknownSync(GameSchema)(game)).toEqual(game);
  });

  it("DeckSchema rejects legacy decklistText and missing version pointer", () => {
```
new_str:
```ts
    expect(S.decodeUnknownSync(GameSchema)(game)).toEqual(game);
  });

  it("GameSchema decodes legacy games missing M1 matchup fields", () => {
    const legacy = {
      createdAt: 1_700_000_000_000,
      deckId: "deck-1",
      deckVersionId: "version-1",
      id: "game-legacy",
      opponentName: "Wonder_Squid",
      rawLog: "Setup\n",
      summary: {
        firstKnockoutBy: null,
        knockoutsByPlayer: { opponent: 0, self: 0 },
        prizesByPlayer: { opponent: 0, self: 0 },
        totalEntries: 0,
        turnCount: 0,
        winner: null,
      },
    };

    expect(S.decodeUnknownSync(GameSchema)(legacy)).toEqual({
      ...legacy,
      localPlayerName: null,
      opponentArchetype: null,
      opponentArchetypeDetected: null,
    });
  });

  it("DeckSchema rejects legacy decklistText and missing version pointer", () => {
```

### Edit 4.4: Update logic test game fixture
**File:** `packages/logic/src/workshop/in-memory-workspace-store.test.ts`
old_str:
```ts
  id: "game-1",
  opponentName: "Wonder_Squid",
  rawLog: "Setup\n...\n",
  summary: {
    knockoutsByPlayer: { opponent: 3, self: 5 },
```
new_str:
```ts
  id: "game-1",
  localPlayerName: "cdierkens",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Wonder_Squid",
  rawLog: "Setup\n...\n",
  summary: {
    firstKnockoutBy: "self",
    knockoutsByPlayer: { opponent: 3, self: 5 },
```

### Edit 4.5: Update web IndexedDB fixture
**File:** `apps/web/app/lib/indexeddb-workspace-store.test.ts`
old_str:
```ts
  id: "game-1",
  opponentName: "Opponent",
  rawLog: "Setup\n",
  summary: {
    knockoutsByPlayer: { opponent: 0, self: 0 },
```
new_str:
```ts
  id: "game-1",
  localPlayerName: "cdierkens",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Opponent",
  rawLog: "Setup\n",
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
```

### Test: confirm schema and store tests
```bash
pnpm --filter @pokedojo/types test -- workshop.test.ts && pnpm --filter @pokedojo/logic test -- in-memory-workspace-store.test.ts && pnpm --filter web test -- indexeddb-workspace-store.test.ts
# Expected: PASS.
```

### Commit
```bash
git add packages/types/src/game.ts packages/types/src/workshop.test.ts packages/logic/src/workshop/in-memory-workspace-store.test.ts apps/web/app/lib/indexeddb-workspace-store.test.ts && git commit -m "feat(types): add matchup metadata to saved games

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 5: Adding opponent archetype detection (RED+GREEN)
**Files:** `packages/logic/src/game-log/detect-archetype.test.ts`, `packages/logic/src/game-log/detect-archetype.ts`, `packages/logic/src/index.ts`

### Edit 5.1: Add RED tests for archetype scoring and opponent card collection
**File:** `packages/logic/src/game-log/detect-archetype.test.ts`

New file contents:
```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { parseBattleLog } from "./parse-battle-log.js";
import { collectOpponentCardNames, CONFIDENCE_THRESHOLD, detectOpponentArchetype } from "./detect-archetype.js";

const LOG_WITH_OPPONENT_CARDS = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dipplin, Applin, Ultra Ball, Boss's Orders, Festival Grounds, Buddy-Buddy Poffin, Festival Grounds
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew Lillie's Determination.
cdierkens played Buddy-Buddy Poffin.
- cdierkens drew 2 cards and played them to the Bench.
   • Grookey, Grookey
- cdierkens shuffled their deck.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun played Secret Box.
- Izunzun discarded 3 cards.
   • Team Rocket's Petrel, Marnie's Grimmsnarl ex, Basic Darkness Energy
- Izunzun drew 4 cards.
   • Buddy-Buddy Poffin, Air Balloon, Lillie's Determination, Spikemuth Gym
- Izunzun shuffled their deck.
Izunzun played Buddy-Buddy Poffin.
- Izunzun drew 2 cards and played them to the Bench.
   • Snorunt, Budew
- Izunzun shuffled their deck.
Izunzun played Spikemuth Gym to the Stadium spot.
Izunzun played Marnie's Impidimp to the Bench.
Izunzun's Budew used Itchy Pollen on cdierkens’s Applin for 10 damage.
`;

describe("detectOpponentArchetype", () => {
  it("sorts detections by signature confidence and core-card tiebreaker", () => {
    const detections = detectOpponentArchetype({
      opponentCardNames: new Set([
        "Munkidori",
        "Marnie's Grimmsnarl ex",
        "Marnie's Impidimp",
        "Snorunt",
        "Budew",
      ]),
      profiles: [
        {
          archetype: "grimmsnarl-froslass",
          coreCards: [
            { name: "Marnie's Grimmsnarl ex", weightedInclusion: 0.95 },
            { name: "Munkidori", weightedInclusion: 0.8 },
          ],
          signatureCards: ["Marnie's Grimmsnarl ex", "Marnie's Impidimp", "Snorunt", "Froslass"],
        },
        {
          archetype: "munkidori-box",
          coreCards: [{ name: "Munkidori", weightedInclusion: 0.9 }],
          signatureCards: ["Munkidori", "Budew", "Rare Candy", "Spikemuth Gym"],
        },
      ],
    });

    expect(CONFIDENCE_THRESHOLD).toBe(0.5);
    expect(detections.map((detection) => detection.archetype)).toEqual([
      "grimmsnarl-froslass",
      "munkidori-box",
    ]);
    expect(detections[0]).toEqual({
      archetype: "grimmsnarl-froslass",
      confidence: 0.75,
      matchedSignatureCards: ["Marnie's Grimmsnarl ex", "Marnie's Impidimp", "Snorunt"],
    });
  });

  it("omits profiles below threshold or without signature cards", () => {
    const detections = detectOpponentArchetype({
      opponentCardNames: new Set(["Munkidori"]),
      profiles: [
        { archetype: "empty", coreCards: [], signatureCards: [] },
        {
          archetype: "too-low",
          coreCards: [{ name: "Munkidori", weightedInclusion: 1 }],
          signatureCards: ["Munkidori", "Snorunt", "Froslass"],
        },
      ],
    });

    expect(detections).toEqual([]);
  });

  it("collects opponent card names from opponent-attributed template groups and bullet reveals", () => {
    const parsed = Effect.runSync(parseBattleLog(LOG_WITH_OPPONENT_CARDS, { localPlayerName: "cdierkens" }));
    const names = collectOpponentCardNames(parsed, "Izunzun");

    expect([...names].sort()).toEqual([
      "Air Balloon",
      "Basic Darkness Energy",
      "Buddy-Buddy Poffin",
      "Budew",
      "Lillie's Determination",
      "Marnie's Grimmsnarl ex",
      "Marnie's Impidimp",
      "Munkidori",
      "Secret Box",
      "Snorunt",
      "Spikemuth Gym",
      "Team Rocket's Petrel",
    ]);
  });
});
```

### Edit 5.2: Add pure archetype detection module
**File:** `packages/logic/src/game-log/detect-archetype.ts`

New file contents:
```ts
import type { BattleLog, MainEntry, SubEntry } from "@pokedojo/types";

export const CONFIDENCE_THRESHOLD = 0.5;

export interface ArchetypeDetection {
  readonly archetype: string;
  readonly confidence: number;
  readonly matchedSignatureCards: readonly string[];
}

export interface ArchetypeDetectionProfile {
  readonly archetype: string;
  readonly coreCards: readonly {
    readonly name: string;
    readonly weightedInclusion: number;
  }[];
  readonly signatureCards: readonly string[];
}

interface ScoredDetection extends ArchetypeDetection {
  readonly coreTiebreaker: number;
}

export const detectOpponentArchetype = (args: {
  readonly opponentCardNames: ReadonlySet<string>;
  readonly profiles: readonly ArchetypeDetectionProfile[];
}): readonly ArchetypeDetection[] => {
  const normalizedOpponentCards = normalizeSet(args.opponentCardNames);
  const scored: ScoredDetection[] = [];

  for (const profile of args.profiles) {
    if (profile.signatureCards.length === 0) continue;
    const matchedSignatureCards = profile.signatureCards.filter((card) =>
      normalizedOpponentCards.has(normalizeCardName(card)),
    );
    const confidence = matchedSignatureCards.length / profile.signatureCards.length;
    if (confidence < CONFIDENCE_THRESHOLD) continue;

    const coreTiebreaker = profile.coreCards.reduce(
      (sum, card) => sum + (normalizedOpponentCards.has(normalizeCardName(card.name)) ? card.weightedInclusion : 0),
      0,
    );

    scored.push({
      archetype: profile.archetype,
      confidence,
      coreTiebreaker,
      matchedSignatureCards,
    });
  }

  return scored
    .sort((a, b) => b.confidence - a.confidence || b.coreTiebreaker - a.coreTiebreaker || a.archetype.localeCompare(b.archetype))
    .map(({ archetype, confidence, matchedSignatureCards }) => ({
      archetype,
      confidence,
      matchedSignatureCards,
    }));
};

export const collectOpponentCardNames = (
  parsed: BattleLog,
  opponentName: string,
): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    for (const main of phase.mainEntries) {
      collectCardsFromNode(names, main, opponentName);
      for (const sub of main.subEntries) collectCardsFromNode(names, sub, opponentName);
    }
  }
  return names;
};

function collectCardsFromNode(names: Set<string>, node: MainEntry | SubEntry, opponentName: string): void {
  const groups = node.event.groups;
  if (groups.playerName === opponentName) {
    add(names, groups.cardName);
    add(names, groups.sourceCardName);
    add(names, groups.targetCardName);
    add(names, groups.pokemonCardName);
    add(names, groups.attackingPokemonCardName);
    add(names, groups.targetPokemonCardName);
    addBulletCards(names, "subString" in node ? node.subString : null);
  }
  if (groups.attackingPlayerName === opponentName) {
    add(names, groups.attackingPokemonCardName);
  }
  if (groups.defendingPlayerName === opponentName) {
    add(names, groups.targetPokemonCardName);
  }
  if (groups.sourcePlayerName === opponentName) {
    add(names, groups.sourcePokemonCardName);
    add(names, groups.sourceCardName);
  }
  if (groups.targetPlayerName === opponentName) {
    add(names, groups.targetPokemonCardName);
    add(names, groups.targetCardName);
    add(names, groups.cardName);
  }
}

function add(names: Set<string>, value: string | undefined): void {
  const trimmed = value?.trim();
  if (trimmed !== undefined && trimmed.length > 0) names.add(trimmed);
}

function addBulletCards(names: Set<string>, value: string | null): void {
  if (value === null) return;
  for (const line of value.split("\n")) {
    for (const chunk of line.split(",")) add(names, chunk);
  }
}

function normalizeSet(values: ReadonlySet<string>): Set<string> {
  const normalized = new Set<string>();
  for (const value of values) normalized.add(normalizeCardName(value));
  return normalized;
}

function normalizeCardName(value: string): string {
  return value.trim().toLocaleLowerCase();
}
```

### Edit 5.3: Export archetype detection from the package root
**File:** `packages/logic/src/index.ts`
old_str:
```ts
export * from "./dojo/index.js";
export * from "./game-log/detect-players.js";
export * from "./glossary.js";
```
new_str:
```ts
export * from "./dojo/index.js";
export * from "./game-log/detect-archetype.js";
export * from "./game-log/detect-players.js";
export * from "./glossary.js";
```

### Test: confirm RED and GREEN
```bash
pnpm --filter @pokedojo/logic test -- detect-archetype.test.ts
# Expected after implementation: PASS.
```

### Commit
```bash
git add packages/logic/src/game-log/detect-archetype.test.ts packages/logic/src/game-log/detect-archetype.ts packages/logic/src/index.ts && git commit -m "feat(logic): detect opponent archetypes from logs

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 6: Resolving deck lineage
**Files:** `packages/logic/src/workshop/lineage.test.ts`, `packages/logic/src/workshop/lineage.ts`, `packages/logic/src/workshop/index.ts`

### Edit 6.1: Add RED tests for ancestors, descendants, and cycles
**File:** `packages/logic/src/workshop/lineage.test.ts`

New file contents:
```ts
import type { Deck } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { resolveLineage } from "./lineage.js";

const baseDeck: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "version-root",
  format: "standard",
  id: "root",
  name: "Root",
  notes: "",
  parentDeckId: null,
  updatedAt: 1,
};

const decks: readonly Deck[] = [
  baseDeck,
  { ...baseDeck, currentVersionId: "version-a", id: "a", name: "A", parentDeckId: "root" },
  { ...baseDeck, currentVersionId: "version-b", id: "b", name: "B", parentDeckId: "a" },
  { ...baseDeck, currentVersionId: "version-c", id: "c", name: "C", parentDeckId: "root" },
  { ...baseDeck, currentVersionId: "version-out", id: "out", name: "Outside", parentDeckId: null },
];

describe("resolveLineage", () => {
  it("returns the target deck, ancestors, and descendants", () => {
    const lineage = resolveLineage("a", decks);
    expect(lineage.deck?.id).toBe("a");
    expect(lineage.ancestors.map((deck) => deck.id)).toEqual(["root"]);
    expect(lineage.descendants.map((deck) => deck.id)).toEqual(["b"]);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["root", "a", "b"]);
  });

  it("includes all descendants when resolving from the root", () => {
    const lineage = resolveLineage("root", decks);
    expect(lineage.ancestors).toEqual([]);
    expect(lineage.descendants.map((deck) => deck.id)).toEqual(["a", "b", "c"]);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["root", "a", "b", "c"]);
  });

  it("returns empty results when the deck id is unknown", () => {
    expect(resolveLineage("missing", decks)).toEqual({
      ancestors: [],
      deck: null,
      decks: [],
      descendants: [],
    });
  });

  it("stops at cycles without duplicating decks", () => {
    const cycleDecks: readonly Deck[] = [
      { ...baseDeck, id: "one", parentDeckId: "three" },
      { ...baseDeck, id: "two", parentDeckId: "one" },
      { ...baseDeck, id: "three", parentDeckId: "two" },
    ];
    const lineage = resolveLineage("one", cycleDecks);
    expect(lineage.decks.map((deck) => deck.id)).toEqual(["three", "two", "one"]);
  });
});
```

### Edit 6.2: Add cycle-safe lineage resolver
**File:** `packages/logic/src/workshop/lineage.ts`

New file contents:
```ts
import type { Deck } from "@pokedojo/types";

export interface DeckLineage {
  readonly ancestors: readonly Deck[];
  readonly deck: Deck | null;
  readonly decks: readonly Deck[];
  readonly descendants: readonly Deck[];
}

export function resolveLineage(deckId: string, allDecks: readonly Deck[]): DeckLineage {
  const byId = new Map(allDecks.map((deck) => [deck.id, deck]));
  const deck = byId.get(deckId) ?? null;
  if (deck === null) {
    return { ancestors: [], deck: null, decks: [], descendants: [] };
  }

  const ancestors: Deck[] = [];
  const ancestorVisited = new Set<string>([deck.id]);
  let cursor = deck.parentDeckId;
  while (cursor !== null) {
    if (ancestorVisited.has(cursor)) break;
    ancestorVisited.add(cursor);
    const parent = byId.get(cursor);
    if (parent === undefined) break;
    ancestors.unshift(parent);
    cursor = parent.parentDeckId;
  }

  const descendants: Deck[] = [];
  const descendantVisited = new Set<string>([deck.id]);
  const collectDescendants = (parentId: string): void => {
    const children = allDecks.filter((candidate) => candidate.parentDeckId === parentId);
    for (const child of children) {
      if (descendantVisited.has(child.id)) continue;
      descendantVisited.add(child.id);
      descendants.push(child);
      collectDescendants(child.id);
    }
  };
  collectDescendants(deck.id);

  const ordered = [...ancestors, deck, ...descendants];
  const seen = new Set<string>();
  const decks = ordered.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return { ancestors, deck, decks, descendants };
}
```

### Edit 6.3: Export lineage helpers
**File:** `packages/logic/src/workshop/index.ts`
old_str:
```ts
export * from "./in-memory-workspace-store.js";
export * from "./workspace-store.js";
```
new_str:
```ts
export * from "./in-memory-workspace-store.js";
export * from "./lineage.js";
export * from "./workspace-store.js";
```

### Test: confirm RED and GREEN
```bash
pnpm --filter @pokedojo/logic test -- lineage.test.ts
# Expected after implementation: PASS.
```

### Commit
```bash
git add packages/logic/src/workshop/lineage.test.ts packages/logic/src/workshop/lineage.ts packages/logic/src/workshop/index.ts && git commit -m "feat(logic): resolve workshop deck lineages

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 7: Building matchup dossier rows
**Files:** `packages/logic/src/workshop/matchup-dossier.test.ts`, `packages/logic/src/workshop/matchup-dossier.ts`, `packages/logic/src/workshop/index.ts`

### Edit 7.1: Add RED tests for matchup aggregation
**File:** `packages/logic/src/workshop/matchup-dossier.test.ts`

New file contents:
```ts
import type { Game } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { buildMatchupDossier } from "./matchup-dossier.js";

function game(overrides: Partial<Game>): Game {
  return {
    createdAt: 1,
    deckId: "deck-1",
    deckVersionId: "version-1",
    id: "game-1",
    localPlayerName: "cdierkens",
    opponentArchetype: null,
    opponentArchetypeDetected: null,
    opponentName: "Opponent",
    rawLog: "Setup\n",
    summary: {
      firstKnockoutBy: null,
      knockoutsByPlayer: { opponent: 0, self: 0 },
      prizesByPlayer: { opponent: 0, self: 0 },
      totalEntries: 0,
      turnCount: 0,
      winner: null,
    },
    ...overrides,
  };
}

describe("buildMatchupDossier", () => {
  it("groups games by opponent archetype and joins baselines", () => {
    const rows = buildMatchupDossier({
      baselines: [
        {
          archetype: "grimmsnarl-froslass",
          formatWindow: "TEF-POR",
          lastUpdated: "2026-08-10T00:00:00.000Z",
          matchCount: 312,
          opponentArchetype: "gholdengo",
          winPct: 45,
        },
      ],
      deckArchetype: "grimmsnarl-froslass",
      games: [
        game({
          id: "win",
          opponentArchetype: "gholdengo",
          summary: {
            firstKnockoutBy: "self",
            knockoutsByPlayer: { opponent: 1, self: 2 },
            prizesByPlayer: { opponent: 4, self: 6 },
            totalEntries: 10,
            turnCount: 8,
            winner: "self",
          },
        }),
        game({
          id: "loss",
          opponentArchetype: "gholdengo",
          summary: {
            firstKnockoutBy: "opponent",
            knockoutsByPlayer: { opponent: 2, self: 1 },
            prizesByPlayer: { opponent: 6, self: 4 },
            totalEntries: 12,
            turnCount: 9,
            winner: "opponent",
          },
        }),
        game({
          id: "unfinished",
          opponentArchetype: null,
          summary: {
            firstKnockoutBy: null,
            knockoutsByPlayer: { opponent: 0, self: 0 },
            prizesByPlayer: { opponent: 0, self: 0 },
            totalEntries: 3,
            turnCount: 2,
            winner: null,
          },
        }),
      ],
    });

    expect(rows).toEqual([
      {
        avgTurnCount: 8.5,
        baselineMatchCount: 312,
        expectedWinPct: 45,
        firstKoBySelf: 1,
        gameIds: ["win", "loss"],
        losses: 1,
        opponentArchetype: "gholdengo",
        unfinished: 0,
        wins: 1,
      },
      {
        avgTurnCount: 2,
        baselineMatchCount: null,
        expectedWinPct: null,
        firstKoBySelf: 0,
        gameIds: ["unfinished"],
        losses: 0,
        opponentArchetype: null,
        unfinished: 1,
        wins: 0,
      },
    ]);
  });
});
```

### Edit 7.2: Add pure matchup dossier builder
**File:** `packages/logic/src/workshop/matchup-dossier.ts`

New file contents:
```ts
import type { Game } from "@pokedojo/types";

export interface MatchupBaselineDoc {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}

export interface MatchupRow {
  readonly avgTurnCount: number;
  readonly baselineMatchCount: number | null;
  readonly expectedWinPct: number | null;
  readonly firstKoBySelf: number;
  readonly gameIds: readonly string[];
  readonly losses: number;
  readonly opponentArchetype: string | null;
  readonly unfinished: number;
  readonly wins: number;
}

interface MutableGroup {
  readonly gameIds: string[];
  readonly opponentArchetype: string | null;
  firstKoBySelf: number;
  losses: number;
  totalTurns: number;
  unfinished: number;
  wins: number;
}

export const buildMatchupDossier = (args: {
  readonly baselines: readonly MatchupBaselineDoc[];
  readonly deckArchetype: string | null;
  readonly games: readonly Game[];
}): readonly MatchupRow[] => {
  const groups = new Map<string, MutableGroup>();

  for (const game of args.games) {
    const key = groupKey(game.opponentArchetype);
    const group = groups.get(key) ?? {
      firstKoBySelf: 0,
      gameIds: [],
      losses: 0,
      opponentArchetype: game.opponentArchetype,
      totalTurns: 0,
      unfinished: 0,
      wins: 0,
    };

    group.gameIds.push(game.id);
    group.totalTurns += game.summary.turnCount;
    if (game.summary.winner === "self") group.wins += 1;
    else if (game.summary.winner === "opponent") group.losses += 1;
    else group.unfinished += 1;
    if (game.summary.firstKnockoutBy === "self") group.firstKoBySelf += 1;

    groups.set(key, group);
  }

  return [...groups.values()]
    .map((group) => {
      const baseline = args.deckArchetype === null || group.opponentArchetype === null
        ? null
        : findBaseline(args.baselines, args.deckArchetype, group.opponentArchetype);
      return {
        avgTurnCount: roundOne(group.totalTurns / group.gameIds.length),
        baselineMatchCount: baseline?.matchCount ?? null,
        expectedWinPct: baseline?.winPct ?? null,
        firstKoBySelf: group.firstKoBySelf,
        gameIds: group.gameIds,
        losses: group.losses,
        opponentArchetype: group.opponentArchetype,
        unfinished: group.unfinished,
        wins: group.wins,
      } satisfies MatchupRow;
    })
    .sort((a, b) => (b.wins + b.losses + b.unfinished) - (a.wins + a.losses + a.unfinished) || matchupLabel(a).localeCompare(matchupLabel(b)));
};

function findBaseline(
  baselines: readonly MatchupBaselineDoc[],
  deckArchetype: string,
  opponentArchetype: string,
): MatchupBaselineDoc | null {
  return baselines.find(
    (baseline) => baseline.archetype === deckArchetype && baseline.opponentArchetype === opponentArchetype,
  ) ?? null;
}

function groupKey(opponentArchetype: string | null): string {
  return opponentArchetype ?? "__unknown__";
}

function matchupLabel(row: MatchupRow): string {
  return row.opponentArchetype ?? "Unknown";
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}
```

### Edit 7.3: Export matchup dossier helpers
**File:** `packages/logic/src/workshop/index.ts`
old_str:
```ts
export * from "./lineage.js";
export * from "./workspace-store.js";
```
new_str:
```ts
export * from "./lineage.js";
export * from "./matchup-dossier.js";
export * from "./workspace-store.js";
```

### Test: confirm RED and GREEN
```bash
pnpm --filter @pokedojo/logic test -- matchup-dossier.test.ts
# Expected after implementation: PASS.
```

### Commit
```bash
git add packages/logic/src/workshop/matchup-dossier.test.ts packages/logic/src/workshop/matchup-dossier.ts packages/logic/src/workshop/index.ts && git commit -m "feat(logic): build matchup dossier rows

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 8: Adding the Limitless matchup baseline source
**Files:** `apps/ingest/src/sources/limitless-matchup-source.test.ts`, `apps/ingest/src/sources/limitless-matchup-source.ts`, `apps/ingest/src/sources/index.ts`, `apps/ingest/src/main.ts`

### Edit 8.1: Add RED source fixture tests
**File:** `apps/ingest/src/sources/limitless-matchup-source.test.ts`

New file contents:
```ts
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeLimitlessMatchupSource } from "./limitless-matchup-source.js";

function makeMockBqIngest() {
  return {
    loadItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
    mergeItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
  };
}

const MATCHUPS_HTML = `
<html><body>
  <h1>Dragapult Dusknoir Matchups</h1>
  <table>
    <thead><tr><th>Deck</th><th>Win Rate</th><th>Matches</th></tr></thead>
    <tbody>
      <tr>
        <td><a href="/decks/296">Gholdengo</a></td>
        <td>45.2%</td>
        <td>312</td>
      </tr>
      <tr>
        <td><a href="/decks/280">Raging Bolt</a></td>
        <td>52%</td>
        <td>1,204</td>
      </tr>
    </tbody>
  </table>
</body></html>`;

describe("limitless-matchups source", () => {
  it("has the expected source name", () => {
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });
    expect(source.name).toBe("limitless-matchups");
  });

  it("discovers one unit per configured archetype", async () => {
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });
    const units = await Effect.runPromise(source.discover({
      lastRun: null,
      params: { archetypes: ["dragapult-dusknoir", "raging-bolt"] },
    }));

    expect(units).toEqual([
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { id: "raging-bolt", metadata: { archetype: "raging-bolt" } },
    ]);
  });

  it("work parses matchup table rows and writes one BQ raw item", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(MATCHUPS_HTML) }));
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMatchupSource({ bqIngest });

    const result = await Effect.runPromise(source.work(
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { runId: "run-123", source: "limitless-matchups" },
    ));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.loadItems).toHaveBeenCalledTimes(1);
    const row = bqIngest.loadItems.mock.calls[0][0][0];
    expect(row).toMatchObject({
      category: "meta-analysis",
      content_type: "matchup_baseline",
      row_id: "limitless:matchups:dragapult-dusknoir:run-123",
      source: "limitless",
      source_item_id: "matchups:dragapult-dusknoir",
      title: "Matchups for dragapult-dusknoir",
    });
    expect(row.metadata).toEqual({
      archetype: "dragapult-dusknoir",
      format_window: "TEF-POR",
      matchups: [
        { match_count: 312, opponent_archetype: "gholdengo", opponent_name: "Gholdengo", win_pct: 45.2 },
        { match_count: 1204, opponent_archetype: "raging-bolt", opponent_name: "Raging Bolt", win_pct: 52 },
      ],
      source_url: "https://play.limitlesstcg.com/decks/dragapult-dusknoir/matchups",
    });
    vi.unstubAllGlobals();
  });
});
```

### Edit 8.2: Add Limitless matchup source implementation
**File:** `apps/ingest/src/sources/limitless-matchup-source.ts`

New file contents:
```ts
import type { DiscoverContext, Source, WatermarkContext, WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import { DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";

const PLAY_BASE = "https://play.limitlesstcg.com";
const FORMAT_WINDOW = "TEF-POR";

export const makeLimitlessMatchupSource = (deps: { bqIngest: BigQueryIngest }): Source => ({
  computeWatermark: (_ctx: WatermarkContext) => Effect.succeed({}),

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      const archetypes = readArchetypes(ctx.params);
      if (archetypes.length === 0) {
        return yield* Effect.fail(new DiscoverError({
          message: "limitless-matchups requires params.archetypes to contain at least one archetype slug",
          source: "limitless-matchups",
        }));
      }
      return archetypes.map((archetype) => ({ id: archetype, metadata: { archetype } }));
    }),

  displayName: "Limitless TCG",
  getDiscoveryMetadata: () => ({ format: FORMAT_WINDOW }),
  name: "limitless-matchups",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const archetype = readUnitArchetype(unit.metadata) ?? unit.id;
      const url = `${PLAY_BASE}/decks/${encodeURIComponent(archetype)}/matchups`;
      const res = yield* Effect.tryPromise({
        catch: (cause) => new WorkError(`Failed to fetch matchup page ${archetype}: ${String(cause)}`, cause),
        try: () => fetch(url),
      });

      if (!res.ok) {
        return yield* Effect.fail(new WorkError(`Limitless returned ${res.status} for matchup page ${archetype}`));
      }

      const html = yield* Effect.tryPromise({
        catch: (cause) => new WorkError(`Failed to read matchup page ${archetype}: ${String(cause)}`, cause),
        try: () => res.text(),
      });

      const matchups = parseMatchupRows(html);
      const metadata = {
        archetype,
        format_window: FORMAT_WINDOW,
        matchups,
        source_url: url,
      };
      const hash = stableContentHash(metadata);
      const row: RawItemRow = {
        category: "meta-analysis",
        content_hash: hash,
        content_type: "matchup_baseline",
        ingested_at: new Date().toISOString(),
        metadata,
        published_at: new Date().toISOString(),
        row_id: `limitless:matchups:${archetype}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "limitless",
        source_item_id: `matchups:${archetype}`,
        tags: [archetype],
        title: `Matchups for ${archetype}`,
      };

      const result = yield* deps.bqIngest.loadItems([row], ctx.runId).pipe(
        Effect.mapError((error) => new WorkError(`BigQuery write failed: ${error.message}`, error)),
      );
      return { rowsWritten: result.insertedCount };
    }),
});

export function parseMatchupRows(html: string): readonly {
  readonly match_count: number;
  readonly opponent_archetype: string;
  readonly opponent_name: string;
  readonly win_pct: number;
}[] {
  const $ = cheerio.load(html);
  const rows: {
    readonly match_count: number;
    readonly opponent_archetype: string;
    readonly opponent_name: string;
    readonly win_pct: number;
  }[] = [];

  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 3) return;
    const opponentName = $(cells[0]).text().trim();
    const winPctText = $(cells[1]).text().trim();
    const matchCountText = $(cells[2]).text().trim();
    const winPct = Number.parseFloat(winPctText.replace("%", ""));
    const matchCount = Number.parseInt(matchCountText.replace(/,/gu, ""), 10);
    if (opponentName.length === 0 || !Number.isFinite(winPct) || !Number.isFinite(matchCount)) return;
    rows.push({
      match_count: matchCount,
      opponent_archetype: slugify(opponentName),
      opponent_name: opponentName,
      win_pct: winPct,
    });
  });

  return rows;
}

function readArchetypes(params: unknown): readonly string[] {
  if (params === null || typeof params !== "object" || !("archetypes" in params)) return [];
  const value = params.archetypes;
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function readUnitArchetype(metadata: unknown): string | null {
  if (metadata === null || typeof metadata !== "object" || !("archetype" in metadata)) return null;
  return typeof metadata.archetype === "string" ? metadata.archetype : null;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}
```

### Edit 8.3: Export source from source index
**File:** `apps/ingest/src/sources/index.ts`
old_str:
```ts
export { makeLimitlessDecklistSource } from "./limitless-decklist-source.js";
export { makeLimitlessMetaSource } from "./limitless-meta-source.js";
```
new_str:
```ts
export { makeLimitlessDecklistSource } from "./limitless-decklist-source.js";
export { makeLimitlessMatchupSource } from "./limitless-matchup-source.js";
export { makeLimitlessMetaSource } from "./limitless-meta-source.js";
```

### Edit 8.4: Import source in ingest main
**File:** `apps/ingest/src/main.ts`
old_str:
```ts
import { makeLimitlessDecklistSource } from "./sources/limitless-decklist-source.js";
import { makeLimitlessMetaSource } from "./sources/limitless-meta-source.js";
```
new_str:
```ts
import { makeLimitlessDecklistSource } from "./sources/limitless-decklist-source.js";
import { makeLimitlessMatchupSource } from "./sources/limitless-matchup-source.js";
import { makeLimitlessMetaSource } from "./sources/limitless-meta-source.js";
```

### Edit 8.5: Register source in ingest main
**File:** `apps/ingest/src/main.ts`
old_str:
```ts
      "limitless-decklists": makeLimitlessDecklistSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-meta": makeLimitlessMetaSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
```
new_str:
```ts
      "limitless-decklists": makeLimitlessDecklistSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-matchups": makeLimitlessMatchupSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-meta": makeLimitlessMetaSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
```

### Test: confirm RED and GREEN
```bash
pnpm --filter @pokedojo/ingest test -- limitless-matchup-source.test.ts
# Expected after implementation: PASS.
```

### Commit
```bash
git add apps/ingest/src/sources/limitless-matchup-source.test.ts apps/ingest/src/sources/limitless-matchup-source.ts apps/ingest/src/sources/index.ts apps/ingest/src/main.ts && git commit -m "feat(ingest): add limitless matchup baseline source

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 9: Projecting matchup baselines to Firestore
**Files:** `apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts`, `apps/ingest/src/transform/matchup-baseline/types.ts`, `apps/ingest/src/transform/matchup-baseline/pass-normalize.ts`, `apps/ingest/src/transform/matchup-baseline/sink.ts`, `apps/ingest/src/transform/matchup-baseline/pipeline.ts`, `apps/ingest/src/transform/pipeline-registry.ts`

### Edit 9.1: Add RED transformer test
**File:** `apps/ingest/src/transform/matchup-baseline/pass-normalize.test.ts`

New file contents:
```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../types.js";

import { normalizeMatchupBaselinesPass } from "./pass-normalize.js";

const ctx: PassContext = {
  llm: {},
  params: {},
  passOutputs: {},
  runId: "run-1",
};

const raw: RawItemRow = {
  category: "meta-analysis",
  content_hash: "hash",
  content_type: "matchup_baseline",
  ingested_at: "2026-08-10T00:00:00.000Z",
  metadata: {
    archetype: "dragapult-dusknoir",
    format_window: "TEF-POR",
    matchups: [
      { match_count: 312, opponent_archetype: "gholdengo", opponent_name: "Gholdengo", win_pct: 45.2 },
      { match_count: 1204, opponent_archetype: "raging-bolt", opponent_name: "Raging Bolt", win_pct: 52 },
    ],
  },
  published_at: "2026-08-10T00:00:00.000Z",
  row_id: "row-1",
  run_id: "run-1",
  source: "limitless",
  source_item_id: "matchups:dragapult-dusknoir",
  tags: ["dragapult-dusknoir"],
  title: "Matchups for dragapult-dusknoir",
};

describe("normalizeMatchupBaselinesPass", () => {
  it("explodes raw matchup source rows into Firestore docs", async () => {
    const docs = await Effect.runPromise(normalizeMatchupBaselinesPass.execute([raw], ctx));
    expect(docs).toEqual([
      {
        archetype: "dragapult-dusknoir",
        formatWindow: "TEF-POR",
        lastUpdated: "2026-08-10T00:00:00.000Z",
        matchCount: 312,
        opponentArchetype: "gholdengo",
        winPct: 45.2,
      },
      {
        archetype: "dragapult-dusknoir",
        formatWindow: "TEF-POR",
        lastUpdated: "2026-08-10T00:00:00.000Z",
        matchCount: 1204,
        opponentArchetype: "raging-bolt",
        winPct: 52,
      },
    ]);
  });
});
```

### Edit 9.2: Add transformer types
**File:** `apps/ingest/src/transform/matchup-baseline/types.ts`

New file contents:
```ts
export interface MatchupBaselineDoc {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}
```

### Edit 9.3: Add normalize pass
**File:** `apps/ingest/src/transform/matchup-baseline/pass-normalize.ts`

New file contents:
```ts
import { Effect, Either, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";
import type { MatchupBaselineDoc } from "./types.js";

import { PassExecutionError } from "../errors.js";

const MatchupRowSchema = Schema.Struct({
  match_count: Schema.Number,
  opponent_archetype: Schema.String,
  opponent_name: Schema.String,
  win_pct: Schema.Number,
});

const MatchupMetadataSchema = Schema.Struct({
  archetype: Schema.String,
  format_window: Schema.String,
  matchups: Schema.Array(MatchupRowSchema),
});

const MatchupBaselineDocSchema = Schema.Struct({
  archetype: Schema.String,
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  matchCount: Schema.Number,
  opponentArchetype: Schema.String,
  winPct: Schema.Number,
});

export const normalizeMatchupBaselinesPass: Pass<RawItemRow, MatchupBaselineDoc> = {
  execute: (input: readonly RawItemRow[], _ctx: PassContext) =>
    Effect.gen(function* () {
      const docs: MatchupBaselineDoc[] = [];
      for (const item of input) {
        const decoded = Schema.decodeUnknownEither(MatchupMetadataSchema, { onExcessProperty: "ignore" })(item.metadata);
        if (Either.isLeft(decoded)) continue;
        for (const matchup of decoded.right.matchups) {
          docs.push({
            archetype: decoded.right.archetype,
            formatWindow: decoded.right.format_window,
            lastUpdated: item.ingested_at,
            matchCount: matchup.match_count,
            opponentArchetype: matchup.opponent_archetype,
            winPct: matchup.win_pct,
          });
        }
      }
      return docs;
    }).pipe(
      Effect.mapError((cause) => new PassExecutionError({
        cause,
        message: `Normalize matchup baselines failed: ${String(cause)}`,
        pass: "normalize-matchup-baselines",
      })),
    ),
  name: "normalize-matchup-baselines",
  outputSchema: MatchupBaselineDocSchema,
  outputTable: "matchup_baseline_docs",
};
```

### Edit 9.4: Add Firestore sink
**File:** `apps/ingest/src/transform/matchup-baseline/sink.ts`

New file contents:
```ts
import { Effect } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";
import type { MatchupBaselineDoc } from "./types.js";

import { SinkWriteError } from "../errors.js";

const COLLECTION = "matchup_baselines";

export function createMatchupBaselineSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        const docs = outputs.filter(isMatchupBaselineDoc);
        let written = 0;
        for (const doc of docs) {
          const docId = `${slugify(doc.archetype)}__${slugify(doc.opponentArchetype)}`;
          yield* Effect.tryPromise({
            catch: (cause) => new SinkWriteError({
              cause,
              collection: COLLECTION,
              message: `Failed to write matchup baseline ${docId}`,
            }),
            try: async () => {
              await db.collection(COLLECTION).doc(docId).set(JSON.parse(JSON.stringify(doc)));
            },
          });
          written += 1;
        }
        return { collection: COLLECTION, documentsWritten: written } satisfies SinkResult;
      }),
  };
}

function isMatchupBaselineDoc(value: unknown): value is MatchupBaselineDoc {
  if (value === null || typeof value !== "object") return false;
  return "archetype" in value && "opponentArchetype" in value && "winPct" in value && "matchCount" in value;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}
```

### Edit 9.5: Add pipeline definition
**File:** `apps/ingest/src/transform/matchup-baseline/pipeline.ts`

New file contents:
```ts
import type { Pipeline, PipelineSink } from "../types.js";

import { normalizeMatchupBaselinesPass } from "./pass-normalize.js";
import { createMatchupBaselineSink } from "./sink.js";

export function makeMatchupBaselinePipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Project Limitless matchup win-rate baselines into Firestore",
    inputQuery: (params) => ({
      contentType: "matchup_baseline",
      limit: typeof params.limit === "number" ? params.limit : 1000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
    name: "matchup-baseline",
    passes: [normalizeMatchupBaselinesPass],
    schedule: "0 7 * * 0",
    sink,
  };
}

export const matchupBaselinePipeline: Pipeline = makeMatchupBaselinePipeline();

export function createMatchupBaselinePipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeMatchupBaselinePipeline(createMatchupBaselineSink(db));
}
```

### Edit 9.6: Register pipeline
**File:** `apps/ingest/src/transform/pipeline-registry.ts`
old_str:
```ts
import { glossaryRefinerPipeline } from "./glossary-refiner/pipeline.js";
import { newsletterPipeline } from "./newsletter/pipeline.js";
```
new_str:
```ts
import { glossaryRefinerPipeline } from "./glossary-refiner/pipeline.js";
import { matchupBaselinePipeline } from "./matchup-baseline/pipeline.js";
import { newsletterPipeline } from "./newsletter/pipeline.js";
```

### Edit 9.7: Add pipeline to registry map
**File:** `apps/ingest/src/transform/pipeline-registry.ts`
old_str:
```ts
  [glossaryRefinerPipeline.name, glossaryRefinerPipeline],
  [newsletterPipeline.name, newsletterPipeline],
]);
```
new_str:
```ts
  [glossaryRefinerPipeline.name, glossaryRefinerPipeline],
  [matchupBaselinePipeline.name, matchupBaselinePipeline],
  [newsletterPipeline.name, newsletterPipeline],
]);
```

### Test: confirm RED and GREEN
```bash
pnpm --filter @pokedojo/ingest test -- matchup-baseline
# Expected after implementation: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/matchup-baseline apps/ingest/src/transform/pipeline-registry.ts && git commit -m "feat(ingest): project matchup baselines to firestore

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 10: Adding MatchupBaselineQueries
**Files:** `packages/db/src/queries/matchup-baselines.ts`, `packages/db/src/queries/matchup-baselines-firestore.ts`, `packages/db/src/index.ts`

### Edit 10.1: Add MatchupBaselineQueries service interface
**File:** `packages/db/src/queries/matchup-baselines.ts`

New file contents:
```ts
import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

export interface MatchupBaselineDoc {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}

export interface MatchupBaselineQueries {
  readonly listForArchetype: (archetype: string) => Effect.Effect<readonly MatchupBaselineDoc[], FirestoreInfraError>;
}

export const MatchupBaselineQueries = Context.GenericTag<MatchupBaselineQueries>(
  "@pokedojo/MatchupBaselineQueries",
);

export type MatchupBaselineQueryError = FirestoreInfraError;
```

### Edit 10.2: Add Firestore-backed MatchupBaselineQueries implementation
**File:** `packages/db/src/queries/matchup-baselines-firestore.ts`

New file contents:
```ts
import { Effect, Layer, Schema } from "effect";

import type { MatchupBaselineDoc } from "./matchup-baselines.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError } from "./errors.js";
import { MatchupBaselineQueries } from "./matchup-baselines.js";

const COLLECTION = "matchup_baselines";

const MatchupBaselineDocSchema = Schema.Struct({
  archetype: Schema.String,
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  matchCount: Schema.Number,
  opponentArchetype: Schema.String,
  winPct: Schema.Number,
});

const decodeBaseline = Schema.decodeUnknownEither(MatchupBaselineDocSchema, { onExcessProperty: "ignore" });

export const makeMatchupBaselineQueries = (db: FirebaseFirestore.Firestore): MatchupBaselineQueries => ({
  listForArchetype: (archetype) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("matchupBaselines.listForArchetype", err),
      try: async () => {
        const snapshot = await db.collection(COLLECTION).where("archetype", "==", archetype).get();
        const baselines: MatchupBaselineDoc[] = [];
        for (const doc of snapshot.docs) {
          const result = decodeBaseline(doc.data());
          if (result._tag === "Right") baselines.push(result.right);
        }
        return baselines.sort((a, b) => a.opponentArchetype.localeCompare(b.opponentArchetype));
      },
    }),
});

export const MatchupBaselineQueriesLive = Layer.effect(
  MatchupBaselineQueries,
  Effect.map(FirestoreClient, ({ db }) => makeMatchupBaselineQueries(db)),
);

export const MatchupBaselineQueriesLayer = Layer.provide(
  MatchupBaselineQueriesLive,
  FirestoreClientLive,
);
```

### Edit 10.3: Export MatchupBaselineQueries live layers
**File:** `packages/db/src/index.ts`
old_str:
```ts
export { ArchetypeProfileQueriesLayer, ArchetypeProfileQueriesLive } from './queries/archetype-profiles-firestore.js';

export { ArchetypeProfileQueries } from './queries/archetype-profiles.js';
export type { ArchetypeProfileDoc, ArchetypeProfileQueryError } from './queries/archetype-profiles.js';
```
new_str:
```ts
export { ArchetypeProfileQueriesLayer, ArchetypeProfileQueriesLive } from './queries/archetype-profiles-firestore.js';
export { MatchupBaselineQueriesLayer, MatchupBaselineQueriesLive, makeMatchupBaselineQueries } from './queries/matchup-baselines-firestore.js';

export { ArchetypeProfileQueries } from './queries/archetype-profiles.js';
export type { ArchetypeProfileDoc, ArchetypeProfileQueryError } from './queries/archetype-profiles.js';
export { MatchupBaselineQueries } from './queries/matchup-baselines.js';
export type { MatchupBaselineDoc, MatchupBaselineQueryError } from './queries/matchup-baselines.js';
```

### Test: typecheck DB package
```bash
pnpm --filter @pokedojo/db typecheck
# Expected: PASS.
```

### Commit
```bash
git add packages/db/src/queries/matchup-baselines.ts packages/db/src/queries/matchup-baselines-firestore.ts packages/db/src/index.ts && git commit -m "feat(db): add matchup baseline queries

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 11: Auto-detecting players in add-game flow
**Files:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

### Edit 11.1: Add detection imports and state
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import { WorkspaceStore } from "@pokedojo/logic";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { Effect, Option } from "effect";
```
new_str:
```ts
import { WorkspaceStore } from "@pokedojo/logic";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { Effect, Either, Option } from "effect";
```

### Edit 11.2: Add ambiguous picker state after form state
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const [formName, setFormName] = useState("");
  const [formDecklist, setFormDecklist] = useState("");
  const [formNotes, setFormNotes] = useState("");
```
new_str:
```ts
  const [formName, setFormName] = useState("");
  const [formDecklist, setFormDecklist] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [ambiguousPlayers, setAmbiguousPlayers] = useState<null | {
    readonly names: readonly string[];
    readonly rawLog: string;
  }>(null);
```

### Edit 11.3: Replace add-game submit logic with detection-first flow
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const handleAddGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const opponentName = String(form.get("opponentName") ?? "").trim() || "Unknown opponent";
    const rawLog = String(form.get("rawLog") ?? "");
    const selfHandle = String(form.get("selfHandle") ?? "").trim() || "cdierkens";
    if (rawLog.trim().length === 0) return;
    const game = await addGame(deck.id, deck.currentVersionId, opponentName, rawLog, selfHandle);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };
```
new_str:
```ts
  const handleAddGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const rawLog = String(form.get("rawLog") ?? "");
    if (rawLog.trim().length === 0) return;

    const parsed = await Effect.runPromise(parseBattleLog(rawLog));
    const detected = detectPlayers(parsed);
    if (Either.isLeft(detected)) {
      if (detected.left.reason === "ambiguous") {
        setAmbiguousPlayers({ names: collectPlayerNamesForPicker(parsed), rawLog });
      }
      return;
    }

    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName: detected.right.localPlayerName,
      opponentName: detected.right.opponentName,
      rawLog,
    });
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleResolveAmbiguous = async (localPlayerName: string) => {
    if (ambiguousPlayers === null) return;
    const opponentName = ambiguousPlayers.names.find((name) => name !== localPlayerName) ?? "Unknown opponent";
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName,
      opponentName,
      rawLog: ambiguousPlayers.rawLog,
    });
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };
```

### Edit 11.4: Drop manual self/opponent fields and render ambiguous picker
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```tsx
        {showAddGame && (
          <form className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface-raised p-6" onSubmit={handleAddGame}>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="self-handle">Your handle</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  defaultValue="cdierkens"
                  id="self-handle"
                  name="selfHandle"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="opponent-name">Opponent name</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  id="opponent-name"
                  name="opponentName"
                  placeholder="Unknown opponent"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" htmlFor="raw-log">Paste game log</label>
              <textarea
                className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2 font-mono text-xs"
                id="raw-log"
                name="rawLog"
                placeholder="Setup&#10;X chose tails for the opening coin flip.&#10;..."
                required
                rows={10}
              />
            </div>
            <button
              className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
              type="submit"
            >
              Parse & save
            </button>
          </form>
        )}
```
new_str:
```tsx
        {showAddGame && (
          <form className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface-raised p-6" onSubmit={handleAddGame}>
            <div>
              <label className="block text-sm font-medium mb-1" htmlFor="raw-log">Paste game log</label>
              <textarea
                className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2 font-mono text-xs"
                id="raw-log"
                name="rawLog"
                placeholder="Setup&#10;X chose tails for the opening coin flip."
                required
                rows={10}
              />
            </div>
            {ambiguousPlayers !== null && (
              <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm">
                <p className="font-medium text-yellow-700 dark:text-yellow-300">Which player are you?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ambiguousPlayers.names.map((name) => (
                    <button
                      className="rounded-lg border border-border/50 bg-surface-raised px-3 py-1.5 hover:border-brand/50"
                      key={name}
                      onClick={() => void handleResolveAmbiguous(name)}
                      type="button"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
              type="submit"
            >
              Parse & save
            </button>
          </form>
        )}
```

### Edit 11.5: Replace addGame signature and stored fields
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
async function addGame(
  deckId: string,
  deckVersionId: string,
  opponentName: string,
  rawLog: string,
  selfHandle: string,
): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(rawLog, { localPlayerName: selfHandle }));
  const summary = deriveGameSummary(parsed, { localPlayerName: selfHandle });
```
new_str:
```ts
async function addGame(args: {
  readonly deckId: string;
  readonly deckVersionId: string;
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly rawLog: string;
}): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName }));
  const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
```

### Edit 11.6: Update new game object fields
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const game: Game = {
    createdAt: now,
    deckId,
    deckVersionId,
    id: gameId,
    opponentName,
    rawLog,
    summary,
  };
```
new_str:
```ts
  const game: Game = {
    createdAt: now,
    deckId: args.deckId,
    deckVersionId: args.deckVersionId,
    id: gameId,
    localPlayerName: args.localPlayerName,
    opponentArchetype: null,
    opponentArchetypeDetected: null,
    opponentName: args.opponentName,
    rawLog: args.rawLog,
    summary,
  };
```

### Edit 11.7: Add player-name picker helper
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
function summariesEqual(
  a: Game["summary"],
  b: Game["summary"],
): boolean {
```
new_str:
```ts
function collectPlayerNamesForPicker(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

function summariesEqual(
  a: Game["summary"],
  b: Game["summary"],
): boolean {
```

### Test: typecheck web route
```bash
pnpm --filter web typecheck
# Expected after edits: PASS.
```

### Commit
```bash
git add apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx && git commit -m "feat(web): auto-detect game log players

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 12: Backfilling detected game metadata and removing hardcoded local player
**Files:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`

### Edit 12.1: Extend stale-summary refresh to backfill detected players
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
            const parseOpt = yield* Effect.option(
              parseBattleLog(game.rawLog, { localPlayerName: "cdierkens" }),
            );
            if (Option.isNone(parseOpt)) return game;
            const nextSummary = deriveGameSummary(parseOpt.value, { localPlayerName: "cdierkens" });
            if (summariesEqual(game.summary, nextSummary)) return game;
            const next: Game = { ...game, summary: nextSummary };
```
new_str:
```ts
            const preparseOpt = yield* Effect.option(parseBattleLog(game.rawLog));
            if (Option.isNone(preparseOpt)) return game;
            const detected = detectPlayers(preparseOpt.value);
            if (Either.isLeft(detected)) return game;
            const parseOpt = yield* Effect.option(
              parseBattleLog(game.rawLog, { localPlayerName: detected.right.localPlayerName }),
            );
            if (Option.isNone(parseOpt)) return game;
            const nextSummary = deriveGameSummary(parseOpt.value, { localPlayerName: detected.right.localPlayerName });
            if (
              summariesEqual(game.summary, nextSummary) &&
              game.localPlayerName === detected.right.localPlayerName &&
              game.opponentName === detected.right.opponentName
            ) return game;
            const next: Game = {
              ...game,
              localPlayerName: detected.right.localPlayerName,
              opponentName: detected.right.opponentName,
              summary: nextSummary,
            };
```

### Edit 12.2: Include first KO in summary equality
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
    a.winner === b.winner &&
    a.turnCount === b.turnCount &&
```
new_str:
```ts
    a.winner === b.winner &&
    a.firstKnockoutBy === b.firstKnockoutBy &&
    a.turnCount === b.turnCount &&
```

### Edit 12.3: Import detectPlayers in game detail route
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
old_str:
```ts
import { WorkspaceStore } from "@pokedojo/logic";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
```
new_str:
```ts
import { WorkspaceStore } from "@pokedojo/logic";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
```

### Edit 12.4: Remove hardcoded cdierkens from game detail parsing
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
old_str:
```ts
  const battleLog = await Effect.runPromise(
    parseBattleLog(raw.game.rawLog, { localPlayerName: "cdierkens" }),
  );
```
new_str:
```ts
  const localPlayerName = raw.game.localPlayerName ?? await detectLocalPlayerName(raw.game.rawLog);
  const battleLog = await Effect.runPromise(
    parseBattleLog(raw.game.rawLog, { localPlayerName }),
  );
```

### Edit 12.5: Add detection fallback helper
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
old_str:
```ts
function phaseTitle(phase: Phase): string {
```
new_str:
```ts
async function detectLocalPlayerName(rawLog: string): Promise<string> {
  const parsed = await Effect.runPromise(parseBattleLog(rawLog));
  const detected = detectPlayers(parsed);
  if (detected._tag === "Right") return detected.right.localPlayerName;
  return "";
}

function phaseTitle(phase: Phase): string {
```

### Test: typecheck web route
```bash
pnpm --filter web typecheck
# Expected: PASS.
```

### Commit
```bash
git add apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx && git commit -m "fix(web): backfill detected game metadata

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 13: Adding archetype suggestion and confirmation
**Files:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`

### Edit 13.1: Add profile loader imports to deck route
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import type { BattleLog, Deck, DeckVersion, Game } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
```
new_str:
```ts
import type { ArchetypeProfileDoc } from "@pokedojo/db";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import type { LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
```

### Edit 13.2: Add archetype detection imports to deck route
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
```
new_str:
```ts
import { collectOpponentCardNames, detectOpponentArchetype } from "@pokedojo/logic/src/game-log/detect-archetype";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
```

### Edit 13.3: Use loader data in deck component
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import { Link, useNavigate, useParams } from "react-router";
```
new_str:
```ts
import { Link, useLoaderData, useNavigate, useParams } from "react-router";
```

### Edit 13.4: Read profiles in component
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
export default function DeckDetail() {
  const params = useParams();
```
new_str:
```ts
export default function DeckDetail() {
  const { profiles } = useLoaderData<typeof loader>();
  const params = useParams();
```

### Edit 13.5: Pass profiles to addGame
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName: detected.right.localPlayerName,
      opponentName: detected.right.opponentName,
      rawLog,
    });
```
new_str:
```ts
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName: detected.right.localPlayerName,
      opponentName: detected.right.opponentName,
      profiles,
      rawLog,
    });
```

### Edit 13.6: Pass profiles to ambiguous resolution
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName,
      opponentName,
      rawLog: ambiguousPlayers.rawLog,
    });
```
new_str:
```ts
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName,
      opponentName,
      profiles,
      rawLog: ambiguousPlayers.rawLog,
    });
```

### Edit 13.7: Add archetype select to game rows
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```tsx
                <button
                  aria-label="Delete game"
                  className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
```
new_str:
```tsx
                <select
                  aria-label="Opponent archetype"
                  className="ml-4 rounded-lg border border-border/50 bg-surface-sunken px-2 py-1 text-sm"
                  onChange={(event) => void confirmOpponentArchetype(game.id, event.target.value, refresh)}
                  value={game.opponentArchetype ?? "unknown"}
                >
                  <option value="unknown">Unknown</option>
                  {game.opponentArchetypeDetected !== null && (
                    <option value={game.opponentArchetypeDetected}>{game.opponentArchetypeDetected} (detected)</option>
                  )}
                  {profiles.map((profile) => (
                    <option key={profile.archetype} value={profile.archetype}>{profile.archetype}</option>
                  ))}
                </select>
                <button
                  aria-label="Delete game"
                  className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
```

### Edit 13.8: Replace loader to supply profiles
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
export async function loader({ request }: { request: Request }) {
  await requireFlag("workshop", request);
  return null;
}
```
new_str:
```ts
export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("workshop", request);
  const profiles = await Effect.runPromise(
    Effect.gen(function* () {
      const queries = yield* ArchetypeProfileQueries;
      return yield* queries.listAll();
    }).pipe(Effect.provide(ArchetypeProfileQueriesLayer)),
  );
  return { profiles };
}
```

### Edit 13.9: Extend addGame args and calculate detected archetype
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly rawLog: string;
}): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName }));
  const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
```
new_str:
```ts
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly profiles: readonly ArchetypeProfileDoc[];
  readonly rawLog: string;
}): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName }));
  const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
  const opponentCardNames = collectOpponentCardNames(parsed, args.opponentName);
  const detectedArchetype = detectOpponentArchetype({ opponentCardNames, profiles: args.profiles })[0]?.archetype ?? null;
```

### Edit 13.10: Store detected archetype on new game
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
    localPlayerName: args.localPlayerName,
    opponentArchetype: null,
    opponentArchetypeDetected: null,
```
new_str:
```ts
    localPlayerName: args.localPlayerName,
    opponentArchetype: null,
    opponentArchetypeDetected: detectedArchetype,
```

### Edit 13.11: Add confirm helper
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
async function deleteGame(id: string): Promise<void> {
```
new_str:
```ts
async function confirmOpponentArchetype(
  gameId: string,
  value: string,
  refresh: () => Promise<void>,
): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const gameOpt = yield* store.getGame(gameId);
      if (Option.isNone(gameOpt)) return;
      yield* store.saveGame({
        ...gameOpt.value,
        opponentArchetype: value === "unknown" ? null : value,
      });
    }),
  );
  await refresh();
}

async function deleteGame(id: string): Promise<void> {
```

### Edit 13.12: Add archetype field to detail header
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`
old_str:
```tsx
          <p className="text-sm text-content-subtle mt-1">
            {new Date(game.createdAt).toLocaleString()}
          </p>
```
new_str:
```tsx
          <p className="text-sm text-content-subtle mt-1">
            {new Date(game.createdAt).toLocaleString()}
          </p>
          <p className="text-sm text-content-subtle mt-1">
            Archetype: {game.opponentArchetype ?? game.opponentArchetypeDetected ?? "Unknown"}
          </p>
```

### Test: typecheck web app
```bash
pnpm --filter web typecheck
# Expected: PASS.
```

### Commit
```bash
git add apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx && git commit -m "feat(web): suggest and confirm opponent archetypes

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 14: Rendering the matchup dossier table
**Files:** `apps/web/app/features/workshop/MatchupDossierTable.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

### Edit 14.1: Add dossier table component
**File:** `apps/web/app/features/workshop/MatchupDossierTable.tsx`

New file contents:
```tsx
import type { MatchupRow } from "@pokedojo/logic/src/workshop/matchup-dossier";

import { Link } from "react-router";

export function MatchupDossierTable({ deckId, rows }: {
  readonly deckId: string;
  readonly rows: readonly MatchupRow[];
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-6 text-sm text-content-subtle">
        No tagged games yet. Confirm opponent archetypes to build the matchup dossier.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border/50 bg-surface-raised">
      <table className="w-full text-sm">
        <thead className="bg-surface-sunken text-left text-xs uppercase tracking-wide text-content-subtle">
          <tr>
            <th className="px-4 py-3">Matchup</th>
            <th className="px-4 py-3">Your record</th>
            <th className="px-4 py-3">Expected</th>
            <th className="px-4 py-3">Avg turns</th>
            <th className="px-4 py-3">First KO</th>
            <th className="px-4 py-3">Games</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const total = row.wins + row.losses + row.unfinished;
            return (
              <tr className="border-t border-border/40" key={row.opponentArchetype ?? "unknown"}>
                <td className="px-4 py-3 font-medium">{row.opponentArchetype ?? "Unknown"}</td>
                <td className="px-4 py-3">{row.wins}–{row.losses}{row.unfinished > 0 ? `–${String(row.unfinished)}` : ""}</td>
                <td className="px-4 py-3">{expectedLabel(row)}</td>
                <td className="px-4 py-3">{row.avgTurnCount}</td>
                <td className="px-4 py-3">you ({row.firstKoBySelf}/{total})</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    {row.gameIds.map((gameId) => (
                      <Link className="text-brand hover:underline" key={gameId} to={`/toolbelt/workshop/${deckId}/${gameId}`}>
                        {gameId}
                      </Link>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function expectedLabel(row: MatchupRow): string {
  if (row.expectedWinPct === null || row.baselineMatchCount === null) return "—";
  return `${String(row.expectedWinPct)}% (n=${String(row.baselineMatchCount)})`;
}
```

### Edit 14.2: Add baseline loader imports and logic helpers
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
```
new_str:
```ts
import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
import { buildMatchupDossier } from "@pokedojo/logic/src/workshop/matchup-dossier";
import { resolveLineage } from "@pokedojo/logic/src/workshop/lineage";
```

### Edit 14.3: Import table component
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
import { runWorkshop } from "~/lib/run-workshop";
```
new_str:
```ts
import { MatchupDossierTable } from "~/features/workshop/MatchupDossierTable";
import { runWorkshop } from "~/lib/run-workshop";
```

### Edit 14.4: Add decks to local load result
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
interface LoadResult {
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly games: readonly Game[];
}
```
new_str:
```ts
interface LoadResult {
  readonly allDecks: readonly Deck[];
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly games: readonly Game[];
}
```

### Edit 14.5: Read baselines from loader data
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const { profiles } = useLoaderData<typeof loader>();
```
new_str:
```ts
  const { baselines, profiles } = useLoaderData<typeof loader>();
```

### Edit 14.6: Compute dossier rows after data loaded
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const { deck, games } = data;
```
new_str:
```ts
  const { allDecks, deck, games } = data;
  const lineage = resolveLineage(deck.id, allDecks);
  const lineageDeckIds = new Set(lineage.decks.map((lineageDeck) => lineageDeck.id));
  const dossierRows = buildMatchupDossier({
    baselines,
    deckArchetype: deck.archetype,
    games: games.filter((game) => lineageDeckIds.has(game.deckId)),
  });
```

### Edit 14.7: Render dossier before games list
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```tsx
      <div className="border-t border-border/30 pt-8">
        <div className="flex items-center justify-between mb-4">
```
new_str:
```tsx
      <section className="border-t border-border/30 pt-8 mb-8">
        <div className="mb-4">
          <h2 className="text-2xl font-bold">Matchup dossier</h2>
          <p className="text-sm text-content-subtle mt-1">Aggregated across this deck lineage. Records under 10 games are shown as raw wins and losses.</p>
        </div>
        <MatchupDossierTable deckId={deck.id} rows={dossierRows} />
      </section>

      <div className="border-t border-border/30 pt-8">
        <div className="flex items-center justify-between mb-4">
```

### Edit 14.8: Loader returns profiles and all baselines
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
  const profiles = await Effect.runPromise(
    Effect.gen(function* () {
      const queries = yield* ArchetypeProfileQueries;
      return yield* queries.listAll();
    }).pipe(Effect.provide(ArchetypeProfileQueriesLayer)),
  );
  return { profiles };
}
```
new_str:
```ts
  const data = await Effect.runPromise(
    Effect.gen(function* () {
      const profileQueries = yield* ArchetypeProfileQueries;
      const profiles = yield* profileQueries.listAll();
      const baselineQueries = yield* MatchupBaselineQueries;
      const baselineLists = yield* Effect.all(
        profiles.map((profile) => baselineQueries.listForArchetype(profile.archetype)),
        { concurrency: 4 },
      );
      return { baselines: baselineLists.flat(), profiles };
    }).pipe(
      Effect.provide(ArchetypeProfileQueriesLayer),
      Effect.provide(MatchupBaselineQueriesLayer),
    ),
  );
  return data;
}
```

### Edit 14.9: Load all decks and lineage games from local store
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
      const stored = yield* store.listGamesForDeck(deckId);
```
new_str:
```ts
      const allDecks = yield* store.listDecks;
      const lineage = resolveLineage(deckId, allDecks);
      const lineageDecks = lineage.decks.length === 0 ? [Option.getOrThrow(deckOpt)] : lineage.decks;
      const stored = (yield* Effect.all(lineageDecks.map((lineageDeck) => store.listGamesForDeck(lineageDeck.id)))).flat();
```

### Edit 14.10: Return all decks from load
**File:** `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
old_str:
```ts
      return {
        currentVersion,
        deck: Option.getOrThrow(deckOpt),
        games: refreshed,
      };
```
new_str:
```ts
      return {
        allDecks,
        currentVersion,
        deck: Option.getOrThrow(deckOpt),
        games: refreshed,
      };
```

### Test: typecheck web app
```bash
pnpm --filter web typecheck
# Expected: PASS.
```

### Commit
```bash
git add apps/web/app/features/workshop/MatchupDossierTable.tsx apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx && git commit -m "feat(web): render matchup dossier table

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 15: Adding CLI matchup dossier parity
**Files:** `scripts/commands/workshop.ts`, `scripts/cli.ts`

### Edit 15.1: Add CLI imports for DB reads and pure helpers
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
import { Args, Command, Options } from "@effect/cli";
import { WorkspaceStore } from "@pokedojo/logic";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import type { Deck, DeckVersion } from "@pokedojo/types";
import { WorkspaceStoreFileSystemLayer } from "@pokedojo/db/workspace/filesystem";
```
new_str:
```ts
import { Args, Command, Options } from "@effect/cli";
import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
import { collectOpponentCardNames, detectOpponentArchetype } from "@pokedojo/logic/src/game-log/detect-archetype";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { buildMatchupDossier } from "@pokedojo/logic/src/workshop/matchup-dossier";
import { resolveLineage } from "@pokedojo/logic/src/workshop/lineage";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import { WorkspaceStoreFileSystemLayer } from "@pokedojo/db/workspace/filesystem";
```

### Edit 15.2: Provide Firestore query layers to workshop CLI commands
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
const WorkshopLayer = Layer.mergeAll(WorkspaceStoreFileSystemLayer);
```
new_str:
```ts
const WorkshopLayer = Layer.mergeAll(
  WorkspaceStoreFileSystemLayer,
  ArchetypeProfileQueriesLayer,
  MatchupBaselineQueriesLayer,
);
```

### Edit 15.3: Make self handle optional override instead of defaulting to cdierkens
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
const selfHandleOption = Options.text("self-handle").pipe(
  Options.withDefault("cdierkens"),
  Options.withDescription("Your TCG Live handle for parsing game logs"),
);
```
new_str:
```ts
const selfHandleOption = Options.text("self-handle").pipe(
  Options.optional,
  Options.withDescription("Your TCG Live handle override for ambiguous game logs"),
);
```

### Edit 15.4: Remove regex-based opponent helper block
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
function extractOpponentHandle(source: string, selfHandle: string): string | null {
  const actors = new Set<string>();
  const addActor = (actor: string | undefined) => {
    if (actor === undefined) return;
    const trimmed = actor.trim();
    if (trimmed.length > 0 && trimmed !== selfHandle) actors.add(trimmed);
  };

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    const turn = /^(.+?)['’]s Turn # \d+$/u.exec(line);
    addActor(turn?.[1]);
    const leading = /^(\S+) (?:attached|chose|decided|discarded|drew|ended|evolved|moved|played|put|retreated|shuffled|took)\b/u.exec(line);
    addActor(leading?.[1]);
    const possessive = /^(\S+?)['’]s .+? (?:is|used|was)\b/u.exec(line);
    addActor(possessive?.[1]);
  }

  if (actors.size !== 1) return null;
  for (const actor of actors) return actor;
  return null;
}

function opponentNameForGame(
  explicitOpponent: Option.Option<string>,
  source: string,
  selfHandle: string,
): string {
  const explicit = optionValue(explicitOpponent)?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
  return extractOpponentHandle(source, selfHandle) ?? "Unknown opponent";
}
```
new_str:
```ts
function opponentNameFromOverride(
  explicitOpponent: Option.Option<string>,
  detectedOpponent: string,
): string {
  const explicit = optionValue(explicitOpponent)?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
  return detectedOpponent;
}
```

### Edit 15.5: Add CLI dossier printer helpers before deck command export
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
export const deckCommand = Command.make("deck").pipe(
  Command.withDescription("Manage Workshop decks"),
```
new_str:
```ts
const deckMatchupsCommand = Command.make("matchups", { ref: deckRefArg }).pipe(
  Command.withDescription("Print matchup dossier rows for a deck lineage"),
  Command.withHandler(({ ref }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deck = yield* resolveDeck(ref);
      const allDecks = yield* store.listDecks;
      const lineage = resolveLineage(deck.id, allDecks);
      const lineageDecks = lineage.decks.length === 0 ? [deck] : lineage.decks;
      const games = (yield* Effect.all(lineageDecks.map((lineageDeck) => store.listGamesForDeck(lineageDeck.id)))).flat();
      const baselineQueries = yield* MatchupBaselineQueries;
      const baselines = deck.archetype === null ? [] : yield* baselineQueries.listForArchetype(deck.archetype);
      const rows = buildMatchupDossier({ baselines, deckArchetype: deck.archetype, games });
      printMatchupRows(rows);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

export const deckCommand = Command.make("deck").pipe(
  Command.withDescription("Manage Workshop decks"),
```

### Edit 15.6: Add deck matchups subcommand
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
    deckListCommand,
    deckSaveCommand,
```
new_str:
```ts
    deckListCommand,
    deckMatchupsCommand,
    deckSaveCommand,
```

### Edit 15.7: Replace game save handler with detect-first flow and archetype tagging
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
      const rawLog = yield* readStdin();
      const parsed = yield* parseBattleLog(rawLog, { localPlayerName: selfHandle }).pipe(
        Effect.mapError((err) => new Error(err.message)),
      );
      const summary = deriveGameSummary(parsed, { localPlayerName: selfHandle });
      const now = Date.now();
      const gameId = nowId("game", now);
      yield* (yield* WorkspaceStore).saveGame({
        createdAt: now,
        deckId: targetDeck.id,
        deckVersionId: targetDeck.currentVersionId,
        id: gameId,
        opponentName: opponentNameForGame(opponent, rawLog, selfHandle),
        rawLog,
        summary,
      });
```
new_str:
```ts
      const rawLog = yield* readStdin();
      const preparse = yield* parseBattleLog(rawLog).pipe(
        Effect.mapError((err) => new Error(err.message)),
      );
      const detected = detectPlayers(preparse);
      const overrideSelf = optionValue(selfHandle);
      if (detected._tag === "Left" && overrideSelf === null) {
        return yield* Effect.fail(new Error(`Player detection failed: ${detected.left.reason}. Re-run with --self-handle and optional --opponent.`));
      }
      const localPlayerName = detected._tag === "Right" ? detected.right.localPlayerName : overrideSelf ?? "";
      const detectedOpponent = detected._tag === "Right"
        ? detected.right.opponentName
        : optionValue(opponent) ?? "Unknown opponent";
      const opponentName = opponentNameFromOverride(opponent, detectedOpponent);
      const parsed = yield* parseBattleLog(rawLog, { localPlayerName }).pipe(
        Effect.mapError((err) => new Error(err.message)),
      );
      const summary = deriveGameSummary(parsed, { localPlayerName });
      const profileQueries = yield* ArchetypeProfileQueries;
      const profiles = yield* profileQueries.listAll();
      const opponentCardNames = collectOpponentCardNames(parsed, opponentName);
      const opponentArchetypeDetected = detectOpponentArchetype({ opponentCardNames, profiles })[0]?.archetype ?? null;
      const now = Date.now();
      const gameId = nowId("game", now);
      yield* (yield* WorkspaceStore).saveGame({
        createdAt: now,
        deckId: targetDeck.id,
        deckVersionId: targetDeck.currentVersionId,
        id: gameId,
        localPlayerName,
        opponentArchetype: null,
        opponentArchetypeDetected,
        opponentName,
        rawLog,
        summary,
      });
```

### Edit 15.8: Extend game list output with archetype tag
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
          game.opponentName,
          `${game.summary.prizesByPlayer.self}-${game.summary.prizesByPlayer.opponent}`,
```
new_str:
```ts
          game.opponentName,
          game.opponentArchetype ?? game.opponentArchetypeDetected ?? "—",
          `${game.summary.prizesByPlayer.self}-${game.summary.prizesByPlayer.opponent}`,
```

### Edit 15.9: Add printMatchupRows helper at end of file before export const gameCommand
**File:** `scripts/commands/workshop.ts`
old_str:
```ts
export const gameCommand = Command.make("game").pipe(
```
new_str:
```ts
function printMatchupRows(rows: readonly ReturnType<typeof buildMatchupDossier>[number][]): void {
  console.log(["matchup", "record", "expected", "avg_turns", "first_ko_you", "games"].join("\t"));
  for (const row of rows) {
    const record = `${String(row.wins)}-${String(row.losses)}${row.unfinished > 0 ? `-${String(row.unfinished)}` : ""}`;
    const expected = row.expectedWinPct === null || row.baselineMatchCount === null
      ? "—"
      : `${String(row.expectedWinPct)}% (n=${String(row.baselineMatchCount)})`;
    console.log([
      row.opponentArchetype ?? "Unknown",
      record,
      expected,
      String(row.avgTurnCount),
      `${String(row.firstKoBySelf)}/${String(row.gameIds.length)}`,
      row.gameIds.join(","),
    ].join("\t"));
  }
}

export const gameCommand = Command.make("game").pipe(
```

### Edit 15.10: No change needed in CLI root
**File:** `scripts/cli.ts`
old_str:
```ts
import { deckCommand, gameCommand } from "./commands/workshop.js";
```
new_str:
```ts
import { deckCommand, gameCommand } from "./commands/workshop.js";
```

### Test: typecheck root CLI and exercise help
```bash
pnpm typecheck && pnpm ops deck --help
# Expected: typecheck PASS and help output includes matchups.
```

### Commit
```bash
git add scripts/commands/workshop.ts scripts/cli.ts && git commit -m "feat(cli): add matchup dossier commands

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Final validation
After all 15 tasks are applied and committed, run:
```bash
pnpm --filter @pokedojo/types test && pnpm --filter @pokedojo/logic test && pnpm --filter @pokedojo/db typecheck && pnpm --filter @pokedojo/ingest test && pnpm --filter web typecheck && pnpm typecheck
# Expected: all commands PASS.
```

## Risks and uncertainties
- Limitless matchup page markup may differ from the fixture. The parser intentionally accepts plain table rows with Deck, Win Rate, and Matches columns; if the real page uses a client-side table or different cell order, Task 8 will need a fixture update after inspecting live HTML.
- The spec says the source is bounded by `archetype_profiles`, but current source discovery has no Firestore dependency. This plan uses explicit `params.archetypes` for the source and relies on scheduler/operator input; the transformer and app read path remain Firestore-backed.
- The web app stores decks and games in browser IndexedDB, so server loaders cannot know the current deck before hydration. This plan loads baselines for every profile and filters client-side by `deck.archetype`.
