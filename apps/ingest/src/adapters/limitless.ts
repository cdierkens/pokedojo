/**
 * Limitless TCG adapter — fetches official Play! Pokémon tournament results.
 *
 * Two data sources on the same platform:
 *
 * 1. limitlesstcg.com/tournaments — Official Play! Pokémon events (Regionals,
 *    Internationals, Special Events, Champions League, Worlds). Server-rendered
 *    HTML with data-* attributes containing date, players, winner, etc.
 *    This is the PRIMARY source for competitive TCG results.
 *
 * 2. play.limitlesstcg.com/api — Community-hosted online events. JSON API with
 *    full standings. Only surfaced for very large events (300+ players).
 *
 * No browser context is required — both are plain HTTP.
 */
import * as cheerio from "cheerio";
import { Effect, Schema } from "effect";

import type { EnrichedNewsletterItem } from "./newsletter-item.js";

// --- Error types ---

export class LimitlessApiError extends Schema.TaggedError<LimitlessApiError>()(
  "LimitlessApiError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class LimitlessParseError extends Schema.TaggedError<LimitlessParseError>()(
  "LimitlessParseError",
  { message: Schema.String },
) {}

// --- Constants ---

const OFFICIAL_BASE = "https://limitlesstcg.com";

/**
 * Official event types supported by server-side filtering:
 * regional, international, worlds, special
 * Comma-separated in query param. "time=3months" keeps results recent.
 */
const OFFICIAL_EVENT_TYPES = "regional,international,worlds,special";
const OFFICIAL_TOURNAMENTS_URL =
  `${OFFICIAL_BASE}/tournaments?type=${encodeURIComponent(OFFICIAL_EVENT_TYPES)}&format=standard&time=3months`;

const COMMUNITY_BASE = "https://play.limitlesstcg.com";
const COMMUNITY_API = `${COMMUNITY_BASE}/api`;

/** Only surface community events with 300+ players */
const COMMUNITY_MIN_PLAYERS = 300;

// --- Schemas (community API) ---

const CommunityTournamentSchema = Schema.Struct({
  date: Schema.String,
  format: Schema.NullOr(Schema.String),
  game: Schema.String,
  id: Schema.String,
  name: Schema.String,
  organizerId: Schema.Number,
  players: Schema.Number,
});

// ============================================================
// OFFICIAL PLAY! POKEMON RESULTS (limitlesstcg.com)
// ============================================================

/**
 * Scrape recent official Play! Pokémon results from limitlesstcg.com.
 * Returns Regionals, Internationals, Special Events, Champions League, etc.
 *
 * Data is parsed from server-rendered HTML table rows with data-* attributes:
 * data-date, data-country, data-name, data-format, data-players, data-winner
 */
export const scrapeOfficialResults = (options?: {
  maxResults?: number;
}): Effect.Effect<
  EnrichedNewsletterItem[],
  LimitlessApiError | LimitlessParseError
> => {
  const maxResults = options?.maxResults ?? 10;

  return Effect.tryPromise({
    catch: (e) =>
      new LimitlessApiError({
        message: `Failed to fetch official results: ${String(e)}`,
        statusCode: 0,
      }),
    try: () =>
      fetch(OFFICIAL_TOURNAMENTS_URL).then((r) => {
        if (!r.ok) {
          return Promise.reject(new Error(`HTTP ${r.status}`));
        }
        return r.text();
      }),
  }).pipe(
    Effect.flatMap((html) => parseOfficialTournaments(html, maxResults)),
  );
};

/**
 * Scrape top cut results for a specific official tournament.
 * Returns player names and placements from the results table.
 */
export const scrapeOfficialTopCut = (
  tournamentId: string,
  topN = 8,
): Effect.Effect<
  { name: string; placement: number }[],
  LimitlessApiError | LimitlessParseError
> => {
  const url = `${OFFICIAL_BASE}/tournaments/${tournamentId}`;

  return Effect.tryPromise({
    catch: (e) =>
      new LimitlessApiError({
        message: `Failed to fetch tournament ${tournamentId}: ${String(e)}`,
        statusCode: 0,
      }),
    try: () =>
      fetch(url).then((r) => {
        if (!r.ok) {
          return Promise.reject(new Error(`HTTP ${r.status}`));
        }
        return r.text();
      }),
  }).pipe(
    Effect.flatMap((html) => parseTopCut(html, topN)),
  );
};

// ============================================================
// COMMUNITY MEGA-EVENTS (play.limitlesstcg.com API)
// ============================================================

/**
 * Fetch recent large community tournaments (300+ players).
 * These are NOT official but are competitively meaningful for meta analysis.
 */
export const scrapeCommunityMegaEvents = (options?: {
  maxResults?: number;
  minPlayers?: number;
}): Effect.Effect<
  EnrichedNewsletterItem[],
  LimitlessApiError
