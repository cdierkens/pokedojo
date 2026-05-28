# Play Like a Pro — Decision Trainer v2

## Overview

A turn-by-turn replay simulator where the player IS the winning pro, making action-by-action decisions from real tournament VODs. One turn = one scenario. The player clicks cards and selects actions in sequence; wrong plays snap back with an explanation overlay.

## Design Decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Format | One unified format — interactive turn replay |
| 2 | Pacing | Difficulty-gated — beginners see fewer action steps, advanced see all |
| 3 | Visuals | Existing Board/Card/HandViewer components (TCGDex images) |
| 4 | Interaction (MVP) | Click-to-select (drag-drop is future polish) |
| 5 | Wrong play | Snap-back + explanation overlay → auto-advance correct action |
| 6 | Pass/End Turn | Always visible as a button (avoids telegraphing when pass is correct) |
| 7 | Card ID resolution | Decklists parsed at ingest → embedded card IDs. LLM uses decklists for validation |
| 8 | Scenario scope | One turn = one scenario |
| 9 | Gym placement | Own Gym ("Play Like a Pro") inside The Lab |
| 10 | Alternatives | Real cards from game state + LLM explains why right/wrong |
| 11 | Board state | XState machine — pipeline produces initial state + action-events |
| 12 | XState scope | Replay-only (match player action to pro action, no rules engine) |
| 13 | MVP cut | Click-to-select + static board updates + end-to-end pipeline loop |
| 14 | Player POV | Always plays as the match winner |

---

## Data Model

### New Schema: `ProReplayScenario`

Lives in `@pokedojo/types`. Replaces the existing `DecisionScenarioSchema` for this feature.

```typescript
// === Card Reference ===
const CardRefSchema = S.Struct({
  cardId: S.String,    // TCGDex ID e.g. "sv6-92"
  name: S.String,      // Display name e.g. "Dragapult ex"
});

// === Board State (enhanced with card refs) ===
const ReplayBoardStateSchema = S.Struct({
  active: CardRefSchema,
  bench: S.Array(CardRefSchema),
  deckCount: S.Number,
  discard: S.Array(CardRefSchema),
  energyAttached: S.Array(S.Struct({
    cardId: S.String,      // energy card ID
    attachedTo: S.String,  // pokemon card ID it's attached to
  })),
  hand: S.Array(CardRefSchema),
  prizes: S.Number,
  stadium: S.optional(S.Union(CardRefSchema, S.Null)),
});

// === Action Event (XState event) ===
const ActionEventSchema = S.Struct({
  type: S.Literal(
    "PLAY_POKEMON",      // bench a basic or evolve
    "PLAY_SUPPORTER",    // play a supporter card
    "PLAY_ITEM",         // play an item card
    "PLAY_TOOL",         // attach a tool
    "PLAY_STADIUM",      // play a stadium
    "ATTACH_ENERGY",     // attach energy to a pokemon
    "USE_ABILITY",       // activate an ability
    "ATTACK",            // declare an attack
    "RETREAT",           // retreat active pokemon
    "PASS",              // explicitly skip/end turn
  ),
  cardId: S.optional(S.String),      // the card being played/used
  targetId: S.optional(S.String),    // target pokemon (for attach, evolve, tool)
  attackName: S.optional(S.String),  // for ATTACK events
  detail: S.optional(S.String),      // extra context (e.g. which pokemon retreats to)
});

// === Action Step (one decision point in the turn) ===
const ActionStepSchema = S.Struct({
  actionIndex: S.Number,               // position in the turn sequence
  correctAction: ActionEventSchema,     // what the pro actually did
  boardAfter: ReplayBoardStateSchema,   // board state AFTER this action resolves
  difficulty: S.Literal("beginner", "intermediate", "advanced"),
  explanation: S.Struct({
    why: S.String,                       // why this was the right play
    alternatives: S.Array(S.Struct({
      action: ActionEventSchema,         // what else you could have done
      reasoning: S.String,               // why it's suboptimal
    })),
  }),
});

// === Pro Replay Scenario (top-level, one turn) ===
const ProReplayScenarioSchema = S.Struct({
  // Identity
  slug: S.String,
  title: S.String,
  description: S.String,
  gymSlug: S.Literal("play-like-a-pro"),

  // Source metadata
  sourceMatch: S.Struct({
    eventName: S.String,
    stage: S.String,
    playerA: S.String,
    playerB: S.String,
    winner: S.String,
    deckA: S.String,
    deckB: S.String,
  }),
  turnNumber: S.Number,
  winnerSide: S.Literal("a", "b"),  // which player (a or b) won

  // Decklists (for card resolution & context)
  decklists: S.Struct({
    player: S.Array(CardRefSchema),  // winner's decklist
    opponent: S.Array(CardRefSchema),
  }),

  // Initial state (before any actions this turn)
  initialBoard: S.Struct({
    player: ReplayBoardStateSchema,
    opponent: ReplayBoardStateSchema,
    opponentHandCount: S.Number,
  }),

  // The action sequence (ordered)
  actions: S.Array(ActionStepSchema),

  // Pipeline metadata
  runId: S.String,
  sourceItemId: S.String,
  generatedAt: S.String,
  difficulty: S.Literal("beginner", "intermediate", "advanced"),
});
```

