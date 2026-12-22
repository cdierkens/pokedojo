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
import { dedupeBy } from "./dedupe-by.js";
import { parsePlayDecklist } from "./limitless-play/parse-decklist.js";
import { buildCompletedTournamentsUrl, parseCompletedTournamentListing, PLAY_BASE } from "./limitless-play/parse-listing.js";
import { parseMetagameNames, parseStandings } from "./limitless-play/parse-standings.js";

export const LIMITLESS_PLAY_USER_AGENT = "PokeDojoBot/1.0 (+https://pokedojo.pro)";
const STANDARD_DECK_SIZE = 60;
/** Concurrent decklist fetches within one tournament unit. */
const DECKLIST_FETCH_CONCURRENCY = 20;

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

/**
 * One work unit per tournament. Discovery already scrapes standings
 * tournament-by-tournament, so the whole tournament's decklists travel together
 * and are written in a single batched append.
 */
interface PlayTournamentMetadata extends Record<string, unknown> {
  readonly date: string;
  readonly event_tier: "irl" | "online";
  readonly hex_id: string;
  readonly name: string;
  readonly organizer: string;
  readonly player_count: number;
  readonly players: readonly TournamentPlayer[];
}

interface TournamentPlayer extends Record<string, unknown> {
  readonly archetype: string;
  readonly archetype_slug: string;
  readonly country: string;
  readonly decklist_path: string;
  readonly placing: number;
  readonly player: string;
  readonly player_slug: string;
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
  readonly bqIngest: Pick<BigQueryIngest, "appendItems">;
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
          if (standings.length === 0) continue;

          // One work unit per TOURNAMENT, not per decklist. Each unit fans out its
          // own decklists and writes them in a single batched append. Emitting one
          // unit per decklist instead meant one write per row.
          units.push({
            id: tournament.hexId,
            metadata: {
              date: tournament.date,
              event_tier: tournament.eventTier,
              hex_id: tournament.hexId,
              name: tournament.name,
              organizer: tournament.organizer,
              player_count: tournament.playerCount,
              players: dedupeBy(
                standings.map((row) => ({
                archetype: metagameNames.get(row.archetypeSlug) ?? titleCaseSlug(row.archetypeSlug),
                archetype_slug: row.archetypeSlug,
                country: row.country,
                decklist_path: row.decklistPath,
                placing: row.placing,
                player: row.player,
                  player_slug: row.playerSlug,
                })),
                (player) => player.player_slug,
              ),
            } satisfies PlayTournamentMetadata,
          });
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
          const tournament = readTournamentMetadata(unit);
          const tournamentUrl = `${PLAY_BASE}/tournament/${tournament.hex_id}`;

