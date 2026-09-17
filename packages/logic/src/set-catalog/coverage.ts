import { Data, Effect, ParseResult, Schema } from "effect";

/** The subset of the image coverage report the catalog needs. */
const CoverageReportSchema = Schema.Struct({
  imageKeys: Schema.Record({ key: Schema.String, value: Schema.String }),
});

export class CoverageReportError extends Data.TaggedError("CoverageReportError")<{
  readonly message: string;
}> {}

/**
 * The tcgdexIds that have at least one image in the coverage report — i.e.
 * the sets whose images are self-hosted. Image keys are `{tcgdexId}-{localId}`;
 * tcgdexIds may contain `-`, so the last separator is the split point. A localId
 * with its own dash yields a bogus set id that matches nothing, which is harmless
 * here: any sibling card with a plain localId still marks the set self-hosted.
 */
export function selfHostedSetIdsFromCoverage(raw: unknown): Effect.Effect<ReadonlySet<string>, CoverageReportError> {
  return Schema.decodeUnknown(CoverageReportSchema, { onExcessProperty: "ignore" })(raw).pipe(
    Effect.mapError(
      (error) =>
        new CoverageReportError({
          message: `Malformed image coverage report: ${ParseResult.TreeFormatter.formatErrorSync(error)}`,
        }),
    ),
    Effect.map((report) => {
      const ids = new Set<string>();
      for (const key of Object.keys(report.imageKeys)) {
        const idx = key.lastIndexOf("-");
        if (idx > 0) ids.add(key.slice(0, idx));
      }
      return ids;
    }),
  );
}
