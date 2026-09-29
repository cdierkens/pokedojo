# Limitless Play Quality Filter + Queue Concurrency

**Status:** Approved design, awaiting plan
**Date:** 2026-09-29

## Problem

Cloud Run spend spiked after `limitless-play-decklists` launched (2026-09-20). Two compounding
causes, diagnosed against the 2026-09-27 run (`limitless-play-decklists-1790496035619`, 12,119
units, 41.6h):

1. **Thin IRL + small online events dominate discovery.** The listing (`time=4weeks`) is full of
   tiny events — IRL locals average 16 players (max 40), and small online events go down to 4. These
   are ingested with the same per-tournament cost (metagame fetch + standings fetch + N decklist
   fetches) as real events, yet they pollute the archetype profiler with noise.
2. **Queue drains ~40× slower than it should.** `pokedojo-ingest-limitless` has
   `maxConcurrentDispatches: 3` and each work unit takes 30–120s (Limitless decklist fetch + parse +
   BQ merge + Firestore transaction). Effective drain is ~4–7 units/min, so a 12k-unit run takes
   40–50h, holds the source mutex, blocks the next daily cron, and lets new tournaments accumulate —
   which makes the next run big again.

Data (368 tournaments ingested, `play.limitlesstcg.com` rows only):

| Threshold | Tournaments kept |
|---|---|
| all | 368 |
| ≥16 players | 277 (75%) |
| ≥32 | 200 (54%) |
| ≥64 | 155 (42%) |
| ≥100 | 112 (30%) |

IRL: 34 events, avg 16 players (max 40). Online: 332 events, avg 73 players (max 355).

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Player-count floor | Ingest only tournaments with `player_count ≥ 100` (`minPlayers`, default 100) | Only large competitive events; excludes all IRL locals (max 40) and small online events. Reverses the 2026-09-20 "no floor" decision now that the filter is understood as a cost + quality lever |
| Filter location | `discoverItems` skips listing rows with `data-players < minPlayers` before any metagame/standings fetch | `player_count` is already parsed from the listing; zero extra fetches for skipped events |
| Filter vs `force` | Filter always applies, even when `params.force` | Force re-runs a discovery, not a policy bypass; tiny events stay excluded |
| Skipped tournaments | Watermark below-threshold tournaments as completed (with their listing `date`) | Keeps them out of every future discovery scan via `previousIds`; prunes on the existing 35-day retention |
| Threshold configurability | Hardcoded default in `normalizeParams` (no scheduler param) | Avoids an accidental empty/malformed param from the scheduler; change is a one-line edit + deploy when tuning is needed |
| Queue concurrency | `maxConcurrentDispatches: 3 → 20` on `pokedojo-ingest-limitless` | Work latency, not dispatch rate, is the bottleneck; 20 concurrent × ~60s ≈ 20/min (4× today) |

## Source: `limitless-play-decklists` — quality filter

`apps/ingest/src/sources/limitless-play-decklist-source.ts`

1. `LimitlessPlayDecklistParams` gains `minPlayers: number`; `normalizeParams` defaults it to `100`.
2. In `discoverItems`, after the existing `previousIds.has(row.hexId)` dedup, `continue` when
   `row.playerCount < params.minPlayers`. Track skipped tournaments as
   `CompletedTournamentWatermarkEntry[]` (`{ date: row.date, id: row.hexId }`) in a closure variable
   (same pattern as the factory's `lastDiscoveredIds`), reset at the start of `discoverItems`.
3. `computeCompletedTournamentWatermark` writes skipped entries into `completedTournamentIds`
   (`byId.set(id, entry)`) alongside the existing discovered-and-succeeded loop. Skipped tournaments
   generate no units, so they cannot collide with the "incomplete → retry" logic.

Work step is unchanged: a filtered-in tournament still emits one unit per player with a decklist, and
still fails a list that does not total exactly 60 cards.

## Infra: queue concurrency

`infra/ingest.ts` — `pokedojo-ingest-limitless` queue:

- `maxConcurrentDispatches: 3 → 20`
- `maxDispatchesPerSecond` stays `2` (not the bottleneck; keeps fetch pressure on Limitless gentle)

Service capacity is unchanged and sufficient (`maxScale: 5` × `containerConcurrency: 80` = 400
slots). Apply via `pulumi up` only — no gcloud mutations.

## Deployment

- Source change rides the existing `Deploy Ingest` CI job on merge to `main`.
- Queue change applies via `pulumi up`.
- After deploy: already-watermarked tournaments (including any small ones ingested before the
  filter) are unaffected. The next daily run skips new below-threshold tournaments (watermarking them
  as done) and ingests only new ≥100-player tournaments, draining at ~20/min.

## Out of scope

- Raising `maxTournaments`/`maxPages` (no longer needed once tiny events are filtered).
- Tier-weighted profiling (already deferred in the prior spec).
- Configuring `minPlayers` via the scheduler body (hardcoded default; tuning is a code edit).

## Test plan

- `limitless-play-decklist-source.test.ts`: a listing row below `minPlayers` yields zero units and
  appears in the computed watermark; a `≥ minPlayers` row yields units; `normalizeParams` default
  `minPlayers === 100`.
- `computeCompletedTournamentWatermark` test: skipped tournament ids are merged into
  `completedTournamentIds` with their listing date and survive the 35-day cutoff.
- Existing parser tests unchanged.
- Infra: `pulumi preview` shows only the `maxConcurrentDispatches` diff on the limitless queue.
