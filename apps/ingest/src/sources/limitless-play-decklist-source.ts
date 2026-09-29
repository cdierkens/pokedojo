import type { IngestRun, WorkUnit } from "@pokedojo/ingest-framework";
import type { WatermarkContext, WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Duration, Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";
import { parsePlayDecklist } from "./limitless-play/parse-decklist.js";
import { buildCompletedTournamentsUrl, parseCompletedTournamentListing, PLAY_BASE } from "./limitless-play/parse-listing.js";
import { parseMetagameNames, parseStandings } from "./limitless-play/parse-standings.js";

export const LIMITLESS_PLAY_USER_AGENT = "PokeDojoBot/1.0 (+https://pokedojo.pro)";
const STANDARD_DECK_SIZE = 60;

interface CompletedTournamentWatermarkEntry {
  readonly date: string;
  readonly id: string;
}

interface LimitlessPlayDecklistParams {
  readonly delayMs?: number;
  readonly force?: boolean;
  readonly maxPages?: number;
  readonly maxTournaments?: number;
  readonly minPlayers?: number;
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

export const makeLimitlessPlayDecklistSource = (deps: {
  readonly bqIngest: Pick<BigQueryIngest, "mergeItems">;
}) => {
  const source = createWatermarkedSource<unknown>({
    discoverItems: (ctx: WatermarkedDiscoverContext<unknown>) =>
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
              if (row.playerCount < params.minPlayers) continue;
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
          // Small events have no metagame page (404); fall back to title-cased slugs.
          const metagameHtml = yield* fetchText(`${PLAY_BASE}/tournament/${tournament.hexId}/metagame`, "metagame").pipe(
            Effect.catchAll((error) =>
              Effect.logWarning(`No metagame page for ${tournament.hexId}: ${error.message}`).pipe(Effect.as("")),
            ),
          );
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
      work: (unit: WorkUnit, ctx: WorkContext) =>
        Effect.gen(function* () {
          const metadata = readMetadata(unit);
          const sourceUrl = `${PLAY_BASE}${metadata.decklist_path}`;
          const html = yield* fetchText(sourceUrl, "decklist").pipe(
            Effect.mapError((cause) => new WorkError(`Failed to fetch decklist ${unit.id}: ${cause.message}`, cause)),
          );
          const parsed = parsePlayDecklist(html);
          const totalCards = parsed.cards.reduce((sum, card) => sum + card.count, 0);
          // Standard lists are exactly 60; anything else means the markup changed or the parse is partial.
          if (totalCards !== STANDARD_DECK_SIZE) {
            return yield* Effect.fail(
              new WorkError(`Decklist ${unit.id}: expected ${String(STANDARD_DECK_SIZE)} cards, parsed ${String(totalCards)}`),
            );
          }
          const deckData: Record<string, unknown> = {
            ...metadata,
            cards: parsed.cards,
            source_url: sourceUrl,
            total_cards: totalCards,
            variant_id: null,
            variant_name: metadata.archetype,
          };
          const row: RawItemRow = {
            category: "meta-analysis",
            content_hash: stableContentHash(deckData),
            content_type: "deck_list",
            ingested_at: new Date().toISOString(),
            metadata: deckData,
            published_at: new Date(metadata.tournament_date).toISOString(),
            row_id: `limitless:play:${unit.id}:${ctx.runId}`,
            run_id: ctx.runId,
            source: "limitless",
            source_item_id: unit.id,
            tags: [metadata.archetype_slug],
            title: `${metadata.archetype} by ${metadata.player} (${String(metadata.placement)} - ${metadata.tournament_name})`,
          };
          const result = yield* deps.bqIngest.mergeItems([row], ["source_item_id", "source", "content_type"]).pipe(
            Effect.mapError((cause) => new WorkError(`BigQuery merge failed: ${cause.message}`, cause)),
          );
          return { rowsWritten: result.mergedCount };
        }),
  });

  return {
      ...source,
      computeWatermark: (ctx: WatermarkContext) => Effect.succeed(computeCompletedTournamentWatermark(ctx.run, ctx.succeededIds)),
  };
};

function computeCompletedTournamentWatermark(run: IngestRun, succeededIds: readonly string[]): Record<string, unknown> {
  const now = run.completedAt ?? new Date();
  const cutoff = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const previous = (readWatermark(run).completedTournamentIds ?? []).filter((entry) => entry.date >= cutoff);
  const byId = new Map(previous.map((entry) => [entry.id, entry]));
  const today = now.toISOString().slice(0, 10);
  // A tournament is complete only when every list discovered for it succeeded;
  // otherwise it stays undiscovered so failed lists are retried next run.
  const discovered = readDiscoveredIds(run);
  const succeeded = new Set(succeededIds);
  const incomplete = new Set(
    discovered.filter((unitId) => !succeeded.has(unitId)).map(tournamentIdOf),
  );
  const candidates = discovered.length > 0 ? discovered : succeededIds;
  for (const unitId of candidates) {
    const id = tournamentIdOf(unitId);
    if (id !== "" && !incomplete.has(id)) byId.set(id, { date: today, id });
  }
  return { completedTournamentIds: [...byId.values()], syncedAt: new Date().toISOString() };
}

function fallbackMetadata(unitId: string): PlayDecklistMetadata {
  const tournamentId = unitId.split(":")[0];
  return {
    archetype: "Unknown",
    archetype_slug: "unknown",
    country: "",
    decklist_path: "",
    event_tier: "online",
    organizer: "",
    placement: 0,
    platform: "online",
    player: "Unknown",
    player_count: 0,
    player_slug: "",
    tournament_date: new Date().toISOString().slice(0, 10),
    tournament_id: tournamentId,
    tournament_name: "Unknown",
    tournament_url: `${PLAY_BASE}/tournament/${tournamentId}`,
  };
}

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

function normalizeParams(params: unknown): Required<LimitlessPlayDecklistParams> {
  if (params == null || typeof params !== "object") {
    return {
      delayMs: 250,
      force: false,
      maxPages: 20,
      maxTournaments: 400,
      minPlayers: 100,
    };
  }

  const delayMs = "delayMs" in params && typeof params.delayMs === "number" ? params.delayMs : 250;
  const force = "force" in params && params.force === true;
  const maxPages = "maxPages" in params && typeof params.maxPages === "number" ? params.maxPages : 20;
  const maxTournaments = "maxTournaments" in params && typeof params.maxTournaments === "number" ? params.maxTournaments : 400;
  const minPlayers = "minPlayers" in params && typeof params.minPlayers === "number" ? params.minPlayers : 100;

  return {
    delayMs,
    force,
    maxPages,
    maxTournaments,
    minPlayers,
  };
}

function readCompletedTournamentIds(run: IngestRun | null): ReadonlySet<string> {
  const watermark = readWatermark(run);
  return new Set((watermark.completedTournamentIds ?? []).map((entry) => entry.id));
}

function readDiscoveredIds(run: IngestRun): readonly string[] {
  const raw = run.metadata?.discoveredIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === "string");
}

function readMetadata(unit: WorkUnit): PlayDecklistMetadata {
  const meta = unit.metadata;
  if (meta == null) return fallbackMetadata(unit.id);
  return {
    archetype: typeof meta.archetype === "string" ? meta.archetype : "Unknown",
    archetype_slug: typeof meta.archetype_slug === "string" ? meta.archetype_slug : "unknown",
    country: typeof meta.country === "string" ? meta.country : "",
    decklist_path: typeof meta.decklist_path === "string" ? meta.decklist_path : "",
    event_tier: meta.event_tier === "irl" ? "irl" : "online",
    organizer: typeof meta.organizer === "string" ? meta.organizer : "",
    placement: typeof meta.placement === "number" ? meta.placement : 0,
    platform: "online",
    player: typeof meta.player === "string" ? meta.player : "Unknown",
    player_count: typeof meta.player_count === "number" ? meta.player_count : 0,
    player_slug: typeof meta.player_slug === "string" ? meta.player_slug : "",
    tournament_date: typeof meta.tournament_date === "string" ? meta.tournament_date : new Date().toISOString().slice(0, 10),
    tournament_id: typeof meta.tournament_id === "string" ? meta.tournament_id : unit.id.split(":")[0],
    tournament_name: typeof meta.tournament_name === "string" ? meta.tournament_name : "Unknown",
    tournament_url: typeof meta.tournament_url === "string" ? meta.tournament_url : `${PLAY_BASE}/tournament/${unit.id.split(":")[0]}`,
  };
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

function tournamentIdOf(unitId: string): string {
  return unitId.split(":")[0] ?? "";
}
