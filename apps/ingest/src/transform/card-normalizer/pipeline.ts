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
      // The TransformerBQReader defaults to LIMIT 100. A new set can be ~300
      // cards, and a new series (e.g. the Mega Evolution series) can land
      // ~1000 rows in a single day. If the limit truncates an incremental run,
      // the watermark advances past the dropped rows and they are silently
      // never projected — the exact coverage gap this pipeline exists to fix.
      limit: 5000,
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
