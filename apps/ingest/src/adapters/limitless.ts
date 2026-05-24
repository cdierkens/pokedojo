/**
 * Limitless TCG adapter — fetches recent tournament results from the
 * play.limitlesstcg.com public API. No authentication or browser context required.
 */
import { Effect, Schema } from "effect";

import { NewsletterItemSchema } from "./newsletter-item.js";

// --- API Response Schemas ---

const LimitlessTournamentSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  game: Schema.String,
  format: Schema.NullOr(Schema.String),
  date: Schema.String,
  players: Schema.Number,
  organizerId: Schema.Number,
});

type LimitlessTournament = typeof LimitlessTournamentSchema.Type;

const LimitlessStandingSchema = Schema.Struct({
  name: Schema.String,
  country: Schema.optional(Schema.String),
  decklist: Schema.optional(Schema.Unknown),
});

// --- Error types ---

export class LimitlessApiError extends Schema.TaggedError<LimitlessApiError>()(
  "LimitlessApiError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

// --- Constants ---

const BASE_URL = "https://play.limitlesstcg.com";
const API_URL = `${BASE_URL}/api`;

/**
 * Minimum players to be considered "high-profile" — filters out tiny locals.
 * Community online events with 150+ are generally well-known series.
 */
const DEFAULT_MIN_PLAYERS = 150;

/**
 * Known recurring high-quality competitive series (organizer-run but large).
 * These get included even if slightly below the player threshold.
 */
const NOTABLE_SERIES_KEYWORDS = [
  "regional",
  "international",
  "worlds",
  "league cup",
  "special event",
  "moujii",
  "sunny's weekly",
  "tournament of doom",
  "trainers travel",
  "last prize",
  "rare candy club",
] as const;

// --- Helpers ---

const fetchJson = <A>(
  url: string,
  schema: Schema.Schema<A>,
): Effect.Effect<A, LimitlessApiError> =>
  Effect.tryPromise({
    try: () => fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }),
    catch: (e) =>
      new LimitlessApiError({
        message: `Failed to fetch ${url}: ${String(e)}`,
        statusCode: 0,
      }),
  }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknown(schema)(raw).pipe(
        Effect.mapError(
          (e) =>
            new LimitlessApiError({
              message: `Schema decode error: ${String(e)}`,
              statusCode: 0,
            }),
        ),
      ),
    ),
  );

// --- Public API ---

/**
 * Fetch recent high-profile PTCG tournaments.
 *
 * "High-profile" means either:
 * - 150+ players (large community events), OR
 * - Matches a known notable series keyword (regardless of size)
 *
 * Returns at most `maxResults` NewsletterItems sorted by player count.
 */
export const scrapeRecentTournaments = (options?: {
  minPlayers?: number;
  maxResults?: number;
  format?: string;
}): Effect.Effect<
  Array<typeof NewsletterItemSchema.Type>,
  LimitlessApiError
> => {
  const minPlayers = options?.minPlayers ?? DEFAULT_MIN_PLAYERS;
  const maxResults = options?.maxResults ?? 10;
  const format = options?.format ?? "STANDARD";

  const url = `${API_URL}/tournaments?game=PTCG&format=${format}&limit=200`;

  return fetchJson(url, Schema.Array(LimitlessTournamentSchema)).pipe(
    Effect.map((tournaments) =>
      tournaments
        .filter((t) => isHighProfile(t, minPlayers))
        .sort((a, b) => b.players - a.players)
        .slice(0, maxResults)
        .map(tournamentToNewsletterItem),
    ),
  );
};

/**
 * Fetch standings (top cut) for a specific tournament.
 * Returns the winner's name and deck info for newsletter summaries.
 */
export const fetchTournamentStandings = (
  tournamentId: string,
  topN = 8,
): Effect.Effect<
  Array<{ name: string; country: string | undefined }>,
  LimitlessApiError
> =>
  fetchJson(
    `${API_URL}/tournaments/${tournamentId}/standings`,
    Schema.Array(LimitlessStandingSchema),
  ).pipe(
    Effect.map((standings) =>
      standings.slice(0, topN).map((s) => ({
        name: s.name,
        country: s.country,
      })),
    ),
  );

// --- Internal ---

function isHighProfile(t: LimitlessTournament, minPlayers: number): boolean {
  if (t.players >= minPlayers) return true;

  const nameLower = t.name.toLowerCase();
  return NOTABLE_SERIES_KEYWORDS.some((kw) => nameLower.includes(kw));
}

function tournamentToNewsletterItem(
  t: LimitlessTournament,
): typeof NewsletterItemSchema.Type {
  const tournamentUrl = `${BASE_URL}/tournaments/${t.id}`;
  const dateStr = t.date.split("T")[0] ?? t.date;

  return {
    source: "limitless",
    category: "tournament-results",
    title: t.name,
    url: tournamentUrl,
    publishedAt: dateStr,
    summary: `${t.players} players • ${t.format ?? "Unknown"} format`,
  };
}
