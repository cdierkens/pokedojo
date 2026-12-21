/**
 * `pnpm ops set-catalog` — Regenerate the committed set catalog
 * (`packages/logic/src/set-catalog/catalog.generated.ts`) from Firestore `sets`
 * plus the image coverage report, so the pure browser-side module can never
 * drift from the source of truth.
 *
 * Usage:
 *   pnpm ops set-catalog                        — Rewrite the module
 *   pnpm ops set-catalog --check                — Exit 1 if the committed module is stale (CI)
 *   pnpm ops set-catalog --coverage <path>      — Use a local coverage.json instead of the CDN copy
 */
import { Command, Options } from "@effect/cli";
import { FileSystem, HttpClient, HttpClientResponse, Path } from "@effect/platform";
import { NodeHttpClient } from "@effect/platform-node";
import { SetCatalogQueries, SetCatalogQueriesLayer } from "@pokedojo/db";
import {
  buildSetCatalog,
  diffSetCatalog,
  isRetiredSetId,
  renderSetCatalogModule,
  selfHostedSetIdsFromCoverage,
  SET_CATALOG,
  SET_CATALOG_REGEN_COMMAND,
} from "@pokedojo/logic";
import { Data, Duration, Effect, Option, Schedule } from "effect";

const DEFAULT_COVERAGE_URL = "https://storage.googleapis.com/cdn.pokedojo.pro/coverage.json";

const checkFlag = Options.boolean("check").pipe(
  Options.withDescription("Do not write; fail if the committed catalog differs from Firestore"),
  Options.withDefault(false),
);

const coverageOption = Options.file("coverage").pipe(
  Options.withDescription(`Local image coverage report (default: ${DEFAULT_COVERAGE_URL})`),
  Options.optional,
);

export class CoverageLoadError extends Data.TaggedError("CoverageLoadError")<{
  readonly cause: unknown;
  readonly source: string;
}> {
  override get message(): string {
    const detail = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return `Could not load image coverage report from ${this.source}: ${detail}`;
  }
}

export class SetCatalogStaleError extends Data.TaggedError("SetCatalogStaleError")<{
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}> {
  override get message(): string {
    const parts = [
      this.added.length > 0 ? `added: ${this.added.join(", ")}` : null,
      this.changed.length > 0 ? `changed: ${this.changed.join(", ")}` : null,
      this.removed.length > 0 ? `removed: ${this.removed.join(", ")}` : null,
    ].filter((p): p is string => p !== null);
    return `Set catalog is stale (${parts.join("; ")}). Run \`${SET_CATALOG_REGEN_COMMAND}\` and commit the result.`;
  }
}

const CDN_FETCH_TIMEOUT = Duration.seconds(15);
const CDN_RETRY = Schedule.exponential(Duration.millis(500)).pipe(Schedule.intersect(Schedule.recurs(3)));

const parseJson = (source: string, text: string) =>
  Effect.try({
    catch: (cause) => new CoverageLoadError({ cause, source }),
    try: (): unknown => JSON.parse(text),
  });

const loadCoverage = (localPath: Option.Option<string>): Effect.Effect<unknown, CoverageLoadError, FileSystem.FileSystem | HttpClient.HttpClient> =>
  Effect.gen(function* () {
    if (Option.isSome(localPath)) {
      const fs = yield* FileSystem.FileSystem;
      const text = yield* fs
        .readFileString(localPath.value)
        .pipe(Effect.mapError((cause) => new CoverageLoadError({ cause, source: localPath.value })));
      return yield* parseJson(localPath.value, text);
    }
    const client = yield* HttpClient.HttpClient;
    return yield* client.get(DEFAULT_COVERAGE_URL).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.timeout(CDN_FETCH_TIMEOUT),
      Effect.retry(CDN_RETRY),
      Effect.mapError((cause) => new CoverageLoadError({ cause, source: DEFAULT_COVERAGE_URL })),
    );
  });

export interface SetCatalogOptions {
  readonly check: boolean;
  readonly coverage: Option.Option<string>;
}

export const runSetCatalog = ({ check, coverage }: SetCatalogOptions) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const fs = yield* FileSystem.FileSystem;
    const queries = yield* SetCatalogQueries;

    const [sets, coverageRaw] = yield* Effect.all([queries.listAll(), loadCoverage(coverage)], {
      concurrency: "unbounded",
    });

    const retired = sets.filter((set) => isRetiredSetId(set.tcgdexId));
    if (retired.length > 0) {
      console.log(`Ignoring ${retired.length} retired set id(s): ${retired.map((set) => set.tcgdexId).join(", ")}`);
      console.log("Run `pnpm ops prune-retired-sets` to remove their documents.");
    }

    const selfHosted = yield* selfHostedSetIdsFromCoverage(coverageRaw);
    const fresh = yield* buildSetCatalog(sets, selfHosted);
    const diff = diffSetCatalog(SET_CATALOG, fresh);
    const drift = diff.added.length + diff.changed.length + diff.removed.length;

    if (check) {
      if (drift > 0) return yield* Effect.fail(new SetCatalogStaleError(diff));
      console.log(`Set catalog is up to date (${fresh.length} sets, ${selfHosted.size} self-hosted).`);
      return;
    }

    const target = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "packages",
      "logic",
      "src",
      "set-catalog",
      "catalog.generated.ts",
    );
    yield* fs.writeFileString(target, renderSetCatalogModule(fresh));
    console.log(
      `Wrote ${fresh.length} sets (${fresh.filter((s) => s.selfHosted).length} self-hosted) to ${path.relative(process.cwd(), target)}` +
        (drift > 0 ? ` — ${drift} entr${drift === 1 ? "y" : "ies"} changed.` : " — no changes."),
    );
  });

export const handleSetCatalogError = (error: unknown) =>
  Effect.sync(() => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}
`);
    process.exitCode = 1;
  });

export const setCatalogCommand = Command.make("set-catalog", {
  check: checkFlag,
  coverage: coverageOption,
}).pipe(
  Command.withDescription("Regenerate the committed set catalog from Firestore + the image coverage report"),
  Command.withHandler(({ check, coverage }) =>
    runSetCatalog({ check, coverage }).pipe(
      Effect.provide(SetCatalogQueriesLayer),
      Effect.provide(NodeHttpClient.layer),
      Effect.catchAll(handleSetCatalogError),
    ),
  ),
);
