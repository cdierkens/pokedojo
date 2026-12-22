/**
 * Pokemon Rules source — discovers official TCG rules documents from the
 * /us/play-pokemon/about/tournaments-rules-and-resources page.
 *
 * Destination: BQ (source='pokemon-rules', category=per-document, content_type='rules_document')
 * Scheduler:   Weekly (rules change 2-4x/year)
 * Discovery:   BrowserScraper loads resource page → parse document links
 * Work:        Download each document (PDF text extraction or HTML scrape) → BQ
 *
 * This source handles Phase 1 (discovery). The transformer pipeline
 * (rules-normalizer) handles Phase 2 (markdown/JSON output).
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { BrowserScraper } from "../browser-scrape.js";
import type { RulesCategory } from "../pokemon-com/rules-parser.js";
import type { GeminiServiceApi } from "../summarize/gemini.js";

import { stableContentHash } from "../bigquery/schema.js";
import { fetchAndExtractPdf } from "../pokemon-com/pdf-fetcher.js";
import { normalizeRulesDocument } from "../pokemon-com/rules-normalizer.js";
import {
  parseRulesResourcePage,
  RULES_RESOURCE_URL,
} from "../pokemon-com/rules-parser.js";

// --- Watermark shape ---

interface PokemonRulesWatermark {
  readonly contentHashes: Record<string, string>;
  readonly syncedAt: string;
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredSlugs: string[] = [];

// --- Factory ---

/**
 * Create a Pokemon Rules source with injected BigQuery writer and BrowserScraper.
 */
