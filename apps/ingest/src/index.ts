import { NodeFileSystem, NodeHttpClient } from "@effect/platform-node";
import { Command } from "commander";
import { Cause, Effect } from "effect";
import * as fs from "fs";
import * as path from "path";

import type { RawItemRow } from "./bigquery/schema.js";
import type { PassContext } from "./transform/types.js";

import { BigQueryClient, BigQueryClientLive } from "./bigquery/client.js";
import { Crawler } from "./crawler.js";
import { FirestoreClientLive } from "./firestore-client.js";
import { GlossaryExtractService, GlossaryExtractServiceLive } from "./glossary-extract.js";
import { GlossaryGenerateServiceLive, GlossaryGenerateServiceTag } from "./glossary-generate.js";
import { MetaService, MetaServiceLive } from "./meta.js";
import { parseJustinBasilHtml } from "./parser.js";
import { RegionalService, RegionalServiceLive } from "./regional.js";
import { RegistryService, RegistryServiceLive } from "./registry.js";
import { GeminiService, GeminiServiceLive } from "./summarize/gemini.js";
import { parseDecklistsFromTranscript, toPassContextDecklists } from "./transform/decision-trainer/decklist-parser.js";
import { decisionTrainerPipeline } from "./transform/decision-trainer/pipeline.js";
import { PassExecutionError } from "./transform/errors.js";
import { createNewsletterPipeline } from "./transform/newsletter/pipeline.js";
import { runPipeline } from "./transform/runner.js";
import { YouTubeService, YouTubeServiceLive } from "./youtube.js";

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

const writeStderr = (line = ""): void => {
  process.stderr.write(`${line}\n`);
};

const exitWithCause = (prefix: string, cause: Cause.Cause<unknown>): never => {
  writeStderr(prefix);
  writeStderr(Cause.pretty(cause));
  process.exit(1);
};

const program = new Command();

program
  .name("pokedojo-ingest")
  .description("Scrape and ingest content for PokeDojo")
  .version("0.0.0");

