# Next Task Prompt — CardReference.collectorNumber number → string

> Follow-up to `2026-09-08-card-images-cdn-and-card-identity.md` (deferred item #1).
> Hand this prompt to the next agent/session.

---

# Task: CardReference.collectorNumber number → string

## Context

Working off the plan `docs/superpowers/plans/2026-09-08-card-images-cdn-and-card-identity.md`.
The plan's 16 implementation tasks shipped as PR #380 (branch feat/card-images-cdn — self-hosted
card images on GCS + card-identity consolidation). This is **deferred item #1**, a correctness
bug that the plan explicitly did NOT include.

## The bug

`CardReference` is `{ setCode: string, collectorNumber: number }` (defined in
`packages/logic/src/card-registry/types.ts`). But card collector numbers are NOT always numeric:
promo/trainer-gallery/special printings use ids like `TG017`, `SV001`, `SWSH014`, `PR-SW`. The
number-typed field silently destroys these via `parseInt(localId, 10) || 0` in:
- `packages/db/src/queries/card-repository-firestore.ts:164` and `:236`
- `packages/db/src/queries/card-search-firestore.ts` (its local `cardDocId(setCode, collectorNumber: number, …)`)

So a promo card's ref becomes `{ setCode, collectorNumber: 0 }` — the localId is lost, breaking
lookup/caching for any non-numeric printing.

## Goal

Change `CardReference.collectorNumber` from `number` to `string` and thread it through every
consumer so non-numeric localIds survive end-to-end. This is a cross-cutting refactor; the
`card-identity` module (`padLocalId`, `cardDocId`) already takes string localIds — route through it.

## Touch points (grep `collectorNumber` to confirm the full list — do not trust this list blindly)

- `packages/logic/src/card-registry/types.ts` — the type definition
- `packages/logic/src/decklist/parser.ts` — parses decklist collector numbers; keep them as strings
- `packages/logic/src/deck-audit/overlay.ts` — builds refs from string numbers
- `packages/logic/src/legality/*` — reads `ref.collectorNumber` for matching
- `packages/db/src/queries/card-repository-firestore.ts` — stop `parseInt(...) || 0`; use the doc's `localId` string
- `packages/db/src/queries/card-search-firestore.ts` — `cardDocId`/padding take strings
- `apps/web/app/features/card-detail/card-cache.ts` — cache key `${setCode}-${collectorNumber}`
- `apps/web/app/features/card-detail/useCardFace.ts` + route `cards.$setCode.$collectorNumber[.]json.ts` — URL building; keep the raw string
- `scripts/commands/cards.ts` — `--id` candidateDocIds padding
- All tests that construct `ref: { collectorNumber: 76, setCode: "SSP" }` → update to string `"76"`

## Method

- TDD: write a failing test that a non-numeric localId (e.g. `TG017`, `SV001`) round-trips through
  CardReference → docId/URL → back, without becoming `0`. Watch it fail, then implement.
- Follow AGENTS.md: pure logic in `packages/logic`, Effect for any I/O, `@effect/schema` at
  boundaries, zero type assertions, conventional commits, work in an isolated worktree
  (copy `apps/web/.env` from the primary checkout — see the updated `using-worktrees` skill).
- Keep the legacy numeric path working for the decklist/legality flows where numbers genuinely
  are numeric — the change is the TYPE, not dropping support for numeric inputs.

## Verification

- `pnpm typecheck && pnpm lint && pnpm test` green.
- A promo card (`pnpm ops cards --id SVP-TG017`-style) resolves the same docId whether found by
  name, ref, or docId — no `0` in any ref.
- Card detail/cache key for a promo print uses the real localId.

## Deferred further (NOT this task)

- Scenario/replay `cardId` migration `sv6-092` → canonical `SSP-076` (data migration + XState machines).