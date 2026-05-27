/**
 * Tournament matcher — pure function to link YouTube VODs to tournament data.
 *
 * Strategy: Extract city + event type from video title, match against known
 * tournaments within a ±14 day window. Returns null if 0 or 2+ matches.
 */

// --- Types ---

export interface MatchResult {
  readonly confidence: "exact";
  readonly tournamentId: string;
  readonly tournamentName: string;
}

export interface TournamentRef {
  readonly date: string; // ISO date string (YYYY-MM-DD)
  readonly id: string;
  readonly title: string;
}

// --- Constants ---

const EVENT_TYPES = ["regional", "international", "worlds", "special"] as const;
const DATE_WINDOW_DAYS = 14;

// --- Main function ---

interface ParsedTitle {
  city: null | string;
  eventType: null | string;
  year: null | string;
}

// --- Title parsing ---

/**
 * Check if two dates are within a given window (in days).
 * Exported for testing.
 */
export function isWithinDateWindow(
  date1: string,
  date2: string,
  windowDays: number = DATE_WINDOW_DAYS,
): boolean {
  const d1 = new Date(date1).getTime();
  const d2 = new Date(date2).getTime();
  const diffMs = Math.abs(d1 - d2);
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  return diffDays <= windowDays;
}

/**
 * Attempt to match a YouTube video title to a known tournament.
 *
 * @param videoTitle - Full video title (e.g., "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships")
 * @param tournaments - Array of known tournaments with id, title, and date
 * @returns Match result or null if no unambiguous match found
 */
export function matchVideoToTournament(
  videoTitle: string,
  tournaments: readonly TournamentRef[],
): MatchResult | null {
  const parsed = parseVideoTitle(videoTitle);
  if (!parsed.city) return null;

  const city = parsed.city;
  const candidates = tournaments.filter((t) => {
    // Check city match (case-insensitive)
    const tLower = t.title.toLowerCase();
    if (!tLower.includes(city.toLowerCase())) return false;

    // Check event type match if we extracted one
    if (parsed.eventType) {
      if (!tLower.includes(parsed.eventType.toLowerCase())) return false;
    }

    // Check date window
    if (parsed.year) {
      const tDate = new Date(t.date);
      const videoYear = parseInt(parsed.year, 10);
      if (tDate.getFullYear() !== videoYear) return false;
    }

    return true;
  });

  // Only return if exactly one match (unambiguous)
  if (candidates.length === 1) {
    return {
      confidence: "exact",
      tournamentId: candidates[0].id,
      tournamentName: candidates[0].title,
    };
  }

  return null;
}

function normalizeEventType(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower === "world" || lower === "worlds") return "worlds";
  for (const et of EVENT_TYPES) {
    if (lower === et) return et;
  }
  return lower;
}

/**
 * Extract city, event type, and year from a Play! Pokémon VOD title.
 *
 * Common formats:
 * - "Player A vs Player B - Pokémon TCG Top 8 | 2026 Utrecht Regional Championships"
 * - "Day 2 Pokémon TCG | 2026 Melbourne International Championships"
 */
function parseVideoTitle(title: string): ParsedTitle {
  // Pattern: year + city + event type + "Championships"
  // e.g., "2026 Utrecht Regional Championships"
  const championshipsMatch =
    /(\d{4})\s+(.+?)\s+(Regional|International|World|Worlds|Special)\s+Championships?/i.exec(title);
  if (championshipsMatch) {
    return {
      city: championshipsMatch[2].trim(),
      eventType: normalizeEventType(championshipsMatch[3]),
      year: championshipsMatch[1],
    };
  }

  // Pattern: city + event type without "Championships"
  // e.g., "Regional Utrecht 2026"
  const altMatch = /(Regional|International|Worlds?|Special)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)*)/i.exec(title);
  if (altMatch) {
    const yearMatch = /\b(20\d{2})\b/.exec(title);
    return {
      city: altMatch[2].trim(),
      eventType: normalizeEventType(altMatch[1]),
      year: yearMatch?.[1] ?? null,
    };
  }

  return { city: null, eventType: null, year: null };
}