### Key Design Notes

1. **`CardRefSchema`** — Every card carries both `cardId` (for rendering) and `name` (for display/accessibility). Resolved at ingest time from decklists.

2. **`ActionStepSchema.boardAfter`** — Full board snapshot after each action. This lets XState validate transitions and the UI render without client-side mutation logic.

3. **`difficulty` at action level AND scenario level** — Scenario-level difficulty is the highest difficulty action in the turn. Action-level difficulty gates which steps are shown at each pacing level.

4. **`winnerSide`** — Tells the UI which side's perspective to render as "player."

5. **`decklists`** — Embedded in the scenario for offline play and card reference lookup.

---

## XState Machine: `proReplayMachine`

Replaces the existing `scenarioMachine` (which remains for JumpStart scenarios).

### States

```
idle → loading → presenting → (choosing | consequence | complete)
```

- **idle** — Waiting for scenario slug
- **loading** — Fetching scenario from DB
- **presenting** — Showing current board, waiting for player action
- **choosing** — Player has interacted (clicked card / pass). Evaluating correctness.
- **consequence** — Wrong play: showing snap-back + explanation overlay
- **complete** — All actions in the turn are done. Show summary.

### Context

```typescript
interface ProReplayContext {
  scenario: ProReplayScenario | null;
  currentActionIndex: number;
  playerBoard: ReplayBoardState;
  opponentBoard: ReplayBoardState;
  opponentHandCount: number;
  selectedAction: ActionEvent | null;
  score: { correct: number; incorrect: number };
  visibleActions: ActionStep[];  // filtered by difficulty setting
  difficulty: "beginner" | "intermediate" | "advanced";
}
```

### Events

```typescript
type ProReplayEvent =
  | { type: "LOAD_SCENARIO"; slug: string }
  | { type: "SCENARIO_LOADED"; scenario: ProReplayScenario }
  | { type: "PLAYER_ACTION"; action: ActionEvent }  // player clicks/selects
  | { type: "DISMISS_EXPLANATION" }                  // continue after wrong play
  | { type: "SET_ERROR"; error: string }
```

### Transition Logic

In **presenting** state, on `PLAYER_ACTION`:
1. Compare `event.action` to `visibleActions[currentActionIndex].correctAction`
2. If match → update board to `boardAfter`, increment index, stay in `presenting` (or → `complete` if last action)
3. If mismatch → go to `consequence` state, show explanation
4. In `consequence`, on `DISMISS_EXPLANATION` → auto-apply correct action, update board, advance index, go to `presenting`

### Difficulty Filtering

On `SCENARIO_LOADED`, filter `scenario.actions` by difficulty:
- **beginner**: only actions with `difficulty: "beginner"`
- **intermediate**: `"beginner"` + `"intermediate"`
- **advanced**: all actions

Auto-play (skip) actions that are below the player's threshold — apply their `boardAfter` silently.

---

## Pipeline Changes

### Pass 3 Rework: `pass-pro-replay.ts`

The current Pass 3 (`pass-scenario.ts`) produces single-decision quiz scenarios. It will be **replaced** by a new pass that produces `ProReplayScenario` objects.

**Inputs (from passOutputs):**
- Pass 1 (`extraction`): `VodExtraction` — turns, actions, match metadata
- Pass 2 (`annotation`): `VodAnnotation` — decision points with difficulty labels, strategic notes

**Additional context injected:**
- Decklists (from the source VOD metadata — already in `match_metadata`)
- Winner identification (from match_metadata or LLM extraction)

