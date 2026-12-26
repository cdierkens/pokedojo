import type { WorkUnit } from "@pokedojo/ingest-framework";
import type { WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import * as cheerio from "cheerio";
import { Effect } from "effect";
import { createHash } from "node:crypto";

import type { BigQueryClient } from "../bigquery/client.js";
import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { readLatestRawItems } from "../bigquery/reader.js";
import { stableContentHash } from "../bigquery/schema.js";
import { dedupeBy } from "./dedupe-by.js";

// --- Constants ---

const OFFICIAL_BASE = "https://limitlesstcg.com";
const OFFICIAL_EVENT_TYPES = ["worlds", "international", "regional", "special"] as const;
/** Concurrent deck fetches within one tournament unit. */
const DECKLIST_FETCH_CONCURRENCY = 20;
/** Upper bound for existing official decklist identities loaded from BigQuery. */
const EXISTING_DECKLIST_LOOKUP_LIMIT = 100_000;

/**
 * Raw-item identity for Limitless official decklist rows. The discovery lookup
 * and work() row writer share this so the skip filter cannot drift from the
 * written identity.
 */
const LIMITLESS_DECKLIST_IDENTITY = {
  contentType: "deck_list",
  platform: "official",
  source: "limitless",
} as const;

interface ParsedCard {
  readonly category: string;
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

interface TournamentDeck extends Record<string, unknown> {
  readonly archetype: string;
  readonly country: string;
  readonly deck_id: string;
  readonly placement: number;
  readonly player: string;
  readonly variant_id: null | number;
  readonly variant_name: string;
}

/**
 * One work unit per tournament. Discovery already scrapes standings
 * tournament-by-tournament, so the whole tournament's decks travel together and
 * are written in a single batched append.
 */
interface TournamentMetadata extends Record<string, unknown> {
  readonly date: string;
  readonly event_tier: string;
  readonly name: string;
  readonly player_count: number;
  readonly players: readonly TournamentDeck[];
  readonly tournament_id: string;
  readonly tournament_url: string;
}

// --- Factory ---

/**
 * Create a Limitless Decklist Source with injected BigQuery dependencies.
 *
 * Destination: BQ (source='limitless', category='meta-analysis', content_type='decklist')
 * Scheduler:   pokedojo-decklist-sync-daily (ENABLED)
 * Discovery:   Fetches official tournament pages (same filter as tournament source:
 *              regional, international, worlds, special), scrapes standings to find
 *              published deck list links, and skips decks already stored in BQ so
 *              late-added decklists are ingested incrementally.
 * Work:        Fetches individual decklist page, extracts archetype + card list, writes to BQ.
 * Note:        Dispatch count scales with tournament size (e.g., 1000+ for a Regional).
 */
export const loadExistingLimitlessDeckIds = (
  client: BigQueryClient,
): Effect.Effect<ReadonlySet<string>, DiscoverError> =>
  readLatestRawItems(client, {
    limit: EXISTING_DECKLIST_LOOKUP_LIMIT,
    slice: {
      contentTypes: [LIMITLESS_DECKLIST_IDENTITY.contentType],
      sources: [LIMITLESS_DECKLIST_IDENTITY.source],
    },
    where: [`JSON_VALUE(metadata, '$.platform') = '${LIMITLESS_DECKLIST_IDENTITY.platform}'`],
  }).pipe(
    Effect.map((rows) => new Set(rows.map((row) => row.source_item_id))),
    Effect.mapError(
      (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to load existing Limitless decklist identities: ${cause.message}`,
          source: "limitless-decklists",
        }),
    ),
  );

export const makeLimitlessDecklistSource = (deps: {
  bqIngest: BigQueryIngest;
  existingDeckIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      Effect.gen(function* () {
        const existingDeckIds = yield* deps.existingDeckIds();
        return yield* Effect.tryPromise({
          catch: (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to discover deck lists: ${cause instanceof Error ? cause.message : String(cause)}`,
              source: "limitless-decklists",
            }),
          try: async () => {
            const tournamentIds: { date: string; eventTier: string; id: string; name: string; playerCount: number; tournamentUrl: string }[] = [];
            // The listing renders one row per tournament-day, and the same tournament
            // can appear under several event tiers. Without this guard a single
            // tournament was scraped once per listing row — one production run
            // emitted 43 units for the same deck, causing 43 fetches and 43
            // duplicate rows.
            const seenTournamentIds = new Set<string>();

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
                if (id && !seenTournamentIds.has(id)) {
                  seenTournamentIds.add(id);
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

            // One work unit per TOURNAMENT with new decks, not per decklist. Each
            // unit fetches its own decks and writes them in a single batched append;
            // emitting one unit per decklist meant one write per row.
            const units: { id: string; metadata: TournamentMetadata }[] = [];

            for (const tournament of tournamentIds) {
              const standingsRes = await fetch(`${OFFICIAL_BASE}/tournaments/${tournament.id}`);
              if (!standingsRes.ok) continue;
              const standingsHtml = await standingsRes.text();
              const $ = cheerio.load(standingsHtml);

              const players: TournamentDeck[] = [];

              $("tr[data-rank][data-name]").each((_, row) => {
                const $row = $(row);
                const deckLink = $row.find('a[href*="/decks/list/"]').attr("href") ?? "";
                const deckIdMatch = /\/decks\/list\/(\d+)/.exec(deckLink);
                const deckId = deckIdMatch?.[1];
                if (!deckId) return;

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

                players.push({
                  archetype,
                  country,
                  deck_id: deckId,
                  placement,
                  player,
                  variant_id: variantId,
                  variant_name: variantName,
                });
              });

              // The same deck id can appear on more than one standings row (a
              // player registering an identical list for two classes). Each
              // duplicate became its own fetch and its own row.
              // Keep the first occurrence in standings order.
              const distinctDecks = dedupeBy(players, (player) => player.deck_id);
              const newDecks = distinctDecks.filter((player) => !existingDeckIds.has(player.deck_id));

              if (newDecks.length === 0) continue;

              units.push({
                id: deckBatchUnitId(tournament.id, newDecks.map((player) => player.deck_id)),
                metadata: {
                  date: tournament.date,
                  event_tier: tournament.eventTier,
                  name: tournament.name,
                  player_count: tournament.playerCount,
                  players: newDecks,
                  tournament_id: tournament.id,
                  tournament_url: tournament.tournamentUrl,
                },
              });
            }

            return units;
          },
        });
      }),

    displayName: "Limitless TCG",
    name: "limitless-decklists",

    work: (unit, ctx: WorkContext) =>
      Effect.gen(function* () {
        const tournament = readTournamentMetadata(unit);

        // Fetch every deck in this tournament concurrently, then write them all in
        // ONE batched append. Concurrency keeps a large tournament inside the Cloud
        // Run request timeout.
        const outcomes = yield* Effect.all(
          tournament.players.map((player) =>
            fetchDecklist(player.deck_id).pipe(
              Effect.either,
              Effect.map((result) =>
                result._tag === "Right"
                  ? { html: result.right, player }
                  : { error: `Failed to fetch deck list ${player.deck_id}: ${result.left.message}`, player },
              ),
            ),
          ),
          { concurrency: DECKLIST_FETCH_CONCURRENCY },
        );

        const failures = outcomes.filter((o) => "error" in o);
        const rows: RawItemRow[] = [];

        for (const outcome of outcomes) {
          if ("error" in outcome) continue;
          const { html, player } = outcome;
          const cards = parseDecklistCards(html);
          const totalCards = cards.reduce((sum, c) => sum + c.count, 0);

          const deckData = {
            archetype: player.archetype,
            cards,
            country: player.country,
            deck_image_url: `https://s3.limitlesstcg.com/decklists/${player.deck_id}.png`,
            event_tier: tournament.event_tier,
            placement: player.placement,
            platform: LIMITLESS_DECKLIST_IDENTITY.platform,
            player: player.player,
            player_count: tournament.player_count,
            source_url: `${OFFICIAL_BASE}/decks/list/${player.deck_id}`,
            total_cards: totalCards,
            tournament_date: tournament.date,
            tournament_id: tournament.id,
            tournament_name: tournament.name,
            tournament_url: tournament.tournament_url,
            // Variant fields propagated from discover(). Older ingested rows /
            // manual dispatches without variant metadata fall back to null +
            // archetype so downstream consumers can treat variant_name as
            // always-present.
            variant_id: player.variant_id,
            variant_name: player.variant_name,
          };

          rows.push({
            category: "meta-analysis",
            content_hash: stableContentHash(deckData),
            content_type: LIMITLESS_DECKLIST_IDENTITY.contentType,
            ingested_at: new Date().toISOString(),
            metadata: deckData,
            published_at: new Date(tournament.date).toISOString(),
            // Identity must stay stable across runs — a run-scoped row_id defeats
            // de-duplication entirely (ADR 0010, rule 2).
            row_id: `limitless:deck:${player.deck_id}`,
            run_id: ctx.runId,
            source: LIMITLESS_DECKLIST_IDENTITY.source,
            source_item_id: player.deck_id,
            tags: [player.archetype.toLowerCase().replace(/\s+/g, "-")],
            title: `${player.archetype} by ${player.player} (${getOrdinalSuffix(player.placement)} - ${tournament.name})`,
          });
        }

        if (rows.length > 0) {
          yield* deps.bqIngest
            .appendItems(rows)
            .pipe(
              Effect.mapError((cause) => new WorkError(`BigQuery merge failed: ${cause.message}`, cause)),
            );
        }

        // Any fetch failure fails the unit so the tournament is retried. Rows
        // already appended are superseded on read, so the retry is safe.
        if (failures.length > 0) {
          return yield* Effect.fail(
            new WorkError(
              `Tournament ${tournament.id}: ${String(failures.length)}/${String(tournament.players.length)} deck fetches failed (${failures
                .map((f) => ("error" in f ? f.error : ""))
                .slice(0, 3)
                .join("; ")})`,
            ),
          );
        }

        return { rowsWritten: rows.length };
      }),
  });
