/**
 * BigQuery helpers for `pnpm ops meta`.
 *
 * Fetches Limitless decklists (already filtered to official event types by
 * the ingest source) and joins them to tournament rows to hydrate `event_type`,
 * so the ops CLI can apply prestige weighting.
 */
import { BigQuery } from "@google-cloud/bigquery";

import type { Decklist } from "../../apps/ingest/src/scripts/meta-analysis.js";

const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";

function decodeCards(raw: unknown): Decklist["cards"] {
  if (!Array.isArray(raw)) return [];
  const out: Decklist["cards"] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const rec: Record<string, unknown> = { ...entry };
    const name = typeof rec.name === "string" ? rec.name : null;
    const count = typeof rec.count === "number" ? rec.count : null;
    const category = rec.category;
    if (name === null || count === null) continue;
    if (category !== "pokemon" && category !== "trainer" && category !== "energy") continue;
    out.push({ category, count, name });
  }
  return out;
}

/**
 * Safe JSON parse — returns null on malformed input rather than throwing.
 * One bad row from BigQuery shouldn't take down the whole meta fetch.
 */
function safeJsonParse(raw: string): null | unknown {
  // eslint-disable-next-line no-restricted-syntax -- Intentional: guarded parse; failure is expected data-quality noise.
  try {
    return JSON.parse(raw);
    // eslint-disable-next-line no-restricted-syntax
  } catch {
    return null;
  }
}

function toIsoUnknown(v: unknown): null | string {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "object" && "value" in v) {
    const inner: unknown = Reflect.get(v, "value");
    return typeof inner === "string" ? inner : null;
  }
  return null;
}

function daysBetween(from: null | string, now: Date): number | undefined {
  if (from === null) return undefined;
  const d = new Date(from);
  if (Number.isNaN(d.getTime())) return undefined;
  const diffMs = now.getTime() - d.getTime();
  return Math.max(0, diffMs / (1000 * 60 * 60 * 24));
}

export interface FetchDecklistOpts {
  archetype?: string;
  windowDays: number;
}

export interface FetchDecklistResult {
  decklists: Decklist[];
  latestIngest: null | string;
  rowsFetched: number;
  tournamentCount: number;
}

/**
 * Fetches decklists in the given window and hydrates each with the parent
 * tournament's `event_type`. Dedupes on `source_item_id` (keeps the latest
 * `ingested_at`) so re-ingested rows don't inflate scores.
 */
export async function fetchDecklists(
  opts: FetchDecklistOpts,
): Promise<FetchDecklistResult> {
  const bq = new BigQuery();
  const params: Record<string, unknown> = { windowDays: opts.windowDays };
  const archetypeFilter =
    opts.archetype === undefined
      ? ""
      : "AND LOWER(JSON_VALUE(d.metadata, \"$.archetype\")) = LOWER(@archetype)";
  if (opts.archetype !== undefined) params.archetype = opts.archetype;

  const sql = `
    WITH latest_decks AS (
      SELECT
        d.source_item_id,
        d.metadata,
        d.ingested_at,
        JSON_VALUE(d.metadata, "$.tournament_id") AS tournament_id,
        JSON_VALUE(d.metadata, "$.tournament_name") AS tournament_name,
        JSON_VALUE(d.metadata, "$.tournament_date") AS tournament_date,
        JSON_VALUE(d.metadata, "$.archetype") AS archetype,
        JSON_VALUE(d.metadata, "$.variant_name") AS variant_name,
        SAFE_CAST(JSON_VALUE(d.metadata, "$.variant_id") AS INT64) AS variant_id,
        SAFE_CAST(JSON_VALUE(d.metadata, "$.placement") AS INT64) AS placement,
        JSON_QUERY(d.metadata, "$.cards") AS cards_json,
        ROW_NUMBER() OVER (
          PARTITION BY d.source_item_id ORDER BY d.ingested_at DESC
        ) AS rn
      FROM \`${DATASET}.${TABLE}\` d
      WHERE d.source = 'limitless'
        AND d.content_type = 'deck_list'
        AND d.ingested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @windowDays DAY)
        ${archetypeFilter}
    ),
    latest_tourneys AS (
      SELECT
        t.source_item_id AS tournament_id,
        JSON_VALUE(t.metadata, "$.event_type") AS event_type,
        ROW_NUMBER() OVER (
          PARTITION BY t.source_item_id ORDER BY t.ingested_at DESC
        ) AS rn
      FROM \`${DATASET}.${TABLE}\` t
      WHERE t.source = 'limitless'
        AND t.content_type = 'tournament_result'
    )
    SELECT
      d.source_item_id,
      d.archetype,
      d.variant_name,
      d.variant_id,
      d.placement,
      d.tournament_id,
      d.tournament_name,
      d.tournament_date,
      d.cards_json,
      d.ingested_at,
      t.event_type
    FROM latest_decks d
    LEFT JOIN latest_tourneys t
      ON t.tournament_id = d.tournament_id AND t.rn = 1
    WHERE d.rn = 1
  `;

  const [rows] = await bq.query({ params, query: sql });
  const decklists: Decklist[] = [];
  const tournaments = new Set<string>();
  let latestIngest: null | string = null;
  const now = new Date();

  for (const raw of rows) {
    if (typeof raw !== "object" || raw === null) continue;
    const row: Record<string, unknown> = { ...raw };
    const archetype = typeof row.archetype === "string" ? row.archetype : null;
    if (archetype === null) continue;
    const cardsJsonRaw = row.cards_json;
    const cardsParsed: unknown =
      typeof cardsJsonRaw === "string" ? safeJsonParse(cardsJsonRaw) : null;
    const cards = decodeCards(cardsParsed);
    if (cards.length === 0) continue;
    const tournamentId =
      typeof row.tournament_id === "string" ? row.tournament_id : null;
    if (tournamentId !== null) tournaments.add(tournamentId);
    const ingestedIso = toIsoUnknown(row.ingested_at);
    if (ingestedIso !== null && (latestIngest === null || ingestedIso > latestIngest)) {
      latestIngest = ingestedIso;
    }
    const eventType = typeof row.event_type === "string" ? row.event_type : undefined;
    const tournamentDate =
      typeof row.tournament_date === "string" ? row.tournament_date : null;
    const placement = typeof row.placement === "number" ? row.placement : null;
    const tournamentName =
      typeof row.tournament_name === "string" ? row.tournament_name : undefined;
    // Fine-grained variant (e.g. "Dragapult Dusknoir"). Older rows written before
    // the variant capture PR won't have these fields — fall back to archetype so
    // consumers can always filter on variantName without null-checking.
    const variantId = typeof row.variant_id === "number" ? row.variant_id : null;
    const variantName =
      typeof row.variant_name === "string" && row.variant_name !== ""
        ? row.variant_name
        : archetype;
    decklists.push({
      archetype,
      cards,
      daysAgo: daysBetween(tournamentDate, now),
      eventType,
      placement,
      tournamentName,
      variantId,
      variantName,
    });
  }

  return {
    decklists,
    latestIngest,
    rowsFetched: rows.length,
    tournamentCount: tournaments.size,
  };
}