> => {
  const minPlayers = options?.minPlayers ?? COMMUNITY_MIN_PLAYERS;
  const maxResults = options?.maxResults ?? 5;
  const url = `${COMMUNITY_API}/tournaments?game=PTCG&format=STANDARD&limit=200`;

  return Effect.tryPromise({
    catch: (e) =>
      new LimitlessApiError({
        message: `Failed to fetch community API: ${String(e)}`,
        statusCode: 0,
      }),
    try: () =>
      fetch(url).then((r) => {
        if (!r.ok) {
          return Promise.reject(new Error(`HTTP ${r.status}`));
        }
        return r.json();
      }),
  }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknown(Schema.Array(CommunityTournamentSchema))(raw).pipe(
        Effect.mapError(
          (e) =>
            new LimitlessApiError({
              message: `Schema decode error: ${String(e)}`,
              statusCode: 0,
            }),
        ),
      ),
    ),
    Effect.map((tournaments) =>
      tournaments
        .filter((t) => t.players >= minPlayers)
        .sort((a, b) => b.players - a.players)
        .slice(0, maxResults)
        .map((t) => ({
          category: "tournament-results" as const,
          publishedAt: t.date.split("T")[0] ?? t.date,
          source: "limitless" as const,
          sourceItemId: String(t.id),
          summary: `${t.players} players • Community event • ${t.format ?? "Standard"} format`,
          title: t.name,
          url: `${COMMUNITY_BASE}/tournaments/${t.id}`,
        })),
    ),
  );
};

// --- Internal: Parsers ---

function inferEventType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("international") || lower.includes("euic") || lower.includes("naic")) {
    return "International Championship";
  }
  if (lower.includes("regional")) return "Regional Championship";
  if (lower.includes("special")) return "Special Event";
  if (lower.includes("worlds") || lower.includes("world")) return "World Championship";
  if (lower.includes("champions league")) return "Champions League";
  if (lower.includes("league")) return "League Event";
  return "Championship Event";
}

function parseOfficialTournaments(
  html: string,
  maxResults: number,
): Effect.Effect<EnrichedNewsletterItem[], LimitlessParseError> {
  return Effect.try({
    catch: (e) =>
      new LimitlessParseError({
        message: `Failed to parse official results: ${String(e)}`,
      }),
    try: () => {
      const $ = cheerio.load(html);
      const items: EnrichedNewsletterItem[] = [];

      $("tr[data-date][data-name]").each((_, row) => {
        if (items.length >= maxResults) return;

        const $row = $(row);
        const name = $row.attr("data-name") ?? "";
        const date = $row.attr("data-date") ?? "";
        const players = $row.attr("data-players") ?? "";
        const winner = $row.attr("data-winner") ?? "";
        const country = $row.attr("data-country") ?? "";

        if (!name) return;

        // Extract tournament ID from the link in the row
        const link = $row.find('a[href^="/tournaments/"]').attr("href") ?? "";
        const idMatch = /\/tournaments\/(\d+)/.exec(link);
        const tournamentId = idMatch?.[1] ?? "";
        const url = tournamentId
          ? `${OFFICIAL_BASE}/tournaments/${tournamentId}`
          : `${OFFICIAL_BASE}/tournaments`;

        // Winner format is "CC-Name" where CC is country code
        const winnerName = winner.includes("-")
          ? winner.split("-").slice(1).join("-")
          : winner;

        const eventType = inferEventType(name);
        const parts = [`Official ${eventType}`];
        if (players) parts.push(`${players} players`);
        if (country) parts.push(country);
        if (winnerName) parts.push(`Won by ${winnerName}`);

        items.push({
          category: "tournament-results",
          publishedAt: date,
          source: "limitless",
          sourceItemId: tournamentId || name.toLowerCase().replace(/\s+/g, "-"),
          summary: parts.join(" • "),
          title: name,
          url,
        });
      });

      return items;
    },
  });
}

function parseTopCut(
  html: string,
  topN: number,
): Effect.Effect<{ name: string; placement: number }[], LimitlessParseError> {
  return Effect.try({
    catch: (e) =>
      new LimitlessParseError({
        message: `Failed to parse top cut: ${String(e)}`,
      }),
    try: () => {
      const $ = cheerio.load(html);
      const results: { name: string; placement: number }[] = [];

      $("table tr").each((_, row) => {
        if (results.length >= topN) return;

        const cells = $(row).find("td");
        if (cells.length < 2) return;

        const placement = parseInt($(cells[0]).text().trim(), 10);
        const name = $(cells[1]).text().trim();

        if (!isNaN(placement) && name) {
          results.push({ name, placement });
        }
      });

      return results;
    },
  });
}
