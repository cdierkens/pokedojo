/**
 * `pnpm ops trigger <source>` — Manually trigger an ingest source run
 *
 * Dispatches a run via the Cloud Run /dispatch endpoint using gcloud identity token auth.
 * Supports triggering any known source or "all" to trigger all sources.
 */
import { Args, Command, Options } from "@effect/cli";
import { Effect } from "effect";

import { KNOWN_SOURCES } from "@pokedojo/ingest-framework";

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

export const triggerCommand = Command.make("trigger", { dryRun: dryRunOption, source: sourceArg }, ({ dryRun, source }) =>
  Effect.gen(function* () {
    const sources =
      source === "all"
        ? [...KNOWN_SOURCES]
        : [source];

    // Validate source names
    for (const s of sources) {
      if (!KNOWN_SOURCES.includes(s as (typeof KNOWN_SOURCES)[number])) {
        yield* Effect.logError(`Unknown source: ${s}`);
        yield* Effect.logError(
          `Known sources: ${KNOWN_SOURCES.join(", ")}`,
        );
        return;
      }
    }

    if (dryRun) {
      yield* Effect.log(`[DRY RUN] Would trigger: ${sources.join(", ")}`);
      return;
    }

    yield* Effect.log("Authenticating with gcloud...");
    const token = yield* getIdentityToken();

    for (const s of sources) {
      const result = yield* dispatchSource(s, token);
      const icon = result.status === 200 ? "✓" : "✗";
      yield* Effect.log(`  ${icon} ${result.source} → ${result.status}`);
    }

    yield* Effect.log(`\nTriggered ${sources.length} source(s).`);
  }),
).pipe(Command.withDescription("Manually trigger an ingest source run"));
