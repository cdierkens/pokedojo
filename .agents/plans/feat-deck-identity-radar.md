# Deck Identity Radar — Implementation Plan

**Spec:** `docs/specs/deck-identity-radar.md`
**Branch:** `feat/deck-identity-radar` (to be created)
**Status:** Pass 1 approved, Pass 2 deferred to task pickup

## Execution Strategy

Pass 2 (exact edits) is produced **per-task at pickup time** — not upfront. This ensures edits target the actual codebase state after preceding tasks have landed.

---

## Task 1: Defining axis types and result interfaces
**Files:** `packages/logic/src/deck-audit/types.ts`
**Behavior:** Add `AxisId`, `CardRoleEntry`, `RadarScore`, `CoachingNote`, `OrphanWarning`, and `DeckIdentityResult` types alongside existing types.
**Depends on:** none
**Status:** ⬜ pending

## Task 2: Adding energy name normalizer
**Files:** `packages/logic/src/deck-audit/normalizer.ts` (new), `packages/logic/src/deck-audit/index.ts`
**Behavior:** Maps TCG Live energy names (`Basic {P} Energy`) to canonical names (`Psychic Energy`). Fixes the existing mismatch bug and is needed by the scorer.
**Depends on:** none
**Status:** ⬜ pending

## Task 3: Building the axis scorer (pure logic)
**Files:** `packages/logic/src/deck-audit/scorer.ts` (new), `packages/logic/src/deck-audit/scorer.test.ts` (new)
**Behavior:** Pure function: parsed decklist + card role map → 7 `RadarScore` values. Normalization against benchmarks + consistency contextual modifiers (evolution line checks, Rare Candy, ball density).
**Depends on:** Task 1, Task 2
**Status:** ⬜ pending

## Task 4: Building the coaching engine
**Files:** `packages/logic/src/deck-audit/coaching.ts` (new), `packages/logic/src/deck-audit/coaching.test.ts` (new)
**Behavior:** Takes 7 axis scores + deck metadata (attacker retreat costs, evolution stages) → `CoachingNote[]`. Trade-off rules: low switching OK if low retreat, low disruption OK if high setup speed, etc.
**Depends on:** Task 1, Task 3
**Status:** ⬜ pending

## Task 5: Building the orphan detector
**Files:** `packages/logic/src/deck-audit/orphans.ts` (new), `packages/logic/src/deck-audit/orphans.test.ts` (new)
**Behavior:** Parsed decklist → detects contradictions: Rare Candy without Stage 2, Stage 2 without Rare Candy, energy type mismatches, incomplete evolution lines.
**Depends on:** Task 1
**Status:** ⬜ pending

## Task 6: Building the card classifier service
**Files:** `packages/db/src/card-classifier.ts` (new)
**Behavior:** Effect service: read card roles from Firestore → identify unclassified → Gemini batch call → write back. Returns `Map<cardName, CardRoleEntry[]>`.
**Depends on:** Task 1
**Status:** ⬜ pending

## Task 7: Computing archetype overlay scores
**Files:** `packages/logic/src/deck-audit/overlay.ts` (new)
**Behavior:** ArchetypeProfile + card role map → synthetic reference deck → axis scorer → `RadarScore[]` for overlay polygon.
**Depends on:** Task 3
**Status:** ⬜ pending

## Task 8: Wiring the route action
**Files:** `apps/web/app/routes/toolbelt.deck-audit.tsx`
**Behavior:** Replace current audit logic: parse → classify → score → coach → orphan → overlay. Returns `DeckIdentityResult`.
**Depends on:** Tasks 3-7
**Status:** ⬜ pending

## Task 9: Building the RadarChart SVG component
**Files:** `packages/ui/src/radar-chart.tsx` (new)
**Behavior:** React SVG spider chart — 7 axes, filled polygon (user) + dotted polygon (overlay). Hover shows top contributors.
**Depends on:** Task 1
**Status:** ⬜ pending

## Task 10: Building coaching and orphan UI components
**Files:** `apps/web/app/routes/toolbelt.deck-audit.tsx` (UI section)
**Behavior:** Render CoachingNote[] as expandable cards with academy links. OrphanWarning[] as warning badges. Replace current cluster/core-missing display.
**Depends on:** Tasks 8, 9
**Status:** ⬜ pending

## Task 11: Removing deprecated audit code
**Files:** `packages/logic/src/deck-audit/auditor.ts`, `packages/logic/src/deck-audit/basil-roles.ts`, `packages/logic/src/deck-audit/index.ts`
**Behavior:** Remove old `auditDeck` and `basilAudit` (replaced by scorer + coaching). Keep matcher.
**Depends on:** Task 10
**Status:** ⬜ pending