**LLM Task:**
For each turn belonging to the winner:
1. Reconstruct the full board state at the start of the turn (accumulate from prior turns)
2. For each action in the turn, identify:
   - The card IDs involved (resolve from decklist)
   - The board state after the action
   - Why this action was correct (using Pass 2's strategic notes)
   - What plausible alternatives existed (other real cards in the relevant zone)
   - Difficulty level (from Pass 2's decision points)
3. Package into `ProReplayScenario` format

**Output:** One `ProReplayScenario` per winner's turn that contains at least one decision point.

### Decklist Integration (Pipeline-Wide)

Decklists are a **pipeline-level input**, available to ALL passes via source item metadata. They are NOT a Pass 3-only concern.

**How decklists are provided:**
- Added to the source item metadata (YouTube descriptions often include them, or manually curated from tournament records)
- Stored as an array of `CardRef` objects (name + TCGDex cardId) per player
- Passed to each pass via `PassContext` (new `decklists` field)

**Pass 1 (Extraction) uses decklists to:**
- Validate card names against the actual decklist (disambiguate garbled audio)
- Understand what abilities/attacks a card has (context for parsing interactions)
- Know which energy types are in the deck (validates attach actions)
- Correctly identify cards with similar names (e.g., "Rare Candy" vs "Buddy-Buddy Poffin")

**Pass 2 (Annotation) uses decklists to:**
- Assess whether a play was optimal given remaining deck resources
- Understand what outs the player had (cards still in deck)
- Evaluate energy routing decisions against available energy cards

**Pass 3 (Pro Replay) uses decklists to:**
- Resolve card names → TCGDex card IDs for rendering
- Know what plausible alternative plays existed (other real cards in hand/deck)
- Embed decklists in the scenario for offline card reference

---

## UI Components

### New Components

| Component | Responsibility |
|-----------|---------------|
| `ProReplayPlayer` | Top-level orchestrator (replaces `ScenarioPlayer` for this Gym) |
| `ActionPrompt` | Shows "What do you do?" + highlights interactive zones |
| `ExplanationOverlay` | Snap-back animation + why text + "Continue" button |
| `TurnSummary` | End-of-turn score card + "play next turn" |
| `PassButton` | Always-visible "End Turn / Pass" button |

### Reused Components (no changes needed)

| Component | Role |
|-----------|------|
| `Board` | Renders player + opponent board (active, bench, prizes, deck, discard) |
| `Card` | Renders card image from TCGDex by cardId |
| `HandViewer` | Expandable hand with clickable cards |
| `CardDetail` | Full-size card overlay on click |
| `CardZone` | Deck/discard pile display |

### Interaction Flow (MVP)

1. Board renders with `initialBoard`
2. `ActionPrompt` appears: "Your turn — make your play"
3. Player clicks a card in hand → card highlights → context menu shows what to do with it (play to bench, attach to X, etc.)
4. OR player clicks active pokemon → attack/ability/retreat options
5. OR player clicks "Pass" button → submits PASS action
6. Machine evaluates → correct = board updates → next action prompt
7. Machine evaluates → incorrect = `ExplanationOverlay` → dismiss → auto-play correct → next action
8. After final action → `TurnSummary` with score

---

## Route & DB

### Route

Existing: `gyms.$gymSlug.$scenarioSlug.tsx`

No route change needed. The `gymSlug` will be `"play-like-a-pro"` and the route loader fetches from Firestore using the existing pattern. The component rendered switches based on gymSlug:
- `play-like-a-pro` → `ProReplayPlayer`
- other gyms → existing `ScenarioPlayer`

### Firestore

Collection: `scenarios` (existing)

Document shape matches `ProReplayScenarioSchema`. The `gymSlug: "play-like-a-pro"` field differentiates from JumpStart scenarios.

---

## Out of Scope (MVP)

- Drag-and-drop interaction (click-to-select only)
- Smooth card animations between zones (static update)
- Full PTCG rules engine (replay-only matching)
- Multi-turn scenario chaining
- Card registry service (#14) — we resolve at ingest time
- Opponent turn replays (we only replay winner's turns)
- Sound effects / haptics
- Leaderboards / progress tracking beyond session

---

## Implementation Phases

### Phase 1: Schema & Types
- Define `ProReplayScenarioSchema` in `@pokedojo/types`
- Define XState machine types
- Keep existing schemas intact (JumpStart still uses them)

### Phase 2: XState Machine
- Implement `proReplayMachine` with full state transitions
- Unit test the action-matching logic
- Unit test difficulty filtering

### Phase 3: Pipeline (Pass 3 Rework)
- New `pass-pro-replay.ts` replacing scenario generation
- Decklist integration into source metadata
- Card ID resolution logic
- Board state accumulation across actions
- Unit tests with mock LLM responses

### Phase 4: UI Components
- `ProReplayPlayer` orchestrator
- `ActionPrompt` with card interaction
- `ExplanationOverlay` with snap-back
- `PassButton` always-visible
- `TurnSummary` end state
- Wire route to switch component by gymSlug

### Phase 5: Integration
- Seed Firestore with one real scenario (from existing pipeline output + manual card ID mapping)
- End-to-end test: load route → play through → complete
- Verify Board renders correctly with new data shape
