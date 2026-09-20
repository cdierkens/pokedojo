import type { IngestRun, WorkUnit } from "@pokedojo/ingest-framework";
import type { WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Duration, Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { buildCompletedTournamentsUrl, parseCompletedTournamentListing, PLAY_BASE } from "./limitless-play/parse-listing.js";
import { parseMetagameNames, parseStandings } from "./limitless-play/parse-standings.js";

export const LIMITLESS_PLAY_USER_AGENT = "PokeDojoBot/1.0 (+https://pokedojo.pro)";

interface CompletedTournamentWatermarkEntry {
  readonly date: string;
  readonly id: string;
}

interface LimitlessPlayDecklistParams {
  readonly delayMs?: number;
  readonly force?: boolean;
  readonly maxPages?: number;
  readonly maxTournaments?: number;
}

interface LimitlessPlayWatermark {
  readonly completedTournamentIds?: readonly CompletedTournamentWatermarkEntry[];
  readonly syncedAt?: string;
}

interface PlayDecklistMetadata extends Record<string, unknown> {
  readonly archetype: string;
  readonly archetype_slug: string;
  readonly country: string;
  readonly decklist_path: string;
  readonly event_tier: "irl" | "online";
  readonly organizer: string;
  readonly placement: number;
  readonly platform: "online";
  readonly player: string;
  readonly player_count: number;
  readonly player_slug: string;
  readonly tournament_date: string;
  readonly tournament_id: string;
  readonly tournament_name: string;
  readonly tournament_url: string;
}

interface TournamentWithTier {
  readonly date: string;
  readonly eventTier: "irl" | "online";
  readonly hexId: string;
  readonly name: string;
  readonly organizer: string;
  readonly playerCount: number;
  readonly standingsPath: string;
}

export const makeLimitlessPlayDecklistSource = (_deps: {
  readonly bqIngest: Pick<BigQueryIngest, "mergeItems">;
}) => {
  const source = createWatermarkedSource<LimitlessPlayDecklistParams>({
    discoverItems: (ctx: WatermarkedDiscoverContext<LimitlessPlayDecklistParams>) =>
      Effect.gen(function* () {
        const params = normalizeParams(ctx.params);
        const previousIds = readCompletedTournamentIds(ctx.lastRun);
        const tournaments: TournamentWithTier[] = [];

        for (const type of ["irl", "online"] as const) {
          for (let page = 1; page <= params.maxPages; page += 1) {
            const html = yield* fetchText(buildCompletedTournamentsUrl({ page, type }), "listing");
            const pageRows = parseCompletedTournamentListing(html);
            if (pageRows.length === 0) break;
            for (const row of pageRows) {
              if (!params.force && previousIds.has(row.hexId)) continue;
              tournaments.push({ ...row, eventTier: type });
              if (tournaments.length >= params.maxTournaments) break;
            }
            if (tournaments.length >= params.maxTournaments) break;
          }
          if (tournaments.length >= params.maxTournaments) break;
        }

        const units: WorkUnit[] = [];
        for (const tournament of tournaments) {
          if (params.delayMs > 0) yield* Effect.sleep(Duration.millis(params.delayMs));
          const metagameHtml = yield* fetchText(`${PLAY_BASE}/tournament/${tournament.hexId}/metagame`, "metagame");
          const metagameNames = parseMetagameNames(metagameHtml);
          if (params.delayMs > 0) yield* Effect.sleep(Duration.millis(params.delayMs));
          const standingsHtml = yield* fetchText(`${PLAY_BASE}${tournament.standingsPath}`, "standings");
          const standings = parseStandings(standingsHtml);

          for (const row of standings) {
            const archetype = metagameNames.get(row.archetypeSlug) ?? titleCaseSlug(row.archetypeSlug);
            const metadata: PlayDecklistMetadata = {
              archetype,
              archetype_slug: row.archetypeSlug,
              country: row.country,
              decklist_path: row.decklistPath,
              event_tier: tournament.eventTier,
              organizer: tournament.organizer,
              placement: row.placing,
              platform: "online",
              player: row.player,
              player_count: tournament.playerCount,
              player_slug: row.playerSlug,
              tournament_date: tournament.date,
              tournament_id: tournament.hexId,
              tournament_name: tournament.name,
              tournament_url: `${PLAY_BASE}/tournament/${tournament.hexId}`,
            };
            units.push({ id: `${tournament.hexId}:${row.playerSlug}`, metadata });
          }
        }

        return units;
      }).pipe(
        Effect.mapError((cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover Limitless Play decklists: ${String(cause)}`,
            source: "limitless-play-decklists",
          }),
        ),
      ),
    displayName: "Limitless Play",
    name: "limitless-play-decklists",
    work: (_unit: WorkUnit, _ctx: WorkContext) => Effect.fail(new WorkError("work not implemented")),
  });

  return {
    ...source,
    computeWatermark: () => Effect.succeed({ completedTournamentIds: [], syncedAt: new Date().toISOString() }),
  };
};

function fetchText(url: string, label: string): Effect.Effect<string, Error> {
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to fetch ${label} ${url}: ${String(cause)}`),
      try: () => fetch(url, { headers: { "User-Agent": LIMITLESS_PLAY_USER_AGENT } }),
    });
    if (!res.ok) return yield* Effect.fail(new Error(`HTTP ${String(res.status)} fetching ${label} ${url}`));
    return yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to read ${label} ${url}: ${String(cause)}`),
      try: () => res.text(),
    });
  });
}

function normalizeParams(params: LimitlessPlayDecklistParams): Required<LimitlessPlayDecklistParams> {
  return {
    delayMs: typeof params.delayMs === "number" ? params.delayMs : 250,
    force: params.force === true,
    maxPages: typeof params.maxPages === "number" ? params.maxPages : 20,
    maxTournaments: typeof params.maxTournaments === "number" ? params.maxTournaments : 400,
  };
}

function readCompletedTournamentIds(run: IngestRun | null): ReadonlySet<string> {
  const watermark = readWatermark(run);
  return new Set((watermark.completedTournamentIds ?? []).map((entry) => entry.id));
}

function readWatermark(run: IngestRun | null): LimitlessPlayWatermark {
  if (run?.watermark == null) return {};
  const raw = run.watermark.completedTournamentIds;
  if (!Array.isArray(raw)) return {};
  return {
    completedTournamentIds: raw.flatMap((entry): CompletedTournamentWatermarkEntry[] => {
      if (entry != null && typeof entry === "object" && "date" in entry && "id" in entry && typeof entry.date === "string" && typeof entry.id === "string") {
        return [{ date: entry.date, id: entry.id }];
      }
      return [];
    }),
  };
}

function titleCaseSlug(slug: string): string {
  return slug
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => `${part[0].toUpperCase()}${part.slice(1)}`)
    .join(" ");
}