export const makePokemonRulesSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
  llm?: GeminiServiceApi;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const rawHashes = ctx.previousWatermark?.contentHashes;
    const contentHashes: Record<string, string> = {};
    if (rawHashes != null && typeof rawHashes === "object" && !Array.isArray(rawHashes)) {
      for (const [key, value] of Object.entries(rawHashes)) {
        if (typeof value === "string") contentHashes[key] = value;
      }
    }

    return Effect.succeed({
      contentHashes,
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      // Scrape the rules & resources page
      const scrapeResult = yield* deps.browserScraper
        .scrapeWithContext("pokemon", RULES_RESOURCE_URL)
        .pipe(
          Effect.mapError((cause) =>
            new DiscoverError({
              cause,
              message: `Failed to load rules page: ${cause._tag}`,
              source: "pokemon-rules",
            }),
          ),
        );

      if (scrapeResult.statusCode !== 200) {
        return yield* Effect.fail(
          new DiscoverError({
            cause: new Error(`HTTP ${scrapeResult.statusCode}`),
            message: `Rules page returned ${scrapeResult.statusCode}`,
            source: "pokemon-rules",
          }),
        );
      }

      // Parse the page for TCG-relevant document links
      const resources = parseRulesResourcePage(scrapeResult.html);

      yield* Effect.logInfo(
        `Discovered ${resources.length} TCG rules documents`,
      );

      // Check watermark for unchanged documents
      const watermark = ctx.lastRun?.watermark as PokemonRulesWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
      const prevHashes = watermark?.contentHashes ?? {};

      const units = resources.map((r) => ({
        id: r.slug,
        metadata: {
          category: r.category,
          isPdf: r.isPdf,
          prevContentHash: prevHashes[r.slug],
          section: r.section,
          title: r.title,
          url: r.url,
        },
      }));

      lastDiscoveredSlugs = units.map((u) => u.id);
      return dedupeUnits(units);
    }),

  displayName: "Pokémon Rules",

  getDiscoveryMetadata: () => ({ discoveredSlugs: [...lastDiscoveredSlugs] }),
  name: "pokemon-rules",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const url = typeof meta.url === "string" ? meta.url : "";
      const title = typeof meta.title === "string" ? meta.title : unit.id;
      const rawCategory =
        typeof meta.category === "string" ? meta.category : "general-policy";
      const category: RulesCategory = isRulesCategory(rawCategory) ? rawCategory : "general-policy";
      const isPdf = meta.isPdf === true;
      const section =
        typeof meta.section === "string" ? meta.section : "Unknown";

      if (!url) {
        yield* Effect.logWarning(`No URL for rules document: ${unit.id}`);
        return { rowsWritten: 0, skipped: "no-url" };
      }

      // Fetch the document content
      let content: string;

      if (isPdf) {
        // Fetch PDF via browser context and extract text with pdfjs-dist
        const extraction = yield* fetchAndExtractPdf(url).pipe(
          Effect.mapError(
            (cause) =>
              new WorkError(
                `PDF fetch failed for ${title}: ${cause.reason}`,
                cause,
              ),
          ),
        );
        content = extraction.text;
        yield* Effect.logInfo(
          `PDF extracted: ${title} (${extraction.pageCount} pages, ${extraction.totalChars} chars)`,
        );
      } else {
        // HTML documents — scrape with BrowserScraper
        const scrapeResult = yield* deps.browserScraper
          .scrapeWithContext("pokemon", url)
          .pipe(
            Effect.mapError(
              (cause) =>
                new WorkError(
                  `Failed to scrape ${url}: ${cause._tag}`,
                  cause,
                ),
            ),
          );

        if (scrapeResult.statusCode !== 200) {
          return yield* Effect.fail(
            new WorkError(
              `Document ${title} returned HTTP ${scrapeResult.statusCode}`,
              new Error(`HTTP ${scrapeResult.statusCode}`),
            ),
          );
        }

        content = scrapeResult.html;
      }

      // Content hash for change detection
      const hash = stableContentHash({ content, title, url });

      // Check if content changed since last run
      const prevHash =
        typeof meta.prevContentHash === "string"
          ? meta.prevContentHash
          : undefined;
      if (prevHash && prevHash === hash) {
        yield* Effect.logInfo(`No change: ${title}`);
        return { rowsWritten: 0, skipped: "unchanged" };
      }

      const row: RawItemRow = {
        category: normalizeCategory(category),
        content_hash: hash,
        content_type: "rules_document",
        ingested_at: new Date().toISOString(),
        metadata: {
          content_length: content.length,
          is_pdf: isPdf,
          section,
          source_url: url,
        },
        published_at: new Date().toISOString(),
        row_id: `pokemon-rules:${unit.id}`,
        run_id: ctx.runId,
        source: "pokemon-rules",
        source_item_id: unit.id,
        tags: [category, isPdf ? "pdf" : "html"],
        title,
      };

      const result = yield* deps.bqIngest
        .appendItems([row])
        .pipe(
          Effect.mapError(
            (e) => new WorkError(`BigQuery write failed: ${e.message}`, e),
          ),
        );

      // Write markdown/JSON output to docs/knowledge/
      yield* normalizeRulesDocument({
        category,
        content,
        contentHash: hash,
        isPdf,
        llm: deps.llm,
        slug: unit.id,
        sourceUrl: url,
        title,
      }).pipe(
        Effect.catchAll((e) => {
          return Effect.logWarning(`Normalize failed for ${unit.id}: ${e.reason}`);
        }),
      );

      return { rowsWritten: result.appendedCount };
    }),
});

// --- Helpers ---

const VALID_CATEGORIES: readonly RulesCategory[] = [
  "banned-list", "errata", "general-policy", "legality", "rulebook", "tournament-handbook",
];

function isRulesCategory(value: string): value is RulesCategory {
  return VALID_CATEGORIES.includes(value as RulesCategory); // eslint-disable-line @typescript-eslint/consistent-type-assertions -- type guard
}

/** Map rules categories to valid BQ CategoryLiteral values */
function normalizeCategory(cat: string): RawItemRow["category"] {
  // Most rules documents map to "rules-update"
  const mapping: Record<string, RawItemRow["category"]> = {
    "banned-list": "rules-update",
    errata: "rules-update",
    "general-policy": "rules-update",
    legality: "rules-update",
    rulebook: "core",
    "tournament-handbook": "rules-update",
  };
  return mapping[cat] ?? "rules-update";
}