          // Fetch every decklist in this tournament concurrently, then write them
          // all in ONE batched append. Concurrency keeps a large tournament well
          // inside the Cloud Run request timeout.
          const outcomes = yield* Effect.all(
            tournament.players.map((player) =>
              fetchText(`${PLAY_BASE}${player.decklist_path}`, "decklist").pipe(
                Effect.either,
                Effect.map((result) =>
                  result._tag === "Right"
                    ? { html: result.right, player }
                    : { error: `Failed to fetch decklist for ${player.player_slug}: ${result.left.message}`, player },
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
            const parsed = parsePlayDecklist(html);
            const totalCards = parsed.cards.reduce((sum, card) => sum + card.count, 0);
            // Standard lists are exactly 60; anything else means the markup
            // changed or the parse is partial. Skip the bad list rather than
            // failing the unit — one malformed deck must not discard the
            // hundreds of good lists batched alongside it.
            if (totalCards !== STANDARD_DECK_SIZE) {
              yield* Effect.logWarning(
                `Decklist ${tournament.hex_id}/${player.player_slug}: expected ${String(STANDARD_DECK_SIZE)} cards, parsed ${String(totalCards)}`,
              );
              continue;
            }
            const deckData: Record<string, unknown> = {
              archetype: player.archetype,
              archetype_slug: player.archetype_slug,
              cards: parsed.cards,
              country: player.country,
              decklist_path: player.decklist_path,
              event_tier: tournament.event_tier,
              organizer: tournament.organizer,
              placement: player.placing,
              platform: "online",
              player: player.player,
              player_count: tournament.player_count,
              player_slug: player.player_slug,
              source_url: `${PLAY_BASE}${player.decklist_path}`,
              total_cards: totalCards,
              tournament_date: tournament.date,
              tournament_id: tournament.hex_id,
              tournament_name: tournament.name,
              tournament_url: tournamentUrl,
              variant_id: null,
              variant_name: player.archetype,
            };
            rows.push({
              category: "meta-analysis",
              content_hash: stableContentHash(deckData),
              content_type: "deck_list",
              ingested_at: new Date().toISOString(),
              metadata: deckData,
              published_at: new Date(tournament.date).toISOString(),
              // Identity must stay stable across runs — run-scoped row_id defeats
              // de-duplication entirely (ADR 0010, rule 2).
              row_id: `limitless:play:${tournament.hex_id}:${player.player_slug}`,
              run_id: ctx.runId,
              source: "limitless",
              source_item_id: `${tournament.hex_id}:${player.player_slug}`,
              tags: [player.archetype_slug],
              title: `${player.archetype} by ${player.player} (${String(player.placing)} - ${tournament.name})`,
            });
          }

          if (rows.length > 0) {
            yield* deps.bqIngest
              .appendItems(rows)
              .pipe(Effect.mapError((cause) => new WorkError(`BigQuery merge failed: ${cause.message}`, cause)));
          }

          // Any fetch failure fails the unit so the tournament is retried. Rows
          // already appended are superseded on read, so the retry is safe.
          if (failures.length > 0) {
            return yield* Effect.fail(
              new WorkError(
                `Tournament ${tournament.hex_id}: ${String(failures.length)}/${String(tournament.players.length)} decklist fetches failed (${failures
                  .map((f) => ("error" in f ? f.error : ""))
                  .slice(0, 3)
                  .join("; ")})`,
              ),
            );
          }

          return { rowsWritten: rows.length };
        }),
  });

  return {
      ...source,
      computeWatermark: (ctx: WatermarkContext) => Effect.succeed(computeCompletedTournamentWatermark(ctx.run, ctx.succeededIds, ctx.previousWatermark)),
  };
};

function computeCompletedTournamentWatermark(
  run: IngestRun,
  succeededIds: readonly string[],
  previousWatermark: Record<string, unknown> | undefined
): Record<string, unknown> {
  const now = run.completedAt ?? new Date();
  const cutoff = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const previous = (readWatermarkValue(previousWatermark).completedTournamentIds ?? []).filter((entry) => entry.date >= cutoff);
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

function isTournamentPlayer(value: unknown): value is TournamentPlayer {
  if (value == null || typeof value !== "object") return false;
  const record: Record<string, unknown> = { ...value };
  return (
    typeof record.decklist_path === "string" &&
    typeof record.player_slug === "string" &&
    typeof record.archetype_slug === "string"
  );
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

function readTournamentMetadata(unit: WorkUnit): PlayTournamentMetadata {
  const raw = unit.metadata;
  if (raw != null && typeof raw === "object") {
    const record: Record<string, unknown> = { ...raw };
    const players = record.players;
    if (Array.isArray(players)) {
      const parsedPlayers = players.filter(isTournamentPlayer);
      if (parsedPlayers.length > 0) {
        return {
          date: typeof record.date === "string" ? record.date : new Date().toISOString().slice(0, 10),
          event_tier: record.event_tier === "irl" ? "irl" : "online",
          hex_id: typeof record.hex_id === "string" ? record.hex_id : unit.id,
          name: typeof record.name === "string" ? record.name : "Unknown",
          organizer: typeof record.organizer === "string" ? record.organizer : "",
          player_count: typeof record.player_count === "number" ? record.player_count : parsedPlayers.length,
          players: parsedPlayers,
        };
      }
    }
  }
  return {
    date: new Date().toISOString().slice(0, 10),
    event_tier: "online",
    hex_id: unit.id,
    name: "Unknown",
    organizer: "",
    player_count: 0,
    players: [],
  };
}


function readWatermark(run: IngestRun | null): LimitlessPlayWatermark {
  return readWatermarkValue(run?.watermark);
}

function readWatermarkValue(watermark: Record<string, unknown> | undefined): LimitlessPlayWatermark {
  if (watermark == null) return {};
  const raw = watermark.completedTournamentIds;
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
