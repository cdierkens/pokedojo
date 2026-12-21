/**
 * `pnpm ops trigger <source>` — Manually trigger an ingest source run
 *
 * Dispatches a run via the Cloud Run /dispatch endpoint using gcloud identity token auth.
 * Supports triggering any known source or "all" to trigger all sources.
 */
import { Args, Command, Options } from "@effect/cli";
import { KNOWN_SOURCES } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

const INGEST_SERVICE_URL =
  "https://pokedojo-ingest-jrkqqru7iq-uc.a.run.app";

const sourceArg = Args.text({ name: "source" }).pipe(
  Args.withDescription(
    `Source to trigger (one of: ${[...KNOWN_SOURCES, "all"].join(", ")})`,
  ),
);

const dryRunOption = Options.boolean("dry-run").pipe(
  Options.withDefault(false),
  Options.withDescription("Show what would be triggered without dispatching"),
);

const getIdentityToken = (): Effect.Effect<string, Error> =>
  Effect.tryPromise({
    catch: () => new Error("Failed to get gcloud identity token. Run: gcloud auth login"),
    try: async () => {
      const { execSync } = await import("node:child_process");
      return execSync("gcloud auth print-identity-token", {
        encoding: "utf-8",
      }).trim();
    },
  });

const dispatchSource = (
  source: string,
  token: string,
): Effect.Effect<{ source: string; status: number }, Error> =>
  Effect.tryPromise({
    catch: (err) => new Error(`Dispatch failed for ${source}: ${String(err)}`),
    try: async () => {
      const res = await fetch(`${INGEST_SERVICE_URL}/dispatch`, {
        body: JSON.stringify({ params: {}, source }),
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      return { source, status: res.status };
    },
  });

export interface TriggerDeps {
  readonly dispatchSource: (
    source: string,
    token: string,
  ) => Effect.Effect<{ source: string; status: number }, Error>;
  readonly getIdentityToken: () => Effect.Effect<string, Error>;
}

const defaultDeps: TriggerDeps = { dispatchSource, getIdentityToken };

export type TriggerSourceResolution =
  | { readonly _tag: "Ok"; readonly sources: readonly string[] }
  | { readonly _tag: "Unknown"; readonly source: string };

export const resolveTriggerSources = (source: string): TriggerSourceResolution => {
  const sources = source === "all" ? [...KNOWN_SOURCES] : [source];
  const unknown = sources.find((candidate) => !KNOWN_SOURCES.some((known) => known === candidate));
  return unknown === undefined
    ? { _tag: "Ok", sources }
    : { _tag: "Unknown", source: unknown };
};

export const runTrigger = (
  options: { readonly dryRun: boolean; readonly source: string },
  deps: TriggerDeps = defaultDeps,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const resolved = resolveTriggerSources(options.source);
    if (resolved._tag === "Unknown") {
      yield* Effect.logError(`Unknown source: ${resolved.source}`);
      yield* Effect.logError(`Known sources: ${KNOWN_SOURCES.join(", ")}`);
      return yield* Effect.fail(new Error(`Unknown source: ${resolved.source}`));
    }

    const sources = resolved.sources;
    if (options.dryRun) {
      yield* Effect.log(`[DRY RUN] Would trigger: ${sources.join(", ")}`);
      return;
    }

    yield* Effect.log("Authenticating with gcloud...");
    const token = yield* deps.getIdentityToken();
    const failures: { source: string; status: number }[] = [];

    for (const s of sources) {
      const result = yield* deps.dispatchSource(s, token);
      const icon = result.status === 200 ? "✓" : "✗";
      if (result.status !== 200) failures.push({ source: result.source, status: result.status });
      yield* Effect.log(`  ${icon} ${result.source} → ${result.status}`);
    }

    if (failures.length === 0) {
      yield* Effect.log(`\nTriggered ${sources.length} source(s).`);
      return;
    }

    yield* Effect.log(
      `\nTriggered ${sources.length} source(s) with ${failures.length} failure(s).`,
    );
    return yield* Effect.fail(
      new Error(
        `Dispatch failed for ${failures.map((failure) => `${failure.source} (${String(failure.status)})`).join(", ")}`,
      ),
    );
  });

export const triggerCommand = Command.make(
  "trigger",
  { dryRun: dryRunOption, source: sourceArg },
  ({ dryRun, source }) => runTrigger({ dryRun, source }),
).pipe(Command.withDescription("Manually trigger an ingest source run"));
