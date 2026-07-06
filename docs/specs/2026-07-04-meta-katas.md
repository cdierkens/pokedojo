# Meta Katas — Spec

**Date:** 2026-07-04
**Status:** Approved (brainstorm complete)
**Related ADRs:** [0005](../adr/0005-cookie-session-before-auth.md), [0006](../adr/0006-meta-katas-hand-authored-first.md)

## Overview

Turn the Dojo into a working personal study tool: (1) close the session-identity hole so progress persists, (2) run a data-driven analysis of the current metagame to prioritize what's worth studying, (3) hand-author ~50 Meta Katas targeting the top of that ranking, (4) turn the `dojo` feature flag on. Generation pipeline explicitly deferred.

## Design Decisions

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Identity model | Cookie session (`pokedojo-session`), UUID, 1-year expiry | Finishes existing `getSessionId` code; unblocks progress without auth infra |
| 2 | Cross-device sync | Deferred to phase 2 (magic-link auth) | Not needed for user zero; clean migration path via `sessionId → userId` rekey |
| 3 | Kata content source | Hand-authored TypeScript seed files | See ADR 0006 — validate loop before building pipeline |
| 4 | Kata authoring targets | Chosen by output of new meta analysis script | Data-driven, not gut-driven |
| 5 | Analysis output format | Markdown report to `docs/analysis/` | One-shot script; promote to live page later if valuable |
| 6 | Kata formats used | Quiz + TrueFalse only (initial batch) | Both players already built; keeps scope tight |
| 7 | New Kata schemas | None | Existing `KataSchema` covers Quiz + TrueFalse |
| 8 | Feature flag | Keep `dojo` flag; flip on after seed batch lands | Existing gate; safe rollout |
| 9 | Content lifecycle | No draft/approved for hand-authored (author = review) | Only generation needs review lifecycle |

## Auth Model — Phase 1 (Cookie Session)

**Change:** `apps/web/app/routes/dojo._index.tsx` (and any other consumers of `getSessionId`) must set the cookie on first request.

**Behavior:**
- On request without `pokedojo-session` cookie: generate UUID, set cookie with `Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly; Secure` (Secure omitted in dev).
- On subsequent requests: reuse cookie value as `sessionId` passed to `DojoQueries.loadProgress`.
- No user record; `sessionId` is the identity primitive.
- Existing `UserBeltProgress` schema unchanged.

**Extract `getSessionId` to a shared module** (e.g., `apps/web/app/lib/dojo-session.server.ts`) so future consumers use one implementation.

**Error mode:** If cookie is malformed (non-UUID), generate a fresh one; do not crash the loader.

## Meta Analysis Script

**Path:** `apps/ingest/src/scripts/analyze-meta-for-katas.ts`

**Inputs:**
- BigQuery: `pokedojo_ingest.raw_items` where `source = 'limitless' AND content_type = 'deck_list'`, filtered to recent tournaments (default: last 90 days, tunable via `--since` flag). Must include NAIC New Orleans 2026 and recent online majors.
- Firestore: `archetype_profiles` collection (for signature/cluster labels).
- Firestore: `cards` collection (for names and card refs in output).

**Heuristics:**
- **Universal staple:** card appearing in ≥70% of tier-1 lists (tier-1 = top 10 archetypes by play count).
- **Signature card:** already computed by `archetype-profiler`; read from `archetype_profiles`.
- **Tech piece:** 1–2 copies, non-signature, appearing in ≥40% of an archetype's top-32 finishers, not classified as a universal staple.
- **Cross-archetype tech relevance:** for each tech, count how many top-10 archetypes list it in ≥25% of their top-32.

**Output:** Markdown file `docs/analysis/YYYY-MM-DD-meta-katas.md` containing:
1. Tournament coverage summary (which events, N decklists, date range)
2. Universal staples table (card, %-of-lists, all-format context)
3. Per-archetype signature cards (top 10 archetypes)
4. Common tech pieces (name, primary archetypes, cross-relevance score)
5. Suggested authoring priority order

**Data-freshness check:** Script must fail loudly if the most recent decklist row is >21 days old (signals a Limitless ingest lapse).

## First Authoring Batch (~50 Katas)

All Katas live under a single Belt (`meta-awareness`). There is no Gym layer for Katas — the current data model groups Katas directly under Belts (see `KataSchema.beltSlug`, `BeltSchema.kataRefs`). Gyms only exist for the legacy `scenarios` feature. Categorization is expressed via the existing `KataSchema.technique` field and via slug prefix conventions.

Target composition, subject to what the analysis report shows:

| Slug prefix (human grouping) | Format | Technique | Approx count | Sourcing |
|------------------------------|--------|-----------|--------------|----------|
| `rules-damage-vs-effects-*` | TrueFalse | `rules` | 10 | Hand-authored from rulebook; evergreen |
| `rules-prize-and-between-turns-*` | TrueFalse | `rules` | 10 | Hand-authored from rulebook; evergreen |
| `meta-staple-*` | Quiz | `card-recall` | 10 | Card recall on top staples from analysis |
| `meta-tech-*` | TrueFalse | `card-text` | ~15 | "Does X stop Y?" — most novel content |
| `meta-archetype-*` | Quiz | `card-recall` | ~5 | Top 5 archetypes: "which cards define this deck?" |

Each Kata is a TypeScript file under `packages/db/src/seed/katas/{slug}.ts`, exporting a `SeedEntry<Kata>`. Belt seeded as a sibling file under `packages/db/src/seed/belts/meta-awareness.ts`. Existing seed script extended to include the `katas` and `belts` collections.

## Data Model — No Changes

- `KataSchema` (Quiz + TrueFalse variants) unchanged.
- `BeltSchema`, `UserBeltProgress` unchanged.
- `KataTechniqueLiteral` unchanged — we reuse `rules`, `card-recall`, `card-text` for the initial batch.
- New Firestore collections wired via seed: `belts`, `katas` (both already referenced by `DojoQueries`; confirm they get seeded).
- **No `gyms` collection change** — Katas belong directly to Belts.

## Out of Scope (for this spec)

- **Magic-link auth (phase 2).** Separate spec when hand-authored loop is validated.
- **`kata-generator` transformer pipeline.** Separate spec; trigger = authoring becomes the bottleneck.
- **Live `/toolbelt/meta-report` page.** May promote the analysis script's output later.
- **Sequencing + Decision Katas** for the initial meta batch. Existing infra supports them, but scope-cut to keep first batch shippable.
- **Cross-archetype matchup Katas** ("How does Dragapult beat Raging Bolt?"). Requires more analysis + higher-quality source content; separate follow-up.
- **Spaced repetition scheduling.** Progress is tracked, but recall-timing is deferred to phase 2 (needs auth for email reminders).

## Success Criteria

1. Cookie session persists across at least one browser restart on the author's machine.
2. `analyze-meta-for-katas` script runs against production BQ + Firestore and produces a report with ≥8 universal staples, ≥10 tech pieces, ≥5 archetype signature tables.
3. All ~50 seeded Katas render, complete, and record progress against `pokedojo-session` cookie.
4. `dojo` feature flag flipped on in production, author studies at least one full Gym.

## Open Questions (non-blocking; resolve during implementation)

- **Padding for tournament coverage** — is a Limitless ingest run needed *before* Step 0, or has recent scheduled ingest already caught NAIC + online majors? Check first via a quick BQ query in the plan.
- **Belt taxonomy for Meta Katas** — resolved. Single `meta-awareness` belt containing all 50 Katas. No Gym layer (current model doesn't have one for Katas). Grouping expressed via slug prefix + existing `technique` field.
