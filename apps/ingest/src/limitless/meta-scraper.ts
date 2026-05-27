/**
 * Limitless TCG metagame scraper — parses the /decks page for archetype rankings.
 *
 * Fetches server-rendered HTML from limitlesstcg.com/decks and extracts the
 * meta share table. No browser needed — the table is in the initial HTML response.
 */
import { Effect, Schema } from "effect";

// --- Types ---

export interface MetaDeck {
  readonly deckId: string;
  readonly name: string;
  readonly points: number;
  readonly pokemonIcons: string[];
  readonly rank: number;
  readonly sharePct: number;
}

// --- Errors ---

export class LimitlessMetaFetchError extends Schema.TaggedError<LimitlessMetaFetchError>()(
  "LimitlessMetaFetchError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class LimitlessMetaParseError extends Schema.TaggedError<LimitlessMetaParseError>()(
  "LimitlessMetaParseError",
  { message: Schema.String },
) {}

// --- Constants ---

const BASE_URL = "https://limitlesstcg.com/decks";
const USER_AGENT = "PokeDojo/1.0 (ingest; github.com/cdierkens/pokedojo)";
const DEFAULT_FORMAT = "TEF-POR";

// --- Public API ---

export interface FetchMetaOptions {
  readonly format?: string;
  readonly timeoutMs?: number;
}

/**
 * Fetch the Limitless meta snapshot page and parse the archetype table.
 */
export const fetchMetaSnapshot = (
  options?: FetchMetaOptions,
): Effect.Effect<readonly MetaDeck[], LimitlessMetaFetchError | LimitlessMetaParseError> => {
  const format = options?.format ?? DEFAULT_FORMAT;
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const url = `${BASE_URL}?format=${encodeURIComponent(format)}`;

  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (err) =>
        new LimitlessMetaFetchError({
          message: `Failed to fetch ${url}: ${err instanceof Error ? err.message : String(err)}`,
          statusCode: 0,
        }),
      try: () =>
        fetch(url, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        }),
    });

    if (!response.ok) {
      return yield* Effect.fail(
        new LimitlessMetaFetchError({
          message: `HTTP ${response.status} from ${url}`,
          statusCode: response.status,
        }),
      );
    }

    const html = yield* Effect.tryPromise({
      catch: (err) =>
        new LimitlessMetaFetchError({
          message: `Failed to read response body: ${err instanceof Error ? err.message : String(err)}`,
          statusCode: response.status,
        }),
      try: () => response.text(),
    });

    return parseMetaTable(html);
  });
};

/**
 * Parse the HTML meta table into structured MetaDeck objects.
 * Pure function — no side effects.
 */
export function parseMetaTable(html: string): readonly MetaDeck[] {
  // Find the data table
  const tableMatch = html.match(/<table[^>]*class="[^"]*data-table[^"]*"[^>]*>([\s\S]*?)<\/table>/);
  if (!tableMatch) return [];

  const tableHtml = tableMatch[1];
  const rows = tableHtml.match(/<tr>[\s\S]*?<\/tr>/g);
  if (!rows) return [];

  const decks: MetaDeck[] = [];

  for (const row of rows) {
    // Skip header row (contains <th>)
    if (row.includes("<th>")) continue;

    // Extract cells
    const cells = row.match(/<td>[\s\S]*?<\/td>/g);
    if (!cells || cells.length < 5) continue;

    // Cell 0: rank number
    const rankMatch = cells[0].match(/>(\d+)<\/td>/);
    const rank = rankMatch ? parseInt(rankMatch[1], 10) : 0;

    // Cell 1: pokemon icons
    const iconRegex = /alt="([^"]+)"/g;
    const pokemonIcons: string[] = [];
    let iconMatch: RegExpExecArray | null;
    while ((iconMatch = iconRegex.exec(cells[1])) !== null) {
      pokemonIcons.push(iconMatch[1]);
    }

    // Cell 2: deck name + link
    const linkMatch = cells[2].match(/href="\/decks\/(\d+)"/);
    const deckId = linkMatch ? linkMatch[1] : "";
    // Get deck name — strip HTML tags and annotation spans
    const nameHtml = cells[2].match(/<a[^>]*>([\s\S]*?)<\/a>/);
    const rawName = nameHtml ? nameHtml[1] : "";
    const name = rawName
      .replace(/<span[^>]*>([^<]*)<\/span>/g, "$1")
      .replace(/<[^>]+>/g, "")
      .trim();

    // Cell 3: points
    const pointsMatch = cells[3].match(/>(\d+)<\/td>/);
    const points = pointsMatch ? parseInt(pointsMatch[1], 10) : 0;

    // Cell 4: share percentage
    const shareMatch = cells[4].match(/([\d.]+)%/);
    const sharePct = shareMatch ? parseFloat(shareMatch[1]) : 0;

    if (deckId && name) {
      decks.push({ deckId, name, points, pokemonIcons, rank, sharePct });
    }
  }

  return decks;
}
