/**
 * Pass 1: Filter & Weight
 *
 * Reads raw deck_list items from BQ, parses metadata, computes combined
 * placement×recency weight, and outputs WeightedDecklistItem[].
 *
 * Drops archetypes with fewer than `minDistinctLists` distinct source item IDs.
 */
import { Effect, Either, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";
import type { WeightedDecklistItem } from "./types.js";

import { PassExecutionError } from "../errors.js";
import { DEFAULTS, resolveFormatWindow } from "./params.js";
import { combinedWeight, daysBetween } from "./weighting.js";

// ---------------------------------------------------------------------------
// Metadata shape (from Limitless decklist items)
// ---------------------------------------------------------------------------

const DeckCardSchema = Schema.Struct({
  category: Schema.Literal("energy", "pokemon", "trainer"),
  count: Schema.Number,
  name: Schema.String,
  number: Schema.String,
  set: Schema.String,
});

const DecklistMetadataSchema = Schema.Struct({
  archetype: Schema.String,
  cards: Schema.Array(DeckCardSchema),
  country: Schema.optional(Schema.String),
  event_tier: Schema.optional(Schema.String),
  placement: Schema.Number,
  platform: Schema.optional(Schema.String),
  player: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
  player_count: Schema.optional(Schema.Number),
  tournament_date: Schema.String,
  tournament_id: Schema.optional(Schema.String),
  tournament_name: Schema.optionalWith(Schema.String, { default: () => "Unknown" }),
  tournament_url: Schema.optional(Schema.String),
  variant_name: Schema.optionalWith(Schema.String, { default: () => "" }),
});

// ---------------------------------------------------------------------------
// Output schema (for BQ intermediate persistence)
// ---------------------------------------------------------------------------

const WeightedDecklistItemSchema = Schema.Struct({
  archetype: Schema.String,
  cards: Schema.Array(DeckCardSchema),
  eventTier: Schema.optional(Schema.String),
  placement: Schema.Number,
  platform: Schema.optional(Schema.String),
  player: Schema.String,
  sourceItemId: Schema.String,
  tournamentDate: Schema.String,
  tournamentId: Schema.optional(Schema.String),
  tournamentName: Schema.String,
  tournamentUrl: Schema.optional(Schema.String),
  variantName: Schema.String,
  weight: Schema.Number,
});

const UNCLASSIFIED_ARCHETYPES: ReadonlySet<string> = new Set(["", "other", "unknown"]);

// ---------------------------------------------------------------------------
// Pass definition
// ---------------------------------------------------------------------------

export const filterWeightPass: Pass<RawItemRow, WeightedDecklistItem> = {
  execute: (input: readonly RawItemRow[], ctx: PassContext) =>
    Effect.gen(function* () {
      const params = ctx.params;
      const halfLife = typeof params.halfLife === "number" ? params.halfLife : DEFAULTS.halfLife;
      const minDistinctLists = typeof params.minDistinctLists === "number" ? params.minDistinctLists : DEFAULTS.minDistinctLists;
      const nowDate = new Date();
      const window = resolveFormatWindow({
        format: typeof params.format === "string" ? params.format : undefined,
        formatStart: typeof params.formatStart === "string" ? params.formatStart : undefined,
        now: nowDate,
        windowDays: typeof params.windowDays === "number" ? params.windowDays : undefined,
      });
      const formatStart = window.start;
      if (window.basis === "rolling") {
        yield* Effect.logWarning(
          `Filter-weight: no rotation date applies — using rolling window from ${formatStart}. Add the new rotation to FORMAT_ROTATIONS.`,
        );
      } else {
        yield* Effect.logInfo(`Filter-weight: format window starts ${formatStart} (${window.basis})`);
      }
      const now = nowDate.toISOString();

      const weighted: WeightedDecklistItem[] = [];
      let skipped = 0;

      for (const item of input) {
        const raw = safeParseJson(item.metadata);
        if (raw === undefined) {
          skipped += 1;
          continue;
        }
        const decoded = Schema.decodeUnknownEither(DecklistMetadataSchema, {
          onExcessProperty: "ignore",
        })(raw);

        if (Either.isLeft(decoded)) {
          skipped += 1;
          continue;
        }

        const meta = decoded.right;

        // Limitless files unclassified decks under "Other"; not a real archetype.
        if (UNCLASSIFIED_ARCHETYPES.has(meta.archetype.trim().toLowerCase())) {
          skipped += 1;
          continue;
        }

        // Filter by format boundary
        if (meta.tournament_date < formatStart) {
          skipped += 1;
          continue;
        }

        // Compute weight
        const days = daysBetween(meta.tournament_date, now);
        const weight = combinedWeight(meta.placement, days, halfLife);

        weighted.push({
          archetype: meta.archetype,
          cards: meta.cards.map((c) => ({
            category: c.category,
            count: c.count,
            name: c.name,
            number: c.number,
            set: c.set,
          })),
          eventTier: meta.event_tier,
          placement: meta.placement,
          platform: meta.platform,
          player: meta.player,
          sourceItemId: item.source_item_id,
          tournamentDate: meta.tournament_date,
          tournamentId: meta.tournament_id,
          tournamentName: meta.tournament_name,
          tournamentUrl: meta.tournament_url,
          variantName: meta.variant_name,
          weight,
        });
      }

      yield* Effect.logInfo(
        `Filter-weight: ${weighted.length} items weighted, ${skipped} skipped`,
      );

      // Group by archetype and discard underpopulated ones
      const byArchetype = new Map<string, WeightedDecklistItem[]>();
      for (const item of weighted) {
        const existing = byArchetype.get(item.archetype) ?? [];
        existing.push(item);
        byArchetype.set(item.archetype, existing);
      }

      const qualified: WeightedDecklistItem[] = [];
      const qualifiedArchetypes = new Set<string>();
      for (const [archetype, items] of byArchetype) {
        const distinctLists = new Set(items.map((i) => i.sourceItemId)).size;
        if (distinctLists >= minDistinctLists) {
          qualified.push(...items);
          qualifiedArchetypes.add(archetype);
        } else {
          yield* Effect.logDebug(
            `Dropping archetype "${archetype}": distinctLists=${String(distinctLists)} < ${String(minDistinctLists)}`,
          );
        }
      }

      const droppedCount = byArchetype.size - qualifiedArchetypes.size;
      yield* Effect.logInfo(
        `Filter-weight complete: ${qualified.length} items in ${qualifiedArchetypes.size} archetypes (${droppedCount} dropped)`,
      );

      return qualified;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Filter-weight pass failed: ${String(cause)}`,
          pass: "filter-weight",
        }),
      ),
    ),
  name: "filter-weight",
  outputSchema: WeightedDecklistItemSchema,
  outputTable: "archetype_profiler_weighted",
};

/** Safely parse JSON metadata — returns undefined on parse failure */
function safeParseJson(metadata: unknown): unknown {
  if (typeof metadata !== "string") return metadata;
  const result = Schema.decodeUnknownEither(Schema.parseJson(Schema.Unknown))(metadata);
  return Either.isRight(result) ? result.right : undefined;
}
