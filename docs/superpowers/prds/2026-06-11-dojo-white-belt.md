# PRD: The Dojo — White Belt

**Date:** 2026-06-11  
**Status:** Approved  
**Author:** AI Assistant + Chris Dierkens  
**Closes:** Issue #111 (partially — White Belt only)

---

## Problem

PokeDojo has two working kata formats (Decision Trainer, Pro Replay) but no progression system connecting them. The Dojo page is a hardcoded list of placeholder gyms. There's no Belt model, no mixed-format training, and no capstone challenge. Users can't experience what "learning in the Dojo" feels like.

Meanwhile, competitors (TCG Master Guide, Metafy) sell long-form written guides — walls of text. Our differentiator is interactive practice: short reps, mixed formats, immediate feedback. We need to prove this loop works with one complete Belt.

---

## Goal

Ship **White Belt** — a complete beginner training path with ~10 katas across 4 formats, a Gym Leader capstone, and progression tracking. This is the Dojo's proof of concept: if White Belt feels good, the model scales to all 6 Belts.

### Success Criteria

1. A user can navigate to `/dojo`, see all 6 Belt tiers, and enter White Belt
2. Katas mix 4 formats: Quiz, True/False, Sequencing, and Decision Trainer
3. Katas unlock linearly — graduating one unlocks the next
4. Completing a kata tracks progress (graduated vs not); graduated katas are replayable
5. Graduating 8/10 katas unlocks the Gym Leader capstone
6. Beating the Gym Leader (4/5 correct) earns "White Belt" status

---

## Design Decisions (Resolved)

All decisions were resolved through collaborative design review. Captured here for context.

| # | Decision | Resolution | Rationale |
|---|----------|------------|-----------|
| 1 | **Auth model** | Cookie-based sessions (existing `pokedojo-session` cookie → UUID) | No accounts exist. Cookie sessions are fine for a free tier. Auth is a separate follow-up PRD. |
| 2 | **Route structure** | Replace `/gyms` with `/dojo` | Existing `/gyms` content is placeholder. Nobody depends on those URLs. Clean rename avoids future migration. |
| 3 | **Content storage** | TypeScript in seed pipeline (`packages/db/src/seed/katas/`) | Matches existing scenario pattern. Type-safe authoring, version control, existing seed infra. |
| 4 | **Kata replay** | Graduated katas are replayable, no effect on progress | Least surprising. Users paid for (or earned) the content — let them access it. |
| 5 | **Gym Leader retry** | Unlimited retries, per-part pass/fail shown after each attempt | It's a learning tool, not a gatekeeping exam. Feedback tells users what to study. |
| 6 | **State management** | XState machines for ALL kata formats (including Quiz/TrueFalse) | Uniform architecture. Consistent patterns for progress saving, error states, future features (timers at Blue Belt). |
| 7 | **Sequencing visuals** | Full Board component renders the board state | Pokémon players are visual. Text descriptions aren't enough — show the cards. |
| 8 | **Quiz/TF card images** | Optional `cardRefs` array per question — show card images when relevant | "What's Charizard ex weak to?" shows the card. Pure rules questions don't need one. |
| 9 | **Sequencing interaction** | Click-to-order (tap actions to assign positions) | Works on desktop + mobile. No drag library needed. Simpler to build and test. |
| 10 | **Graduation threshold** | 80% accuracy in a single attempt | Forgiving for beginners. Unlimited retries make the threshold low-pressure. |
| 11 | **Kata feedback** | Immediate — show explanation after each question | The explanation IS the product. Teaching at the moment of confusion = max retention. |
| 12 | **Completion screen** | Score + graduation status + "Next kata →" CTA | Keep momentum. Progress bar deferred to later iteration. |
| 13 | **White Belt paywall** | Free. Paywall starts at Yellow Belt. | Users must feel the Dojo loop before paying. Free White Belt = conversion hook + marketing asset. |
| 14 | **Dojo landing page** | Belt overview at `/dojo` showing all 6 Belts (5 locked) | Sets expectations, creates desire for higher Belts, avoids refactor when Belt 2 ships. |
| 15 | **Within-Belt ordering** | Linear unlock — must graduate kata N to unlock kata N+1 | Ensures learning sequence is respected. Graduated katas remain accessible for replay. |
| 16 | **Gym Leader feedback** | Batch results at end (no per-part feedback during the test) | Different from regular katas — signals "this is a test." Prevents gaming based on mid-test corrections. |
| 17 | **Question pools** | Each kata defines a pool (15-20 Qs); each attempt draws a random subset with random order | Prevents staleness. Makes the product feel larger. Plenty of rules/card data to fill pools. |
| 18 | **Gym Leader theming** | Deferred. Ships as "The Foundation Test." Schema includes optional character fields for future theming. | Character theming requires brand/art direction. Technical build shouldn't block on it. |
| 19 | **Feature flag** | Rename `"gyms"` → `"dojo"` | Internal naming clarity. 4-line change across 2 files. |

