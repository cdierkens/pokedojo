import type { WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";

// --- Constants ---

const OFFICIAL_BASE = "https://limitlesstcg.com";
const OFFICIAL_EVENT_TYPES = ["worlds", "international", "regional", "special"] as const;

// --- Factory ---

/**
 * Create a Limitless Decklist Source with injected BigQuery writer.
 *
 * Destination: BQ (source='limitless', category='meta-analysis', content_type='decklist')
 * Scheduler:   pokedojo-decklist-sync-daily (ENABLED)
 * Discovery:   Fetches official tournament pages (same filter as tournament source:
 *              regional, international, worlds, special), scrapes standings to find
 *              all published deck list links.
 * Work:        Fetches individual decklist page, extracts archetype + card list, writes to BQ.
 * Note:        Dispatch count scales with tournament size (e.g., 1000+ for a Regional).
 */
export const makeLimitlessDecklistSource = (deps: {
  bqIngest: BigQueryIngest;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      Effect.tryPromise({
        catch: (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover deck lists: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "limitless-decklists",
          }),
        try: async () => {
          const tournamentIds: { date: string; eventTier: string; id: string; name: string; playerCount: number; tournamentUrl: string }[] = [];

          for (const tier of OFFICIAL_EVENT_TYPES) {
            const tournamentsUrl = `${OFFICIAL_BASE}/tournaments?type=${tier}&format=standard&time=3months`;
            const tournamentsRes = await fetch(tournamentsUrl);
            if (!tournamentsRes.ok) {
              return Promise.reject(new Error(`HTTP ${tournamentsRes.status} fetching tournaments`));
            }
            const tournamentsHtml = await tournamentsRes.text();
            const $tournaments = cheerio.load(tournamentsHtml);

            $tournaments("tr[data-date][data-name]").each((_, row) => {
              const $row = $tournaments(row);
              const name = $row.attr("data-name") ?? "";
              const date = $row.attr("data-date") ?? "";
              const players = Number.parseInt($row.attr("data-players") ?? "", 10);
              const link = $row.find('a[href^="/tournaments/"]').attr("href") ?? "";
              const idMatch = /\/tournaments\/(\d+)/.exec(link);
              const id = idMatch?.[1] ?? "";
              if (id) {
                tournamentIds.push({
                  date,
                  eventTier: tier,
                  id,
                  name,
                  playerCount: Number.isNaN(players) ? 0 : players,
                  tournamentUrl: `${OFFICIAL_BASE}/tournaments/${id}`,
                });
              }
            });
          }

          // Step 2: For each tournament, fetch standings and extract deck list links
          const units: { id: string; metadata: Record<string, unknown> }[] = [];

          for (const tournament of tournamentIds) {
            const standingsRes = await fetch(`${OFFICIAL_BASE}/tournaments/${tournament.id}`);
            if (!standingsRes.ok) continue;
            const standingsHtml = await standingsRes.text();
            const $ = cheerio.load(standingsHtml);

            $("tr[data-rank][data-name]").each((_, row) => {
              const $row = $(row);
              const deckLink = $row.find('a[href*="/decks/list/"]').attr("href") ?? "";
              const deckIdMatch = /\/decks\/list\/(\d+)/.exec(deckLink);
              if (!deckIdMatch) return;

              const deckId = deckIdMatch[1];
              const placement = parseInt($row.attr("data-rank") ?? "", 10);
              const player = $row.attr("data-name") ?? "";
              const archetype = $row.attr("data-deck") ?? "";
              const country = $row.attr("data-country") ?? "";

              // Limitless embeds fine-grained variant classification in the deck-icon
              // cell as: <a href="/decks/<archId>?variant=<n>"><span data-tooltip="Full Variant Name">
              // When Limitless has not sub-classified the list, the href lacks ?variant
              // and the tooltip equals the coarse archetype. We capture both so downstream
              // cohort queries can filter on the fine label without re-scraping.
              const variantAnchor = $row.find('a[href^="/decks/"]').filter((_i, el) => {
                const href = $(el).attr("href") ?? "";
                return /^\/decks\/\d+(\?|$)/.test(href);
              }).first();
              const variantHref = variantAnchor.attr("href") ?? "";
              const variantIdMatch = /[?&]variant=(\d+)/.exec(variantHref);
              const variantId = variantIdMatch === null ? null : parseInt(variantIdMatch[1], 10);
              const tooltipName = variantAnchor.find("span[data-tooltip]").attr("data-tooltip") ?? "";
              const variantName = tooltipName === "" ? archetype : tooltipName;

              units.push({
                id: deckId,
                metadata: {
                  archetype,
                  country,
                  event_tier: tournament.eventTier,
                  placement,
                  platform: "official",
                  player,
                  player_count: tournament.playerCount,
                  tournament_date: tournament.date,
                  tournament_id: tournament.id,
                  tournament_name: tournament.name,
                  tournament_url: tournament.tournamentUrl,
                  variant_id: variantId,
                  variant_name: variantName,
                },
              });
            });
          }

          return units;
        },
      }),

    displayName: "Limitless TCG",
    name: "limitless-decklists",

    work: (unit, ctx: WorkContext) =>
      Effect.gen(function* () {
        // Fetch individual deck list page
        const url = `${OFFICIAL_BASE}/decks/list/${unit.id}`;
        const res = yield* Effect.tryPromise({
          catch: (cause) =>
            new WorkError(
              `Failed to fetch deck list ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
              cause
            ),
          try: () => fetch(url),
        });

        if (!res.ok) {
          return yield* Effect.fail(
            new WorkError(`Limitless returned ${res.status} for deck list ${unit.id}`)
          );
        }

        const html = yield* Effect.tryPromise({
          catch: (cause) =>
            new WorkError(
              `Failed to read deck list ${unit.id} body: ${cause instanceof Error ? cause.message : String(cause)}`,
              cause
            ),
          try: () => res.text(),
        });

        const $ = cheerio.load(html);

        // Parse cards from deck list
        const cards: { category: string; count: number; name: string; number: string; set: string }[] = [];
        let currentCategory = "unknown";

        $(".decklist-column").each((_, col) => {
          const heading = $(col).find(".decklist-column-heading").text().trim().toLowerCase();
          if (heading.includes("pokémon") || heading.includes("pokemon")) {
            currentCategory = "pokemon";
          } else if (heading.includes("trainer")) {
            currentCategory = "trainer";
          } else if (heading.includes("energy")) {
            currentCategory = "energy";
          }

          $(col).find(".decklist-card").each((_, card) => {
            const $card = $(card);
            const count = parseInt($card.find(".card-count").text().trim(), 10);
            const name = $card.find(".card-name").text().trim();
            const set = $card.attr("data-set") ?? "";
            const number = $card.attr("data-number") ?? "";
            if (!isNaN(count) && name) {
              cards.push({ category: currentCategory, count, name, number, set });
            }
          });
        });

        const totalCards = cards.reduce((sum, c) => sum + c.count, 0);

        // Extract metadata from work unit
        const meta = unit.metadata != null && typeof unit.metadata === "object"
          ? unit.metadata as Record<string, unknown> // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

        const player = typeof meta.player === "string" ? meta.player : "Unknown";
        const placement = typeof meta.placement === "number" ? meta.placement : 0;
        const archetype = typeof meta.archetype === "string" ? meta.archetype : "Unknown";
        const tournamentId = typeof meta.tournament_id === "string" ? meta.tournament_id : "";
        const tournamentName = typeof meta.tournament_name === "string" ? meta.tournament_name : "";
        const tournamentDate = typeof meta.tournament_date === "string" ? meta.tournament_date : new Date().toISOString().slice(0, 10);
        const country = typeof meta.country === "string" ? meta.country : "";
        const eventTier = typeof meta.event_tier === "string" ? meta.event_tier : undefined;
        const platform = typeof meta.platform === "string" ? meta.platform : undefined;
        const playerCount = typeof meta.player_count === "number" ? meta.player_count : undefined;
        const tournamentUrl = typeof meta.tournament_url === "string" ? meta.tournament_url : undefined;
        // Variant fields propagated from discover(). Older ingested rows / manual
        // dispatches without variant metadata fall back to null + archetype so
        // downstream consumers can treat variant_name as always-present.
        const variantId = typeof meta.variant_id === "number" ? meta.variant_id : null;
        const variantName = typeof meta.variant_name === "string" ? meta.variant_name : archetype;

        const deckData = {
          archetype,
          cards,
          country,
          deck_image_url: `https://s3.limitlesstcg.com/decklists/${unit.id}.png`,
          event_tier: eventTier,
          placement,
          platform,
          player,
          player_count: playerCount,
          source_url: url,
          total_cards: totalCards,
          tournament_date: tournamentDate,
          tournament_id: tournamentId,
          tournament_name: tournamentName,
          tournament_url: tournamentUrl,
          variant_id: variantId,
          variant_name: variantName,
        };

        const hash = stableContentHash(deckData);

        const row: RawItemRow = {
          category: "meta-analysis",
          content_hash: hash,
          content_type: "deck_list",
          ingested_at: new Date().toISOString(),
          metadata: deckData,
          published_at: new Date(tournamentDate).toISOString(),
          row_id: `limitless:deck:${unit.id}:${ctx.runId}`,
          run_id: ctx.runId,
          source: "limitless",
          source_item_id: unit.id,
          tags: [archetype.toLowerCase().replace(/\s+/g, "-")],
          title: `${archetype} by ${player} (${getOrdinalSuffix(placement)} - ${tournamentName})`,
        };

        // Upsert by list identity so re-crawls of the same tournament don't append duplicates.
        const result = yield* deps.bqIngest
          .mergeItems([row], ["source_item_id", "source", "content_type"])
          .pipe(
            Effect.mapError((e) => new WorkError(`BigQuery merge failed: ${e.message}`, e))
          );

        return { rowsWritten: result.mergedCount };
      }),
  });

// --- Helpers ---

function getOrdinalSuffix(n: number): string {
  if (n <= 0) return `${n}th`;
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  const suffix = s[(v - 20) % 10] || s[v] || s[0];
  return `${n}${suffix}`;
}
