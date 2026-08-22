import { Firestore } from "@google-cloud/firestore";
import { Data, Effect, Layer } from "effect";
/**
 * Curate job entrypoint: reads recent items from BigQuery, runs AI summarization,
 * and writes the resulting edition to Firestore.
 *
 * Usage:
 *   pnpm curate-newsletter                -- curate for today
 *   pnpm curate-newsletter --date 2026-05-28  -- re-run for a specific date
 *
 * Requires:
 *   - Google Cloud Application Default Credentials (ADC)
 *   - GOOGLE_GENAI_API_KEY env var (for Gemini summarization)
 */
import { randomUUID } from "node:crypto";

import type { EditionDocument } from "./editions/store.js";

import { BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryReader, BigQueryReaderLive } from "./bigquery/reader.js";
import { toNewsletterItem } from "./bigquery/schema.js";
import {
  CreatorHistory,
  CreatorHistoryLive,
} from "./editions/creator-history.js";
import { EditionStore, EditionStoreLive, FirestoreClient } from "./editions/store.js";
import { summarize } from "./summarize/pipeline.js";

const LOOKBACK_DAYS = 7;
const HISTORY_LOOKBACK_WEEKS = 4;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Content types eligible for the newsletter pipeline (allowlist). */
const NEWSLETTER_CONTENT_TYPES = [
  "article",
  "community_video",
  "post",
  "tournament_result",
  "tweet",
  "vod_transcript",
] as const;

// ---------------------------------------------------------------------------
// Exported helpers (tested independently)
// ---------------------------------------------------------------------------

export class DateFlagError extends Data.TaggedError("DateFlagError")<{
  readonly message: string;
}> {}

export const parseDateFlag = (
  argv: readonly string[],
): Effect.Effect<Date | undefined, DateFlagError> =>
  Effect.gen(function* () {
    const flagIndex = argv.indexOf("--date");
    if (flagIndex === -1) {
      return undefined;
    }

    const rawValue = argv[flagIndex + 1];
    if (!rawValue || !/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
      return yield* Effect.fail(
        new DateFlagError({
          message: `Invalid --date value: ${rawValue ?? ""}`,
        }),
      );
    }

    const parsed = new Date(`${rawValue}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) {
      return yield* Effect.fail(
        new DateFlagError({
          message: `Invalid --date value: ${rawValue}`,
        }),
      );
    }

    return parsed;
  });

export const parseDaysFlag = (
  argv: readonly string[],
): Effect.Effect<number, DateFlagError> =>
  Effect.gen(function* () {
    const flagIndex = argv.indexOf("--days");
    if (flagIndex === -1) {
      return LOOKBACK_DAYS;
    }

    const rawValue = argv[flagIndex + 1];
    if (!rawValue || !/^\d+$/.test(rawValue)) {
      return yield* Effect.fail(
        new DateFlagError({
          message: `Invalid --days value: ${rawValue ?? ""}`,
        }),
      );
    }

    const days = Number(rawValue);
    if (!Number.isInteger(days) || days < 1) {
      return yield* Effect.fail(
        new DateFlagError({
          message: `Invalid --days value: ${rawValue}`,
        }),
      );
    }

    return days;
  });

export function countCreatorAppearances(
  edition: Pick<EditionDocument, "sections">,
): readonly { readonly creatorId: string; readonly storyCount: number }[] {
  const counts = new Map<string, number>();

  for (const section of edition.sections) {
    for (const story of section.stories) {
      for (const source of story.sources) {
        counts.set(source.label, (counts.get(source.label) ?? 0) + 1);
      }
    }
  }

  return Array.from(counts.entries())
    .map(([creatorId, storyCount]) => ({ creatorId, storyCount }))
    .sort(
      (left, right) =>
        right.storyCount - left.storyCount
        || left.creatorId.localeCompare(right.creatorId),
    );
}

export function resolveQueryWindow(
  runDate: Date | undefined,
  now: Date,
  lookbackDays = LOOKBACK_DAYS,
): {
  readonly editionDate: string;
  readonly since: Date;
  readonly until?: Date;
} {
  const baseDate = runDate ?? now;
  const since = new Date(baseDate.getTime() - lookbackDays * MILLISECONDS_PER_DAY);

  if (!runDate) {
    return {
      editionDate: baseDate.toISOString().slice(0, 10),
      since,
    };
  }

  return {
    editionDate: runDate.toISOString().slice(0, 10),
    since,
    until: new Date(runDate.getTime() + MILLISECONDS_PER_DAY),
  };
}

// ---------------------------------------------------------------------------
// Main program
// ---------------------------------------------------------------------------

const program = Effect.gen(function* () {
  const runId = randomUUID();
  const runDate = yield* parseDateFlag(process.argv.slice(2));
  const lookbackDays = yield* parseDaysFlag(process.argv.slice(2));
  const window = resolveQueryWindow(runDate, new Date(), lookbackDays);

  yield* Effect.logInfo(`Starting curation run: ${runId}`);
  yield* Effect.logInfo(`Querying items since: ${window.since.toISOString()}`);
  if (window.until) {
    yield* Effect.logInfo(`Querying items until: ${window.until.toISOString()}`);
  }

  const reader = yield* BigQueryReader;
  const rows = yield* reader.queryLatestPerItem({
    includeContentTypes: NEWSLETTER_CONTENT_TYPES,
    publishedSince: window.since,
    publishedUntil: window.until,
  });
  yield* Effect.logInfo(`Read ${rows.length} unique items from BigQuery`);

  if (rows.length === 0) {
    yield* Effect.logWarning("No items found in BigQuery — skipping curation");
    return;
  }

  const items = rows.map(toNewsletterItem);

  // Load creator history for inter-edition decay
  const creatorHistoryService = yield* CreatorHistory;
  const creatorHistory = yield* creatorHistoryService.getRecentAppearances(
    HISTORY_LOOKBACK_WEEKS,
  );

  // Run AI summarization with history context
  const edition = yield* summarize(items, { creatorHistory });
  yield* Effect.logInfo(`Edition generated: "${edition.intro.slice(0, 60)}..."`);

  const doc: EditionDocument = {
    generatedAt: new Date().toISOString(),
    id: window.editionDate,
    intro: edition.intro,
    itemCount: items.length,
    runId,
    sections: edition.sections,
    status: "draft",
  };

  const store = yield* EditionStore;
  yield* store.saveEdition(doc);
  yield* Effect.logInfo(`Edition saved to Firestore: ${window.editionDate}`);

  // Record creator appearances for future decay
  const creatorCounts = countCreatorAppearances(doc);
  yield* creatorHistoryService.recordAppearances(doc.id, creatorCounts);
  yield* Effect.logInfo(`Recorded ${String(creatorCounts.length)} creator history rows`);
});

// --- Run ---
const FirestoreClientLive = Layer.succeed(FirestoreClient, {
  instance: new Firestore(),
});

const runnable = program.pipe(
  Effect.provide(BigQueryReaderLive),
  Effect.provide(BigQueryClientLive),
  Effect.provide(CreatorHistoryLive),
  Effect.provide(EditionStoreLive),
  Effect.provide(FirestoreClientLive),
);

Effect.runPromise(runnable).catch((err) => {
  process.stderr.write(`Curate job failed: ${String(err)}\n`);
  process.exit(1);
});