program
  .command("fetch")
  .description("Fetch and parse a single URL")
  .argument("<url>", "URL to fetch")
  .action((url: string) => {
    writeStdout(`Fetching ${url}...`);
    return fetch(url)
      .then((response) => {
        if (!response.ok) {
          return Promise.reject(
            new Error(`Failed to fetch ${url}: ${response.statusText}`),
          );
        }
        return response.text();
      })
      .then((html) => {
        const result = parseJustinBasilHtml(html, url);

        writeStdout(`Success! Page title: ${result.title}`);
        writeStdout("\n--- MARKDOWN START ---\n");
        writeStdout(result.markdown);
        writeStdout("\n--- MARKDOWN END ---\n");
      })
      .catch((error: unknown) => {
        writeStderr(`Error fetching URL: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      });
  });

program
  .command("scrape")
  .description("Recursively scrape the entire site")
  .option("-s, --start <url>", "Start URL", "https://www.justinbasil.com/")
  .option("-d, --delay <ms>", "Delay between requests in ms", "500")
  .option("-o, --output <dir>", "Output directory", "./data")
  .action(async (options) => {
    const startUrl = options.start;
    const urlObj = new URL(startUrl);
    
    const crawler = new Crawler({
      baseDomain: urlObj.hostname,
      delayMs: parseInt(options.delay),
      outputDir: path.resolve(options.output),
      startUrl: startUrl,
    });

    writeStdout(`Starting crawl from ${startUrl}...`);
    await crawler.run();
  });

program
  .command("registry-sync")
  .description("Sync Standard-legal card metadata from TCGdex.dev to Firestore")
  .action(async () => {
    const runnable = Effect.gen(function* () {
      const service = yield* RegistryService;
      return yield* service.syncStandardCards();
    }).pipe(
      Effect.provide(RegistryServiceLive),
      Effect.provide(NodeHttpClient.layer),
      Effect.provide(FirestoreClientLive)
    );

    const result = await Effect.runPromiseExit(runnable);
    
    if (result._tag === "Success") {
      writeStdout(`Sync complete. Total cards in registry: ${result.value}`);
    } else {
      exitWithCause("Sync failed:", result.cause);
    }
  });

program
  .command("meta-sync")
  .description("Sync recent tournament standings and decklists from Play Limitless")
  .option("-d, --days <number>", "Number of past days to sync", "7")
  .action(async (options) => {
    const days = parseInt(options.days);
    const runnable = Effect.gen(function* () {
      const service = yield* MetaService;
      return yield* service.syncRecentTournaments(days);
    }).pipe(
      Effect.provide(MetaServiceLive),
      Effect.provide(NodeHttpClient.layer),
      Effect.provide(FirestoreClientLive)
    );

    const result = await Effect.runPromiseExit(runnable);
    
    if (result._tag === "Success") {
      writeStdout(`Meta sync complete. Total standings synced: ${result.value}`);
    } else {
      exitWithCause("Meta sync failed:", result.cause);
    }
  });

program
  .command("regional-sync")
  .description("Sync Regional Championship standings and decklists from pokedata.ovh")
  .option("-e, --events <ids>", "Comma-separated event IDs to sync", "203,204,205")
  .action(async (options) => {
    const eventIds = options.events.split(",").map((id: string) => id.trim());
    const runnable = Effect.gen(function* () {
      const service = yield* RegionalService;
      return yield* service.syncRegionals(eventIds);
    }).pipe(
      Effect.provide(RegionalServiceLive),
      Effect.provide(NodeHttpClient.layer),
      Effect.provide(FirestoreClientLive)
    );

    const result = await Effect.runPromiseExit(runnable);
    
    if (result._tag === "Success") {
      writeStdout(`Regional sync complete. Total standings synced: ${result.value}`);
    } else {
      exitWithCause("Regional sync failed:", result.cause);
    }
  });

program
  .command("youtube-sync")
  .description("Fetch YouTube transcripts for tournament videos and store in Firestore")
  .argument("<urls...>", "YouTube video URLs to process")
  .action(async (urls: string[]) => {
    const runnable = Effect.gen(function* () {
      const service = yield* YouTubeService;
      return yield* service.syncVideos(urls);
    }).pipe(
      Effect.provide(YouTubeServiceLive),
      Effect.provide(NodeHttpClient.layer),
      Effect.provide(FirestoreClientLive)
    );

    const result = await Effect.runPromiseExit(runnable);
    
    if (result._tag === "Success") {
      writeStdout(`YouTube sync complete. Total videos synced: ${result.value}`);
    } else {
      exitWithCause("YouTube sync failed:", result.cause);
    }
  });

program
  .command("glossary-extract")
  .description("Extract glossary terms from scraped markdown files")
  .option("-d, --data-dir <path>", "Path to data directory", "./data")
  .action(async (options) => {
    const dataDir = path.resolve(options.dataDir);

    const runnable = Effect.gen(function* () {
      const service = yield* GlossaryExtractService;
      return yield* service.extractGlossaryFromDirectory(dataDir);
    }).pipe(
      Effect.provide(GlossaryExtractServiceLive),
      Effect.provide(NodeFileSystem.layer)
    );

    const result = await Effect.runPromiseExit(runnable);

    if (result._tag === "Success") {
      writeStdout(`Extracted ${result.value.length} glossary terms:`);
      writeStdout(JSON.stringify(result.value, null, 2));
    } else {
      exitWithCause("Glossary extraction failed:", result.cause);
    }
  });

program
  .command("glossary-generate")
  .description("Generate glossary MDX files from extracted terms")
  .option("-d, --data-dir <path>", "Path to data directory", "./data")
  .option("-o, --output-dir <path>", "Path to output directory", "../../apps/web/app/content/glossary-generated")
  .action(async (options) => {
    const dataDir = path.resolve(options.dataDir);
    const outputDir = path.resolve(options.outputDir);

    const runnable = Effect.gen(function* () {
      const service = yield* GlossaryGenerateServiceTag;
      return yield* service.generateGlossaryFiles(dataDir, outputDir);
    }).pipe(
      Effect.provide(GlossaryGenerateServiceLive),
      Effect.provide(GlossaryExtractServiceLive),
      Effect.provide(NodeFileSystem.layer)
    );

    const result = await Effect.runPromiseExit(runnable);

    if (result._tag === "Success") {
      writeStdout(`Generated ${result.value} glossary MDX files in ${outputDir}`);
    } else {
      exitWithCause("Glossary generation failed:", result.cause);
    }
  });

program
  .command("glossary-merge")
  .description("Merge generated glossary with hand-crafted glossary files")
  .option("-g, --generated-dir <path>", "Path to generated glossary directory", "../../apps/web/app/content/glossary-generated")
  .option("-e, --existing-dir <path>", "Path to existing glossary directory", "../../apps/web/app/content/glossary")
  .action(async (options) => {
    const generatedDir = path.resolve(options.generatedDir);
    const existingDir = path.resolve(options.existingDir);

    const runnable = Effect.gen(function* () {
      const service = yield* GlossaryGenerateServiceTag;
      return yield* service.mergeWithExistingGlossary(generatedDir, existingDir);
    }).pipe(
      Effect.provide(GlossaryGenerateServiceLive),
      Effect.provide(GlossaryExtractServiceLive),
      Effect.provide(NodeFileSystem.layer)
    );

    const result = await Effect.runPromiseExit(runnable);

    if (result._tag === "Success") {
      const { copied, merged, skipped } = result.value;
      writeStdout("Glossary merge complete:");
      writeStdout(`  Merged (hand-crafted + frequency/weight): ${merged}`);
      writeStdout(`  Copied (generated only): ${copied}`);
      writeStdout(`  Skipped (hand-crafted only): ${skipped}`);
    } else {
      exitWithCause("Glossary merge failed:", result.cause);
    }
  });

program
  .command("transform")
  .description("Run the decision-trainer pipeline against a transcript file")
  .argument("<transcript>", "Path to transcript markdown file")
  .option("-p, --pass <number>", "Start from a specific pass (0-based)", "0")
  .option("-o, --output <path>", "Write JSON output to file instead of Firestore")
  .option("--dry-run", "Run pipeline but don't write to Firestore")
  .action(async (transcriptPath: string, options: { dryRun?: boolean; output?: string; pass: string }) => {
    const resolvedPath = path.resolve(transcriptPath);
    if (!fs.existsSync(resolvedPath)) {
      writeStderr(`Transcript file not found: ${resolvedPath}`);
      process.exit(1);
    }

    const transcript = fs.readFileSync(resolvedPath, "utf-8");
    writeStdout(`Read transcript: ${resolvedPath} (${transcript.length} chars)`);

    // Parse decklists from the transcript
    const parsedDecklists = parseDecklistsFromTranscript(transcript);
    writeStdout(`Player A decklist: ${parsedDecklists.playerA.length} unique cards`);
    writeStdout(`Player B decklist: ${parsedDecklists.playerB.length} unique cards`);

    if (parsedDecklists.playerA.length === 0 || parsedDecklists.playerB.length === 0) {
      writeStderr("Warning: Could not parse decklists from transcript. Pipeline may produce incomplete results.");
    }

    const startFromPass = parseInt(options.pass, 10);
    const runId = `decision-trainer-${Date.now()}`;

    const runnable = Effect.gen(function* () {
      const llm = yield* GeminiService;

      const ctx: PassContext = {
        decklists: toPassContextDecklists(parsedDecklists),
        llm,
        params: {},
        passOutputs: {},
        runId,
      };

      // Pipeline input: wrap transcript as an extraction input item
      const input = [{
        content_type: "vod_transcript",
        metadata: { transcript },
        source_item_id: `file:${path.basename(resolvedPath, ".md")}`,
      }];

      writeStdout(`\nRunning pipeline "${decisionTrainerPipeline.name}" (starting from pass ${startFromPass})...`);
      writeStdout(`Run ID: ${runId}\n`);

      const result = yield* runPipeline({
        ctx,
        input,
        passes: decisionTrainerPipeline.passes,
        startFromPass,
        writeToBQ: (_table, _rows) => Effect.succeed(undefined), // Skip BQ writes for CLI
      });

      // Report results
      for (const pr of result.passResults) {
        const status = pr.errors.length > 0 ? "⚠️" : "✅";
        writeStdout(`${status} Pass "${pr.passName}": ${pr.inputCount} in → ${pr.outputCount} out`);
        for (const err of pr.errors) {
          writeStderr(`   Error: ${err}`);
        }
      }

      writeStdout(`\nPipeline status: ${result.status}`);
      writeStdout(`Total scenarios generated: ${result.outputs.length}`);

      return result;
    }).pipe(
      Effect.provide(GeminiServiceLive),
    );

    const result = await Effect.runPromiseExit(runnable);

    if (result._tag !== "Success") {
      exitWithCause("Pipeline failed:", result.cause);
    }

    // TypeScript doesn't narrow after never-returning function, so we access directly
    const pipelineResult = (result._tag === "Success") ? result.value : undefined;
    if (!pipelineResult) return;

    // Write output
    if (options.output) {
      const outputPath = path.resolve(options.output);
      fs.writeFileSync(outputPath, JSON.stringify(pipelineResult.outputs, null, 2));
      writeStdout(`\nOutput written to: ${outputPath}`);
    } else if (!options.dryRun && pipelineResult.outputs.length > 0) {
      writeStdout(`\nWriting ${pipelineResult.outputs.length} scenarios to Firestore...`);

      const writeRunnable = Effect.gen(function* () {
        const { getDb } = yield* Effect.tryPromise({
          catch: (e) => new PassExecutionError({
            message: `Failed to import db: ${e instanceof Error ? e.message : String(e)}`,
            pass: "firestore-write",
          }),
          try: () => import("@pokedojo/db").then(m => ({ getDb: m.getDb })),
        });

        const db = getDb();
        const batch = db.batch();

        for (const scenario of pipelineResult.outputs) {
          if (scenario && typeof scenario === "object" && "slug" in scenario) {
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed via "in" check
            const slug = String((scenario as Record<string, unknown>).slug);
            const docRef = db.collection("scenarios").doc(slug);
            batch.set(docRef, scenario);
          }
        }

        yield* Effect.tryPromise({
          catch: (e) => new PassExecutionError({
            message: `Firestore batch write failed: ${e instanceof Error ? e.message : String(e)}`,
            pass: "firestore-write",
          }),
          try: () => batch.commit(),
        });

        return pipelineResult.outputs.length;
      });

      const writeResult = await Effect.runPromiseExit(writeRunnable);
      if (writeResult._tag === "Success") {
        writeStdout(`✅ Written ${writeResult.value} scenarios to Firestore`);
      } else {
        exitWithCause("Firestore write failed:", writeResult.cause);
      }
    } else if (options.dryRun) {
      writeStdout("\n(dry-run mode — no Firestore write)");
      if (pipelineResult.outputs.length > 0) {
        writeStdout("\nFirst scenario preview:");
        writeStdout(JSON.stringify(pipelineResult.outputs[0], null, 2).slice(0, 2000));
      }
    }
  });

program
  .command("newsletter")
  .description("Run the newsletter pipeline: BQ → cluster → rank → write → Firestore")
  .option("--since <date>", "Only include items ingested after this ISO date")
  .option("--dry-run", "Run pipeline but don't write to Firestore")
  .option("-o, --output <path>", "Write JSON output to file instead of Firestore")
  .action(async (options: { dryRun?: boolean; output?: string; since?: string }) => {
    writeStdout("📰 Newsletter Pipeline");
    writeStdout("=".repeat(40));

    // 1. Query BigQuery for raw items
    const queryRunnable = Effect.gen(function* () {
      const bq = yield* BigQueryClient;
      const since = options.since ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      writeStdout(`Querying BQ for items since ${since}...`);

      const query = `
        SELECT * FROM \`${bq.dataset}.${bq.table}\`
        WHERE ingested_at >= @since
          AND content_type NOT IN ('card', 'deck_list', 'vod_transcript')
        ORDER BY published_at DESC
      `;

      const [rows] = yield* Effect.tryPromise({
        catch: (e) => new PassExecutionError({
          message: `BigQuery query failed: ${e instanceof Error ? e.message : String(e)}`,
          pass: "bq-query",
        }),
        try: () => bq.instance.query({ params: { since }, query }),
      });

      writeStdout(`Found ${rows.length} items from BQ`);
      return rows;
    }).pipe(Effect.provide(BigQueryClientLive));

    const queryResult = await Effect.runPromiseExit(queryRunnable);
    if (queryResult._tag !== "Success") {
      exitWithCause("BigQuery query failed:", queryResult.cause);
    }
    // TypeScript doesn't narrow after never-returning function
    const rows = (queryResult._tag === "Success") ? queryResult.value : undefined;
    if (!rows) return;

    if (rows.length === 0) {
      writeStdout("No items found. Try a wider --since date.");
      return;
    }

    // 2. Run pipeline — cluster pass handles RawItemRow→NewsletterItem conversion internally
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- BQ rows match RawItemRow shape
    const rawItems = rows as unknown as RawItemRow[];
    writeStdout(`${rawItems.length} items ready for pipeline`);

    const runId = `newsletter-${Date.now()}`;
    const pipelineRunnable = Effect.gen(function* () {
      const llm = yield* GeminiService;
      const ctx: PassContext = {
        llm,
        params: { since: options.since },
        passOutputs: {},
        rawItems,
        runId,
      };

      writeStdout(`\nRunning pipeline (run: ${runId})...\n`);

      const result = yield* runPipeline({
        ctx,
        input: rawItems,
        passes: createNewsletterPipeline(undefined!).passes, // sink handled separately
        startFromPass: 0,
        writeToBQ: (_table, _rows) => Effect.succeed(undefined),
      });

      for (const pr of result.passResults) {
        const status = pr.errors.length > 0 ? "⚠️" : "✅";
        writeStdout(`${status} Pass "${pr.passName}": ${pr.inputCount} in → ${pr.outputCount} out`);
        for (const err of pr.errors) {
          writeStderr(`   Error: ${err}`);
        }
      }

      writeStdout(`\nPipeline status: ${result.status}`);
      return result;
    }).pipe(Effect.provide(GeminiServiceLive));

    const pipelineResult = await Effect.runPromiseExit(pipelineRunnable);
    if (pipelineResult._tag !== "Success") {
      exitWithCause("Pipeline failed:", pipelineResult.cause);
    }

    // TypeScript doesn't narrow after never-returning function
    const result = (pipelineResult._tag === "Success") ? pipelineResult.value : undefined;
    if (!result) return;

    // 3. Output
    if (options.output) {
      const outputPath = path.resolve(options.output);
      fs.writeFileSync(outputPath, JSON.stringify(result.outputs, null, 2));
      writeStdout(`\nOutput written to: ${outputPath}`);
    } else if (!options.dryRun && result.outputs.length > 0) {
      writeStdout(`\nWriting edition to Firestore...`);
      const writeRunnable = Effect.gen(function* () {
        const { getDb } = yield* Effect.tryPromise({
          catch: (e) => new PassExecutionError({
            message: `Failed to import db: ${e instanceof Error ? e.message : String(e)}`,
            pass: "firestore-write",
          }),
          try: () => import("@pokedojo/db").then(m => ({ getDb: m.getDb })),
        });
        const db = getDb();
        const sink = createNewsletterPipeline(db).sink!;
        const sinkResult = yield* sink.write(result.outputs, {
          params: {},
          pipelineName: "newsletter",
          runId,
        });
        return sinkResult;
      });

      const writeResult = await Effect.runPromiseExit(writeRunnable);
      if (writeResult._tag === "Success") {
        writeStdout(`✅ Written ${writeResult.value.documentsWritten} edition(s) to Firestore`);
      } else {
        exitWithCause("Firestore write failed:", writeResult.cause);
      }
    } else if (options.dryRun) {
      writeStdout("\n(dry-run mode — no Firestore write)");
      if (result.outputs.length > 0) {
        writeStdout("\nEdition preview:");
        writeStdout(JSON.stringify(result.outputs[0], null, 2).slice(0, 3000));
      }
    }
  });

program
  .command("approve-scenarios")
  .description("Review and approve/reject draft scenarios")
  .action(async () => {
    const { approveScenarios } = await import("./commands/approve-scenarios.js");
    await approveScenarios();
  });

program.parse();
