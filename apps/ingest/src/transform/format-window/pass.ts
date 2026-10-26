import type { FormatWindowDoc } from "@pokedojo/types";

import { FormatWindowDocSchema, FormatWindowLabelSchema } from "@pokedojo/types";
import { Effect, Either, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";

const SOURCE_URL = "https://limitlesstcg.com/decks";
const isFormatWindowLabel = Schema.is(FormatWindowLabelSchema);

const MetaSnapshotMetadataSchema = Schema.Struct({
  format: Schema.optional(Schema.String),
});

const formatOf = (row: RawItemRow): string | undefined => {
  const decoded = Schema.decodeUnknownEither(MetaSnapshotMetadataSchema, { onExcessProperty: "ignore" })(row.metadata);
  return Either.isRight(decoded) ? decoded.right.format : undefined;
};

/**
 * Project the latest Limitless meta run into the current Standard window.
 *
 * A run is identified by `run_id`; rows without one fall back to their
 * `ingested_at`. The newest run wins. Every row in it must carry the same
 * non-empty `BASE-LATEST` label. Anything else emits nothing, so the sink
 * leaves the last good document untouched.
 */
export function projectFormatWindow(rows: readonly RawItemRow[]): readonly FormatWindowDoc[] {
  const runs = new Map<string, RawItemRow[]>();
  for (const row of rows) {
    const key = row.run_id.length > 0 ? row.run_id : row.ingested_at;
    const group = runs.get(key);
    if (group === undefined) runs.set(key, [row]);
    else group.push(row);
  }

  let newest: null | readonly RawItemRow[] = null;
  let newestAt = "";
  for (const group of runs.values()) {
    const groupAt = group.reduce(
      (latest, row) => (row.ingested_at > latest ? row.ingested_at : latest),
      group[0]?.ingested_at ?? "",
    );
    if (newest === null || groupAt > newestAt) {
      newest = group;
      newestAt = groupAt;
    }
  }

  if (newest === null) return [];

  const fetchedAt = new Date(newestAt);
  if (Number.isNaN(fetchedAt.getTime())) return [];

  const labels = newest.map(formatOf);
  const label = labels[0];
  if (label === undefined || label.length === 0) return [];
  if (!labels.every((candidate) => candidate === label)) return [];
  if (!isFormatWindowLabel(label)) return [];

  return [{
    fetchedAt: fetchedAt.toISOString(),
    label,
    ruleset: { id: "standard", label: "Standard" },
    sourceUrl: SOURCE_URL,
  }];
}

export const formatWindowPass: Pass<RawItemRow, FormatWindowDoc> = {
  execute: (input: readonly RawItemRow[], _ctx: PassContext) =>
    Effect.gen(function* () {
      const docs = projectFormatWindow(input);
      if (docs.length === 0 && input.length > 0) {
        yield* Effect.logWarning(
          "format-window: rows were present but no valid BASE-LATEST window was emitted",
        );
      }
      return docs;
    }),
  name: "format-window",
  outputSchema: FormatWindowDocSchema,
};
