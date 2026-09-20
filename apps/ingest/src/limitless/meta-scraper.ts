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
  readonly format: string;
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

const BASE_URL = "https://limitlesstcg.com/decks?variants=true&show=100";
const USER_AGENT = "PokeDojo/1.0 (ingest; github.com/cdierkens/pokedojo)";

// --- Public API ---

export interface FetchMetaOptions {
  readonly timeoutMs?: number;
}

/**
 * Fetch the Limitless meta snapshot page and parse the archetype table.
 */
export const fetchMetaSnapshot = (
  options?: FetchMetaOptions,
): Effect.Effect<{ readonly decks: readonly MetaDeck[]; readonly detectedFormat: string }, LimitlessMetaFetchError | LimitlessMetaParseError> => {
  const timeoutMs = options?.timeoutMs ?? 15_000;

  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (err) =>
        new LimitlessMetaFetchError({
          message: `Failed to fetch ${BASE_URL}: ${err instanceof Error ? err.message : String(err)}`,
          statusCode: 0,
        }),
      try: () =>
        fetch(BASE_URL, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        }),
    });

    if (!response.ok) {
      return yield* Effect.fail(
        new LimitlessMetaFetchError({
          message: `HTTP ${response.status} from ${BASE_URL}`,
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

    const detectedFormat = parseFormatFromPage(html);
    const decks = parseMetaTable(html, detectedFormat);
    return { decks, detectedFormat };
  });
};

/**
 * Parse the HTML meta table into structured MetaDeck objects.
 * Pure function — no side effects.
 */
export function parseFormatFromPage(html: string): string {
  // Preferred: the active filter chip carries the format as a data attribute.
  const chip = /data-key="format"\s+data-value="([A-Z0-9]{2,3}-[A-Z0-9]+)"/.exec(html);
  if (chip) return chip[1];
  // Fallback: "Format:" label, optionally wrapped in a closing tag before the value.
  const label = /Format:\s*(?:<\/[a-z]+>)?\s*([A-Z0-9]{2,3}-[A-Z0-9]+)/.exec(html);
  return label ? label[1] : "";
}

export function parseMetaTable(html: string, format: string): readonly MetaDeck[] {
  // Find the data table
  const tableMatch = /<table[^>]*class="[^"]*data-table[^"]*"[^>]*>([\s\S]*?)<\/table>/.exec(html);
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
    const rankMatch = />(\d+)<\/td>/.exec(cells[0]);
    const rank = rankMatch ? parseInt(rankMatch[1], 10) : 0;

    // Cell 1: pokemon icons
    const iconRegex = /alt="([^"]+)"/g;
    const pokemonIcons: string[] = [];
    let iconMatch: null | RegExpExecArray;
    while ((iconMatch = iconRegex.exec(cells[1])) !== null) {
      pokemonIcons.push(iconMatch[1]);
    }

    // Cell 2: deck name + link
    const linkMatch = /href="\/decks\/(\d+)"/.exec(cells[2]);
    const deckId = linkMatch ? linkMatch[1] : "";
    // Get deck name — strip HTML tags and annotation spans
    const nameHtml = /<a[^>]*>([\s\S]*?)<\/a>/.exec(cells[2]);
    const rawName = nameHtml ? nameHtml[1] : "";
    const name = rawName
      .replace(/<span[^>]*>([^<]*)<\/span>/g, "$1")
      .replace(/<[^>]+>/g, "")
      .trim();

    // Cell 3: points
    const pointsMatch = />(\d+)<\/td>/.exec(cells[3]);
    const points = pointsMatch ? parseInt(pointsMatch[1], 10) : 0;

    // Cell 4: share percentage
    const shareMatch = /([\d.]+)%/.exec(cells[4]);
    const sharePct = shareMatch ? parseFloat(shareMatch[1]) : 0;

    if (deckId && name) {
      decks.push({ deckId, format, name, points, pokemonIcons, rank, sharePct });
    }
  }

  return decks;
}
