# Limitless Play Quality Filter + Queue Concurrency — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Only ingest Limitless Play tournaments with ≥100 players (skipping smaller events) and raise the limitless queue's concurrency so runs drain ~6× faster.

**Architecture:** Two independent changes. (1) `limitless-play-decklist-source.ts` gains a `minPlayers` discovery filter (default 100). (2) `infra/ingest.ts` raises `pokedojo-ingest-limitless` `maxConcurrentDispatches` from 3 to 20.

**Tech Stack:** Effect-TS 3.21.2 (`@pokedojo/ingest-framework`), Vitest, Pulumi (`@pulumi/gcp`).

**Spec:** `docs/specs/2026-09-29-play-decklist-quality-filter.md`

**Working dir for all commands:** `.worktrees/fix/play-decklist-quality-filter`

**Note:** Task 1 is already implemented (commit `993d5ae5`). A planned Task 2 (watermarking skipped tournaments) was dropped after code review found a cross-request closure bug and negligible benefit — see spec for rationale.

---

## File Structure

- `apps/ingest/src/sources/limitless-play-decklist-source.ts` — add `minPlayers` param + discovery filter (DONE).
- `apps/ingest/src/sources/limitless-play-decklist-source.test.ts` — tests for the filter (DONE).
- `infra/ingest.ts:64-77` — bump `pokedojo-ingest-limitless` `maxConcurrentDispatches` 3 → 20.

---

## Task 1: Add the 100-player discovery floor ✅ DONE

(Implemented and committed at `993d5ae5` — `feat(ingest): skip play decklists below 100-player floor`.)

---

## Task 2: Raise limitless queue concurrency

**Files:**
- Modify: `infra/ingest.ts:64-77`

### Step 1: Change the queue rate limits

Replace the `queueLimitless` `rateLimits` block (lines 67-70) with:

```ts
        rateLimits: {
            maxDispatchesPerSecond: 2,
            // Decklist work units take 30–120s each (Limitless fetch + BQ merge +
            // Firestore transaction), so concurrency — not dispatch rate — is the
            // bottleneck. 20 concurrent keeps a 12k-unit run draining in ~10h
            // instead of ~40h. Service headroom: maxScale 5 × concurrency 80.
            maxConcurrentDispatches: 20,
        },
```

The full `queueLimitless` definition should read:

```ts
    const queueLimitless = new gcp.cloudtasks.Queue("pokedojo-ingest-limitless", {
        name: "pokedojo-ingest-limitless",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 2,
            // Decklist work units take 30–120s each (Limitless fetch + BQ merge +
            // Firestore transaction), so concurrency — not dispatch rate — is the
            // bottleneck. 20 concurrent keeps a 12k-unit run draining in ~10h
            // instead of ~40h. Service headroom: maxScale 5 × concurrency 80.
            maxConcurrentDispatches: 20,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });
```

### Step 2: Verify

```bash
pnpm typecheck
```

Expected: passes (infra is in the typecheck workspace).

### Step 3: Commit

```bash
git add infra/ingest.ts
git commit -m "chore(infra): raise limitless queue concurrency to 20"
```

---

## Final verification (all tasks done)

```bash
pnpm lint && pnpm typecheck && pnpm test
```

All green. Then push the branch and open a PR (use the `finishing-a-development-branch` / `finishing-branch` skill).
