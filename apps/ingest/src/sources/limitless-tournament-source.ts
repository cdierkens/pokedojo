import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";

// --- Watermark shape ---

interface LimitlessTournamentWatermark {
  readonly processedIds: readonly string[];
  readonly syncedAt: string;
}

// --- Constants ---

const OFFICIAL_BASE = "https://limitlesstcg.com";
const OFFICIAL_EVENT_TYPES = "regional,international,worlds,special";
const OFFICIAL_TOURNAMENTS_URL =
  `${OFFICIAL_BASE}/tournaments?type=${encodeURIComponent(OFFICIAL_EVENT_TYPES)}&format=standard&time=3months`;

// --- Module-level state for discovery metadata ---

let lastDiscoveredIds: string[] = [];

// --- Factory ---

/**
 * Create a Limitless Tournament Source with injected BigQuery writer.
 *
 * Destination: BQ (source='limitless', category='tournament-results', content_type='tournament_result')
 * Scheduler:   pokedojo-tournament-sync-daily (ENABLED)
 * Discovery:   Scrapes limitlesstcg.com/tournaments filtered to official events only
 *              (regional, international, worlds, special) in standard format, last 3 months.
 * Work:        Fetches standings page per tournament, writes results to BQ.
 */
export const makeLimitlessTournamentSource = (deps: {
  bqIngest: BigQueryIngest;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const previousIds = Array.isArray(ctx.previousWatermark?.processedIds)
      ? ctx.previousWatermark.processedIds.filter(
          (id): id is string => typeof id === "string"
        )
      : [];
    const rawDiscoveredIds = ctx.run.metadata?.discoveredIds;
    const discoveredIds = Array.isArray(rawDiscoveredIds)
      ? rawDiscoveredIds.filter((id): id is string => typeof id === "string")
      : [];

    const merged: string[] = [];
    const seen = new Set<string>();
    for (const id of [...previousIds, ...discoveredIds]) {
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(id);
    }

    return Effect.succeed({
      processedIds: merged,
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.tryPromise({
      catch: (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to fetch Limitless tournaments: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "limitless-tournaments",
        }),
      try: async () => {
        const res = await fetch(OFFICIAL_TOURNAMENTS_URL);
        if (!res.ok) {
          return Promise.reject(new Error(`HTTP ${res.status}`));
        }
        const html = await res.text();
        const $ = cheerio.load(html);

        // Extract watermark from last run
        const watermark = ctx.lastRun?.watermark as LimitlessTournamentWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
        const processedIds = new Set(watermark?.processedIds ?? []);

        const units: { id: string; metadata: Record<string, unknown> }[] = [];

        $("tr[data-date][data-name]").each((_, row) => {
          const $row = $(row);
          const name = $row.attr("data-name") ?? "";
          const date = $row.attr("data-date") ?? "";
          const players = $row.attr("data-players") ?? "";
          const winner = $row.attr("data-winner") ?? "";
          const country = $row.attr("data-country") ?? "";

          if (!name) return;

          const link = $row.find('a[href^="/tournaments/"]').attr("href") ?? "";
          const idMatch = /\/tournaments\/(\d+)/.exec(link);
          const tournamentId = idMatch?.[1] ?? "";

          if (!tournamentId || processedIds.has(tournamentId)) return;

          units.push({
            id: tournamentId,
            metadata: { country, date, name, players, winner },
          });
        });

        lastDiscoveredIds = units.map((u) => u.id);
        return dedupeUnits(units);
      },
    }),

  displayName: "Limitless TCG",

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),
  name: "limitless-tournaments",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      // Fetch tournament detail page for top cut data
      const url = `${OFFICIAL_BASE}/tournaments/${unit.id}`;
      const res = yield* Effect.tryPromise({
        catch: (cause) =>
          new WorkError(
            `Failed to fetch tournament ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause
          ),
        try: () => fetch(url),
      });

      if (!res.ok) {
        return yield* Effect.fail(
          new WorkError(`Limitless returned ${res.status} for tournament ${unit.id}`)
        );
      }

      const html = yield* Effect.tryPromise({
        catch: (cause) =>
          new WorkError(
            `Failed to read tournament ${unit.id} body: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause
          ),
        try: () => res.text(),
      });

      // Parse top cut from standings table
      const $ = cheerio.load(html);
      const topCut: { deck: string; name: string; placement: number }[] = [];
      $("tr[data-rank][data-name]").each((_, row) => {
        if (topCut.length >= 8) return;
        const $row = $(row);
        const placement = parseInt($row.attr("data-rank") ?? "", 10);
        const name = $row.attr("data-name") ?? "";
        const deck = $row.attr("data-deck") ?? "";
        if (!isNaN(placement) && name) {
          topCut.push({ deck, name, placement });
        }
      });

      // Extract metadata from work unit
      const meta = unit.metadata != null && typeof unit.metadata === "object"
        ? unit.metadata as Record<string, unknown> // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
        : {};

      const name = typeof meta.name === "string" ? meta.name : `Tournament ${unit.id}`;
      const date = typeof meta.date === "string" ? meta.date : new Date().toISOString().slice(0, 10);
      const players = typeof meta.players === "string" ? meta.players : "0";
      const winner = typeof meta.winner === "string" ? meta.winner : "";
      const country = typeof meta.country === "string" ? meta.country : "";

      // Winner format is "CC-Name"
      const winnerName = winner.includes("-")
        ? winner.split("-").slice(1).join("-")
        : winner;

      const eventType = inferEventType(name);

      const tournamentData = {
        country,
        event_type: eventType,
        name,
        player_count: parseInt(players, 10) || 0,
        source_url: url,
        top_cut: topCut,
        winner: winnerName,
      };

      const hash = stableContentHash(tournamentData);

      const row: RawItemRow = {
        category: "tournament-results",
        content_hash: hash,
        content_type: "tournament_result",
        ingested_at: new Date().toISOString(),
        metadata: tournamentData,
        published_at: new Date(date).toISOString(),
        row_id: `limitless:tournament:${unit.id}`,
        run_id: ctx.runId,
        source: "limitless",
        source_item_id: unit.id,
        tags: [eventType],
        title: name,
      };

      const result = yield* deps.bqIngest
        .appendItems([row])
        .pipe(
          Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e))
        );

      return { rowsWritten: result.appendedCount };
    }),
});

// --- Helpers ---

/**
 * Infer canonical event-type slug from a tournament name.
 *
 * Slugs match the Limitless URL filter (`?type=regional,international,worlds,special`)
 * so downstream consumers can key off them directly (e.g., prestige weighting in
 * `pnpm ops meta`).
 */
function inferEventType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("international") || lower.includes("euic") || lower.includes("naic")) {
    return "international";
  }
  if (lower.includes("regional")) return "regional";
  if (lower.includes("special")) return "special";
  if (lower.includes("worlds") || lower.includes("world")) return "worlds";
  if (lower.includes("champions league")) return "champions-league";
  return "other";
}
