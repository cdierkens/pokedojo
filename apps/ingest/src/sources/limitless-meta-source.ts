/**
 * Limitless Meta source — discovers current metagame archetype rankings
 * from limitlesstcg.com/decks and writes to BigQuery.
 *
 * Destination: BQ (source='limitless', category='meta-analysis', content_type='meta_snapshot')
 * Scheduler:   pokedojo-limitless-meta-weekly (ENABLED, Wednesdays)
 * Discovery:   Fetches the /decks page for the current standard format.
 * Work:        Writes one row per archetype with rank, points, and share %.
 * Note:        No watermark dedup — each run captures a fresh time-series snapshot.
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";
import { fetchMetaSnapshot } from "../limitless/meta-scraper.js";

// --- Factory ---

/**
 * Create a Limitless Meta source with injected BigQuery writer.
 */
export const makeLimitlessMetaSource = (deps: {
  bqIngest: BigQueryIngest;
}): Source => ({
  computeWatermark: (_ctx: WatermarkContext) => Effect.succeed({} as Record<string, unknown>), // eslint-disable-line @typescript-eslint/consistent-type-assertions -- empty watermark (no dedup)

  discover: (_ctx: DiscoverContext<unknown>) =>
    fetchMetaSnapshot().pipe(
      Effect.map(({ decks, detectedFormat }) =>
        // A format's metagame page can list the same archetype more than once.
        dedupeUnits(decks.map((deck) => ({
          id: deck.deckId,
          metadata: {
            deckId: deck.deckId,
            format: detectedFormat,
            name: deck.name,
            points: deck.points,
            pokemonIcons: deck.pokemonIcons,
            rank: deck.rank,
            sharePct: deck.sharePct,
          },
        }))),
      ),
      Effect.mapError(
        (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover Limitless meta: ${cause.message}`,
            source: "limitless-meta",
          }),
      ),
    ),

  displayName: "Limitless TCG",

  getDiscoveryMetadata: () => ({}),
  name: "limitless-meta",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const name = typeof meta.name === "string" ? meta.name : `Deck ${unit.id}`;
      const deckId = typeof meta.deckId === "string" ? meta.deckId : unit.id;
      const rank = typeof meta.rank === "number" ? meta.rank : 0;
      const points = typeof meta.points === "number" ? meta.points : 0;
      const sharePct = typeof meta.sharePct === "number" ? meta.sharePct : 0;
      const pokemonIcons = Array.isArray(meta.pokemonIcons) ? meta.pokemonIcons : [];
      const format = typeof meta.format === "string" ? meta.format : "";

      const rowMetadata = {
        deck_id: deckId,
        format,
        points,
        pokemon_icons: pokemonIcons,
        rank,
        share_pct: sharePct,
      };

      const hash = stableContentHash(rowMetadata);

      const row: RawItemRow = {
        category: "meta-analysis",
        content_hash: hash,
        content_type: "meta_snapshot",
        ingested_at: new Date().toISOString(),
        metadata: rowMetadata,
        published_at: new Date().toISOString(),
        row_id: `limitless:meta:${deckId}`,
        run_id: ctx.runId,
        source: "limitless",
        source_item_id: deckId,
        tags: pokemonIcons,
        title: name,
      };

      const result = yield* deps.bqIngest
        .mergeItems([row], MERGE_KEYS)
        .pipe(
          Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)),
        );

      return { rowsWritten: result.mergedCount };
    }),
});