// --- Helpers ---

function deckBatchUnitId(tournamentId: string, deckIds: readonly string[]): string {
  const digest = createHash("sha256")
    .update([...deckIds].sort().join("|"))
    .digest("hex")
    .slice(0, 16);
  return `${tournamentId}:${digest}`;
}

function fetchDecklist(deckId: string): Effect.Effect<string, Error> {
  const url = `${OFFICIAL_BASE}/decks/list/${deckId}`;
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to fetch deck list ${deckId}: ${String(cause)}`),
      try: () => fetch(url),
    });
    if (!res.ok) return yield* Effect.fail(new Error(`Limitless returned ${res.status} for deck list ${deckId}`));
    return yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to read deck list ${deckId} body: ${String(cause)}`),
      try: () => res.text(),
    });
  });
}

function getOrdinalSuffix(n: number): string {
  if (n <= 0) return `${n}th`;
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  const suffix = s[(v - 20) % 10] || s[v] || s[0];
  return `${n}${suffix}`;
}

function isTournamentDeck(value: unknown): value is TournamentDeck {
  if (value == null || typeof value !== "object") return false;
  const record: Record<string, unknown> = { ...value };
  return typeof record.deck_id === "string" && typeof record.archetype === "string" && typeof record.player === "string";
}

function parseDecklistCards(html: string): ParsedCard[] {
  const $ = cheerio.load(html);
  const cards: ParsedCard[] = [];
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

  return cards;
}

function readTournamentMetadata(unit: WorkUnit): TournamentMetadata & { readonly id: string } {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const players = Array.isArray(record.players)
    ? record.players.filter(isTournamentDeck).map((deck) => ({
        ...deck,
        // Variant fields are propagated from discover(). Units dispatched without
        // them (older docs, manual dispatches) fall back to null + archetype so
        // downstream consumers can treat variant_name as always-present.
        variant_id: typeof deck.variant_id === "number" ? deck.variant_id : null,
        variant_name: typeof deck.variant_name === "string" ? deck.variant_name : deck.archetype,
      }))
    : [];
  const tournamentId = typeof record.tournament_id === "string" ? record.tournament_id : unit.id;
  return {
    date: typeof record.date === "string" ? record.date : new Date().toISOString().slice(0, 10),
    event_tier: typeof record.event_tier === "string" ? record.event_tier : "",
    id: tournamentId,
    name: typeof record.name === "string" ? record.name : "Unknown",
    player_count: typeof record.player_count === "number" ? record.player_count : players.length,
    players,
    tournament_id: tournamentId,
    tournament_url:
      typeof record.tournament_url === "string" ? record.tournament_url : `${OFFICIAL_BASE}/tournaments/${tournamentId}`,
  };
}
