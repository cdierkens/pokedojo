/**
 * Limitless matchup-baseline source — scrapes per-archetype matchup tables
 * from play.limitlesstcg.com.
 *
 * Destination: BQ (source='limitless', category='meta-analysis', content_type='matchup_baseline')
 * Scheduler:   pokedojo-limitless-matchups-daily (ENABLED, daily)
 * Discovery:   reads archetype slugs from the /decks index; `params.archetypes`
 *              overrides the list for scoped backfills.
 * Work:        writes one row per archetype with its opponent matchup table.
 */
import type { DiscoverContext, Source, WatermarkContext, WorkContext } from "@pokedojo/ingest-framework/src/source.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";
import { PLAY_BASE } from "./limitless-play/parse-listing.js";

const DECK_INDEX_URL = `${PLAY_BASE}/decks`;
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT = "PokeDojo/1.0 (ingest; github.com/cdierkens/pokedojo)";
const SOURCE_NAME = "limitless-matchups";
// Limitless buckets unclassified decks under "other"; it is a catch-all page,
// not an archetype, so it must never become a raw_items identity.
const SENTINEL_ARCHETYPE_SLUGS = new Set(["other"]);
// Identity columns must stay comparable and bounded (ADR 0011). Limitless
// slugs are lowercase alphanumeric with single hyphens.
const ARCHETYPE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u;
// The index currently lists ~120 archetypes. A jump past this means the page
// shape changed (pagination, "more decks", historical sections) and one
// discovery would fan out into thousands of fetches.
const MAX_DISCOVERED_ARCHETYPES = 250;

let lastDiscoveredSlugs: readonly string[] = [];

export const makeLimitlessMatchupSource = (deps: { bqIngest: BigQueryIngest }): Source => ({
  computeWatermark: (_ctx: WatermarkContext) => Effect.succeed({}),

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      const params = readArchetypesParam(ctx.params);
      if (params._tag === "invalid") {
        return yield* Effect.fail(new DiscoverError({
          message: "limitless-matchups params.archetypes must be a non-empty array of archetype slugs",
          source: SOURCE_NAME,
        }));
      }

      const archetypes = params._tag === "ok" ? params.archetypes : yield* fetchArchetypeIndex();
      const invalidSlug = archetypes.find((slug) => !ARCHETYPE_SLUG_PATTERN.test(slug));
      if (invalidSlug !== undefined) {
        return yield* Effect.fail(new DiscoverError({
          message: `limitless-matchups rejects invalid archetype slug "${invalidSlug}"`,
          source: SOURCE_NAME,
        }));
      }

      // Params may repeat an archetype; each duplicate would become its own fetch
      // and its own duplicate row.
      const units = dedupeUnits(archetypes.map((archetype) => ({ id: archetype, metadata: { archetype } })));
      lastDiscoveredSlugs = units.map((unit) => unit.id);
      return units;
    }),

  displayName: "Limitless TCG",
  getDiscoveryMetadata: () => ({ discoveredSlugs: [...lastDiscoveredSlugs] }),
  name: SOURCE_NAME,

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const archetype = readUnitArchetype(unit.metadata) ?? unit.id;
      const url = `${PLAY_BASE}/decks/${encodeURIComponent(archetype)}/matchups`;
      const res = yield* Effect.tryPromise({
        catch: (cause) => new WorkError(`Failed to fetch matchup page ${archetype}: ${describeCause(cause)}`, cause),
        try: () => fetch(url, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }),
      });

      // An archetype can disappear between discovery and work (rotation, slug
      // rename). Treat that as a skip: a 404 per day must not flip the whole
      // run to completed_with_errors / failing.
      if (res.status === 404 || res.status === 410) {
        yield* Effect.logWarning(`Limitless matchup page for ${archetype} is gone (${res.status}); skipping`);
        return { rowsWritten: 0 };
      }

      if (!res.ok) {
        return yield* Effect.fail(new WorkError(`Limitless returned ${res.status} for matchup page ${archetype}`));
      }

      const html = yield* Effect.tryPromise({
        catch: (cause) => new WorkError(`Failed to read matchup page ${archetype}: ${describeCause(cause)}`, cause),
        try: () => res.text(),
      });

      const matchups = parseMatchupRows(html);
      const metadata = {
        archetype,
        format_window: "",
        matchups,
        source_url: url,
      };
      const hash = stableContentHash(metadata);
      const row: RawItemRow = {
        category: "meta-analysis",
        content_hash: hash,
        content_type: "matchup_baseline",
        ingested_at: new Date().toISOString(),
        metadata,
        published_at: new Date().toISOString(),
        row_id: `limitless:matchups:${archetype}`,
        run_id: ctx.runId,
        source: "limitless",
        source_item_id: `matchups:${archetype}`,
        tags: [archetype],
        title: `Matchups for ${archetype}`,
      };

      const result = yield* deps.bqIngest.appendItems([row]).pipe(
        Effect.mapError((error) => new WorkError(`BigQuery write failed: ${error.message}`, error)),
      );
      return { rowsWritten: result.appendedCount };
    }),
});

