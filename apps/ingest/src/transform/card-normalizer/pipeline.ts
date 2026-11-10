/**
 * Card Normalizer Pipeline — reads card + set rows from BigQuery and writes
 * normalized Firestore documents to `cards` and `sets` collections.
 *
 * Input: BQ rows where source='tcgdex' (both content_type='card' and 'set')
 * Output: Firestore documents keyed by Live code format
 *
 * Schedule: Daily 8:30 UTC (30min after tcgdex source)
 */
import type { Pipeline, PipelineSink } from "../types.js";

import { normalizePass } from "./pass-normalize.js";

export function makeCardNormalizerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Normalize TCGdex cards and sets into Firestore read models",
    inputQuery: (params) => ({
      // The TransformerBQReader defaults to LIMIT 100, and reads ordered by
      // `ingested_at DESC`, advancing the watermark to the newest row read —
      // any row past the limit is silently never projected. A new set can be
      // ~300 cards, a new series ~1000 rows, and a full TCGdex refresh (every
      // set re-served after an upstream rename) reached 20,758 rows on
      // 2026-10-02. Size the window for a whole-catalog refresh, not one set.
      limit: 25000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "tcgdex",
    }),
    name: "card-normalizer",
    passes: [normalizePass],
    schedule: "30 8 * * *",
    sink,
  };
}

export const cardNormalizerPipeline: Pipeline = makeCardNormalizerPipeline();
