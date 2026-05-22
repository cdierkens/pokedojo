import { NodeFileSystem, NodeHttpClient } from "@effect/platform-node";
import { Command } from "commander";
import { Cause, Effect } from "effect";
import * as path from "path";

import { Crawler } from "./crawler.js";
import { FirestoreClientLive } from "./firestore-client.js";
import { GlossaryExtractService, GlossaryExtractServiceLive } from "./glossary-extract.js";
import { GlossaryGenerateServiceLive, GlossaryGenerateServiceTag } from "./glossary-generate.js";
import { MetaService, MetaServiceLive } from "./meta.js";
import { parseJustinBasilHtml } from "./parser.js";
import { RegionalService, RegionalServiceLive } from "./regional.js";
import { RegistryService, RegistryServiceLive } from "./registry.js";
import { YouTubeService, YouTubeServiceLive } from "./youtube.js";

const program = new Command();

program
  .name("pokedojo-ingest")
  .description("Scrape and ingest content for PokeDojo")
  .version("0.0.0");

program
  .command("fetch")
  .description("Fetch and parse a single URL")
  .argument("<url>", "URL to fetch")
  .action(async (url: string) => {
    console.log(`Fetching ${url}...`);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.statusText}`);
      }
      const html = await response.text();
      const result = parseJustinBasilHtml(html, url);
      
      console.log(`Success! Page title: ${result.title}`);
      console.log("\n--- MARKDOWN START ---\n");
      console.log(result.markdown);
      console.log("\n--- MARKDOWN END ---\n");
    } catch (error) {
      console.error(`Error fetching URL: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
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

    console.log(`Starting crawl from ${startUrl}...`);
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
      console.log(`Sync complete. Total cards in registry: ${result.value}`);
    } else {
      console.error("Sync failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`Meta sync complete. Total standings synced: ${result.value}`);
    } else {
      console.error("Meta sync failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`Regional sync complete. Total standings synced: ${result.value}`);
    } else {
      console.error("Regional sync failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`YouTube sync complete. Total videos synced: ${result.value}`);
    } else {
      console.error("YouTube sync failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`Extracted ${result.value.length} glossary terms:`);
      console.log(JSON.stringify(result.value, null, 2));
    } else {
      console.error("Glossary extraction failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`Generated ${result.value} glossary MDX files in ${outputDir}`);
    } else {
      console.error("Glossary generation failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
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
      console.log(`Glossary merge complete:`);
      console.log(`  Merged (hand-crafted + frequency/weight): ${merged}`);
      console.log(`  Copied (generated only): ${copied}`);
      console.log(`  Skipped (hand-crafted only): ${skipped}`);
    } else {
      console.error("Glossary merge failed:");
      console.error(Cause.pretty(result.cause));
      process.exit(1);
    }
  });

program.parse();