---

## What We're Building

### 4 Kata Formats

#### 1. Quiz Kata
Question from a randomized pool → multiple choice → immediate explanation → next question → score.

**Example:** "What type is Charizard ex weak to?" *(shows Charizard ex card image)*  
→ [Lightning] [Water ✓] [Fighting] [Psychic]  
→ Wrong: "Water. All Fire-types are weak to Water in the Pokémon TCG."

**State machine:** `quizMachine` — pool draw → present question → answer → feedback → next → score → graduate/retry.

**Content types it covers:** Card recall (weakness, HP, retreat cost), rules knowledge, evolution lines, card text precision.

#### 2. True/False Kata
Statement from a randomized pool → True or False → immediate explanation → next → score.

**Example:** "You can play a Supporter card on your first turn going first."  
→ [True] [False ✓]  
→ "False. The player going first cannot play a Supporter on their first turn."

**State machine:** `trueFalseMachine` — same flow as quiz but binary choice.

**Content types it covers:** Rules, interactions, card text "damage vs effect" classification, ability timing.

#### 3. Sequencing Kata
Board state rendered via Board component + 3-5 actions → click-to-order → check → explanation → next scenario → score.

**Example:** Board shows a hand with Ultra Ball, Professor's Research, Rare Candy, and Charcadet. Active Pokémon on board.  
→ Tap in order: [1: Ultra Ball] → [2: Rare Candy] → [3: Professor's Research]  
→ "Correct! Thin your deck with search cards before drawing to maximize draw quality."

**State machine:** `sequencingMachine` — present scenario with board → collect ordered clicks → validate → feedback → next → score.

**Content types it covers:** Turn sequencing, ability ordering, "thin before draw" principle.

#### 4. Decision Trainer Kata (existing)
Multi-step board state scenario with choices and consequences. Already built — `DecisionScenarioSchema`, `scenarioMachine`, `ScenarioPlayer` component. Reused as-is.

**Content types it covers:** Board reading, search/discard decisions. Used sparingly in White Belt (2 katas).

### White Belt Kata Lineup (10 katas)

**Linear unlock order.** Graduating kata N (80%+ accuracy) unlocks kata N+1. Graduated katas remain accessible for replay.

| # | Kata Name | Format | Technique | Pool Size | Per Attempt | What It Teaches |
|---|-----------|--------|-----------|-----------|-------------|-----------------|
| 1 | First Turn Rules | True/False | Rules | ~15 | 5 | What you can/can't do on turn 1 going first vs second |
| 2 | Know Your Types | Quiz | Card Recall | ~20 | 8 | Weakness types for meta Pokémon (with card images) |
| 3 | One Per Turn | True/False | Rules | ~15 | 5 | Which game actions are limited to once per turn |
| 4 | Evolution Basics | Quiz | Card Recall | ~18 | 6 | Evolution lines, stages, Rare Candy eligibility (with card images) |
| 5 | Thin Before Draw | Sequencing | Sequencing | ~8 | 3 | Order: search/thin cards before draw cards |
| 6 | Play or Hold? | Quiz | Resource Mgmt | ~15 | 5 | Given a hand, identify which card to play first (with card images) |
| 7 | Damage or Effect? | True/False | Card Text | ~15 | 5 | Classify attack text: damage vs effect (matters for blockers) |
| 8 | Ability Ordering | Sequencing | Sequencing | ~8 | 3 | Multiple abilities available — which order matters? |
| 9 | Your First Big Decision | Decision Trainer | Board Reading | 1 (fixed) | 3 steps | Simple board state — find the right play for turn 1 setup |
| 10 | Read the Board | Decision Trainer | Board Reading | 1 (fixed) | 3 steps | Identify opponent's deck from their board, adjust your plan |

**Note:** Decision Trainer katas (#9, #10) have fixed content (not pooled) because each is a multi-step branching scenario that doesn't lend itself to randomization.

### Gym Leader: "The Foundation Test"

A 5-part capstone mixing all 4 formats. **No timer.** No per-part feedback during the test — results shown in batch at the end. Must get **4/5 correct** to earn White Belt. Unlimited retries; per-part pass/fail shown after each attempt.

| Part | Format | Tests |
|------|--------|-------|
| 1 | True/False | First-turn rule + once-per-turn rule |
| 2 | Quiz | Identify weakness + evolution stage |
| 3 | Sequencing | Order a 4-action turn correctly |
| 4 | Decision Trainer (1 step) | Simple "which card do you play?" with board state |
| 5 | True/False | Damage vs effect classification |

**State machine:** `gymLeaderMachine` — present parts sequentially without feedback → collect answers → batch score → pass/fail → show per-part results.

Character theming deferred. Schema includes optional `character` and `theme` fields for future use.

### Progression Model

```
White Belt (FREE)
├── 10 katas (linear unlock — graduate N to unlock N+1)
│   ├── Each kata: 80%+ accuracy on random draw from question pool
│   ├── Immediate per-question feedback during play
│   ├── "Graduated" when passed — checkmark, remains replayable
│   └── Completion screen: score + graduation status + next kata CTA
├── Gym Leader unlocks when ≥8 of 10 katas graduated
│   ├── 5-part mixed-format test, batch results at end
│   ├── 4/5 to pass, unlimited retries, per-part results shown
│   └── No per-part feedback during the test
└── White Belt earned when Gym Leader passed
```

---

## What We're NOT Building (Scope Boundaries)

- **No Elo rating system** — katas are fixed difficulty within the Belt
- **No spaced repetition / SRS scheduling** — graduated means done
- **No streaks or daily goals** — no gamification beyond Belt progression
- **No leaderboards or social features**
- **No timed mode** — that's Blue Belt and beyond
- **No other Belts** — Yellow through Black come after White Belt proves the model
- **No paywall** — White Belt is free. Paywall starts at Yellow Belt.
- **No auto-generated content** — all katas are hand-authored for v1
- **No Pro Replay format** — not needed for White Belt difficulty level
- **No authentication / user accounts** — separate follow-up PRD. Cookie sessions for now.
- **No drag-and-drop** — click-to-order for sequencing
- **No Gym Leader character theming** — ships as "The Foundation Test"

---

## Data Model (Firestore)

### New Collections

#### `belts`
```
belts/{beltId}
  name: "White Belt"
  slug: "white"
  order: 1
  description: "Foundations — rules, card recall, basic sequencing"
  gymLeaderSlug: "foundation-test"
  requiredGraduations: 8  // katas needed to unlock Gym Leader
  kataRefs: ["first-turn-rules", "know-your-types", ...]  // ordered list (defines unlock sequence)
```

#### `katas`
```
katas/{kataId}
  title: "First Turn Rules"
  slug: "first-turn-rules"
  beltSlug: "white"
  format: "true-false" | "quiz" | "sequencing" | "decision"
  order: 1  // position in linear unlock sequence
  technique: "rules" | "card-recall" | "sequencing" | "board-reading" | "resource-mgmt" | "card-text"
  questionsPerAttempt: 5  // how many questions drawn from pool per attempt
  passingScore: 0.8       // 80% accuracy to graduate
  content: { ... }  // format-specific payload (see schemas below)
```

#### `user_belt_progress`
```
user_belt_progress/{sessionId}/belts/{beltSlug}
  graduatedKatas: ["first-turn-rules", "know-your-types"]
  highestUnlocked: 3  // kata order position (derived from graduated count + 1)
  gymLeaderPassed: false
  gymLeaderAttempts: 0
  beltEarned: false
  lastActivityAt: Timestamp
```

### Migrated Collections

The existing `scenarios` collection keeps Decision Trainer / Pro Replay content. The `/gyms` routes are **replaced** by `/dojo` routes — existing seed data in `scenarios` collection migrates to `katas` collection if reused, or remains for backward compatibility.

---

## Kata Content Schemas (Effect Schema)

### Quiz Kata
```typescript
QuizKataContentSchema = S.Struct({
  questionPool: S.Array(S.Struct({
    id: S.String,
    question: S.String,
    cardRefs: S.optional(S.Array(S.String)),  // card IDs to show images
    choices: S.Array(S.Struct({
      id: S.String,
      text: S.String,
      isCorrect: S.Boolean,
    })),
    explanation: S.String,  // shown after answering (correct or incorrect)
  })),
})
```

### True/False Kata
```typescript
TrueFalseKataContentSchema = S.Struct({
  questionPool: S.Array(S.Struct({
    id: S.String,
    statement: S.String,
    cardRefs: S.optional(S.Array(S.String)),
    isTrue: S.Boolean,
    explanation: S.String,
  })),
})
```

### Sequencing Kata
```typescript
SequencingKataContentSchema = S.Struct({
  questionPool: S.Array(S.Struct({
    id: S.String,
    setup: S.String,              // contextual description
    boardState: BoardStateSchema, // rendered via Board component
    actions: S.Array(S.Struct({
      id: S.String,
      text: S.String,
      correctPosition: S.Number,
    })),
    explanation: S.String,
  })),
})
```

### Decision Trainer Kata
Uses existing `DecisionScenarioSchema` — content embedded inline. No question pool (fixed multi-step scenario).

### Gym Leader
```typescript
GymLeaderContentSchema = S.Struct({
  title: S.String,                        // "The Foundation Test"
  character: S.optional(S.String),        // future theming
  theme: S.optional(S.String),            // future theming
  passingScore: S.Number,                 // 0.8 = 4 of 5
  parts: S.Array(S.Struct({
    format: S.Literal("quiz", "true-false", "sequencing", "decision"),
    content: S.Unknown,  // decoded by format-specific schema at runtime
  })),
})
```

---

## Routes

Replaces existing `/gyms` route tree entirely. Feature flag renamed `"gyms"` → `"dojo"`.

| Route | Purpose |
|-------|---------|
| `/dojo` | Belt overview — all 6 Belts listed, White active, Yellow–Black locked ("Coming soon") |
| `/dojo/:beltSlug` | Belt detail — linear kata list with lock/graduation states, Gym Leader lock |
| `/dojo/:beltSlug/:kataSlug` | Kata player — format-specific component rendered via XState machine |
| `/dojo/:beltSlug/gym-leader` | Gym Leader player — 5-part capstone, batch results |

---

## UI Components Needed

| Component | Description | New or Existing |
|-----------|-------------|-----------------|
| `BeltOverview` | Vertical list of all 6 Belts with progress, locked states | New |
| `KataList` | Linear list within a Belt: lock icons, graduation checkmarks, "next" indicator | New |
| `QuizPlayer` | Quiz XState player: question + card images + choices + immediate feedback | New |
| `TrueFalsePlayer` | True/False XState player: statement + card images + T/F + immediate feedback | New |
| `SequencingPlayer` | Sequencing XState player: Board component + click-to-order + feedback | New |
| `GymLeaderPlayer` | Multi-format capstone: sequential parts, no mid-test feedback, batch results | New |
| `ScenarioPlayer` | Decision Trainer renderer | Existing (reuse) |
| `Board` | Visual board state (active, bench, hand, prizes) | Existing (reuse) |
| `Card` | Card image renderer by ID | Existing (reuse) |
| `KataComplete` | Completion screen: score, graduated/retry, next kata CTA | New |

---

## XState Machines Needed

| Machine | Package | Description |
|---------|---------|-------------|
| `quizMachine` | `packages/logic` | Pool draw → present question → answer → feedback → next → score → graduate |
| `trueFalseMachine` | `packages/logic` | Same flow as quiz, binary choice |
| `sequencingMachine` | `packages/logic` | Present scenario → collect ordered clicks → validate → feedback → next → score |
| `gymLeaderMachine` | `packages/logic` | Present parts → collect answers (no feedback) → batch score → pass/fail |
| `scenarioMachine` | `packages/logic` | Existing — multi-step decision trainer |

---

## Implementation Phases

### Phase 1: Schemas + Data Model
- Define Effect Schemas for all kata formats (with `questionPool` + `cardRefs`)
- Define Belt and progress schemas
- Add to `packages/types`
- Add `katas` and `belts` collection refs to `packages/db`

### Phase 2: XState Machines
- Build `quizMachine`, `trueFalseMachine`, `sequencingMachine`, `gymLeaderMachine`
- Add to `packages/logic`
- Unit test each machine (state transitions, scoring, graduation logic)

### Phase 3: Kata Player UI
- Build QuizPlayer, TrueFalsePlayer, SequencingPlayer, GymLeaderPlayer components
- Build KataComplete screen
- Wire existing Board + Card components for visual display
- Add to `apps/web/app/features/dojo/`

### Phase 4: Belt Progression + Routes
- Rename feature flag `"gyms"` → `"dojo"`
- Replace `/gyms` routes with `/dojo` route tree
- Belt overview page + kata list page
- Linear unlock logic (check graduated katas → determine what's accessible)
- Gym Leader lock/unlock logic
- Graduation persistence (Firestore `user_belt_progress`)

### Phase 5: Content Authoring + Seed
- Write all 10 White Belt kata content as TypeScript in `packages/db/src/seed/katas/`
- Write Gym Leader content
- Author question pools (15-20 questions per kata for Quiz/TrueFalse, ~8 for Sequencing)
- Register in seed pipeline, seed to Firestore
- Belt definition seed data (all 6 Belts, only White has content)

---

## Follow-Up PRDs (out of scope for this build)

1. **Authentication + User Accounts** — Firebase Auth / GCP Identity Platform, guest → account migration, progress tied to account instead of cookie
2. **Yellow Belt** — Second tier of content, paywall integration
3. **Gym Leader Theming** — Character names, art, personality for each Belt's Gym Leader
