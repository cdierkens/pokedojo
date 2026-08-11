import { Effect, Either, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";
import type { MatchupBaselineDoc } from "./types.js";

import { PassExecutionError } from "../errors.js";

const MatchupRowSchema = Schema.Struct({
  match_count: Schema.Number,
  opponent_archetype: Schema.String,
  opponent_name: Schema.String,
  win_pct: Schema.Number,
});

const MatchupMetadataSchema = Schema.Struct({
  archetype: Schema.String,
  format_window: Schema.String,
  matchups: Schema.Array(MatchupRowSchema),
});

const MatchupBaselineDocSchema = Schema.Struct({
  archetype: Schema.String,
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  matchCount: Schema.Number,
  opponentArchetype: Schema.String,
  winPct: Schema.Number,
});

export const normalizeMatchupBaselinesPass: Pass<RawItemRow, MatchupBaselineDoc> = {
  execute: (input: readonly RawItemRow[], _ctx: PassContext) =>
    Effect.gen(function* () {
      const docs: MatchupBaselineDoc[] = [];
      for (const item of input) {
        const decoded = Schema.decodeUnknownEither(MatchupMetadataSchema, { onExcessProperty: "ignore" })(item.metadata);
        if (Either.isLeft(decoded)) continue;
        for (const matchup of decoded.right.matchups) {
            const normalizedPct = matchup.win_pct <= 1 ? matchup.win_pct * 100 : matchup.win_pct;
            docs.push({
              archetype: decoded.right.archetype,
              formatWindow: decoded.right.format_window,
              lastUpdated: item.ingested_at,
              matchCount: matchup.match_count,
              opponentArchetype: matchup.opponent_archetype,
              winPct: normalizedPct,
            });
        }
      }
      return docs;
    }).pipe(
      Effect.mapError((cause) => new PassExecutionError({
        cause,
        message: `Normalize matchup baselines failed: ${String(cause)}`,
        pass: "normalize-matchup-baselines",
      })),
    ),
  name: "normalize-matchup-baselines",
  outputSchema: MatchupBaselineDocSchema,
  outputTable: "matchup_baseline_docs",
};