type ArchetypesParam =
  | { readonly _tag: "absent" }
  | { readonly _tag: "invalid" }
  | { readonly _tag: "ok"; readonly archetypes: readonly string[] };

export function parseMatchupRows(html: string): readonly {
  readonly match_count: number;
  readonly opponent_archetype: string;
  readonly opponent_name: string;
  readonly win_pct: number;
}[] {
  const $ = cheerio.load(html);
  const rows: {
    readonly match_count: number;
    readonly opponent_archetype: string;
    readonly opponent_name: string;
    readonly win_pct: number;
  }[] = [];

  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 3) return;
    const rowElement = $(row);
    const opponentName = rowElement.attr("data-name")?.trim() ?? $(cells[1]).text().trim() ?? $(cells[0]).text().trim();
    const winPctText = rowElement.attr("data-winrate")?.trim() ?? $(cells[4]).text().trim() ?? $(cells[1]).text().trim();
    const matchCountText = rowElement.attr("data-matches")?.trim() ?? $(cells[2]).text().trim();
    const rawPct = Number.parseFloat(winPctText.replace("%", ""));
    const winPct = rawPct <= 1 ? rawPct * 100 : rawPct;
    const matchCount = Number.parseInt(matchCountText.replace(/,/gu, ""), 10);
    if (opponentName.length === 0 || !Number.isFinite(winPct) || !Number.isFinite(matchCount)) return;
    const href = rowElement.find("a[href^='/decks/']").first().attr("href") ?? "";
    const hrefMatch = /^\/decks\/([^/]+)/u.exec(href);
    const opponentArchetype = hrefMatch?.[1] ?? slugify(opponentName);
    rows.push({
      match_count: matchCount,
      opponent_archetype: opponentArchetype,
      opponent_name: opponentName,
      win_pct: winPct,
    });
  });

  return rows;
}

function describeCause(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function readArchetypesParam(params: unknown): ArchetypesParam {
  if (params === null || typeof params !== "object" || !("archetypes" in params)) {
    return { _tag: "absent" };
  }
  const value = params.archetypes;
  if (!Array.isArray(value)) return { _tag: "invalid" };
  const archetypes = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return archetypes.length > 0 ? { _tag: "ok", archetypes } : { _tag: "invalid" };
}

const fetchArchetypeIndex = (): Effect.Effect<readonly string[], DiscoverError> =>
  Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      catch: (cause) => new DiscoverError({
        cause,
        message: `Failed to fetch Limitless deck index ${DECK_INDEX_URL}: ${describeCause(cause)}`,
        source: SOURCE_NAME,
      }),
      try: () => fetch(DECK_INDEX_URL, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
    });

    if (!res.ok) {
      return yield* Effect.fail(new DiscoverError({
        message: `Limitless returned ${res.status} for deck index ${DECK_INDEX_URL}`,
        source: SOURCE_NAME,
      }));
    }

    const html = yield* Effect.tryPromise({
      catch: (cause) => new DiscoverError({
        cause,
        message: `Failed to read Limitless deck index: ${describeCause(cause)}`,
        source: SOURCE_NAME,
      }),
      try: () => res.text(),
    });

    const archetypes = parseArchetypeIndex(html);
    if (archetypes.length === 0) {
      return yield* Effect.fail(new DiscoverError({
        message: `Limitless deck index ${DECK_INDEX_URL} listed no archetypes`,
        source: SOURCE_NAME,
      }));
    }
    if (archetypes.length > MAX_DISCOVERED_ARCHETYPES) {
      return yield* Effect.fail(new DiscoverError({
        message: `Limitless deck index ${DECK_INDEX_URL} listed ${archetypes.length} archetypes (max ${MAX_DISCOVERED_ARCHETYPES}) — page shape likely changed`,
        source: SOURCE_NAME,
      }));
    }
    return archetypes;
  });

/**
 * Extract archetype slugs from the Limitless deck index. Every table row links
 * to both `/decks/<slug>` and `/decks/<slug>/matchups` (with format query
 * params), so the matchup links alone enumerate the current metagame. The
 * `other` catch-all bucket is excluded: it is not an archetype and its slug
 * must never become a raw_items identity.
 */
export function parseArchetypeIndex(html: string): readonly string[] {
  const $ = cheerio.load(html);
  const slugs: string[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, anchor) => {
    const href = $(anchor).attr("href") ?? "";
    const match = /^(?:https:\/\/play\.limitlesstcg\.com)?\/decks\/([^/?#]+)\/matchups\/?(?:[?#]|$)/u.exec(href);
    const slug = match?.[1];
    if (slug === undefined || SENTINEL_ARCHETYPE_SLUGS.has(slug) || seen.has(slug)) return;
    seen.add(slug);
    slugs.push(slug);
  });
  return slugs;
}

function readUnitArchetype(metadata: unknown): null | string {
  if (metadata === null || typeof metadata !== "object" || !("archetype" in metadata)) return null;
  return typeof metadata.archetype === "string" ? metadata.archetype : null;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}
