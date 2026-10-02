import type { WorkUnit } from "@pokedojo/ingest-framework";
/**
 * TCGDex Card source — full Pokémon TCG card database sync from api.tcgdex.net.
 *
 * Destination: BQ (source='tcgdex', category='core')
 *              content_type='card' — individual card metadata (~20k)
 *              content_type='set'  — set metadata with Live code mapping (~150)
 * Scheduler:   pokedojo-card-sync-daily (ENABLED)
 * Discovery:   Fetches all sets, resolves abbreviation.official for Live codes,
 *              emits work units for both sets and cards.
 * Work:        Sets write metadata directly; cards fetch full details from API.
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";

// --- Watermark Shape ---

interface TcgdexAbility {
  readonly effect: string;
  readonly name: string;
  readonly type: string;
}

// --- TCGdex API Types ---

interface TcgdexAttack {
  readonly cost?: readonly string[];
  readonly damage?: string;
  readonly effect?: string;
  readonly name: string;
}

interface TcgdexCardFull {
  readonly abilities?: readonly TcgdexAbility[];
  readonly attacks?: readonly TcgdexAttack[];
  readonly category?: string;
  readonly dexId?: readonly number[];
  readonly effect?: string;
  readonly energyType?: string;
  readonly evolveFrom?: string;
  readonly hp?: number;
  readonly id: string;
  readonly image?: string;
  readonly legal?: { readonly expanded?: boolean; readonly standard?: boolean };
  readonly localId: string;
  readonly name: string;
  readonly rarity?: string;
  readonly regulationMark?: string;
  readonly resistances?: readonly { readonly type: string; readonly value?: string }[];
  readonly retreat?: number;
  readonly stage?: string;
  readonly subtypes?: readonly string[];
  readonly suffix?: string;
  readonly trainerType?: string;
  readonly types?: readonly string[];
  readonly weaknesses?: readonly { readonly type: string; readonly value?: string }[];
}

interface TcgdexCardStub {
  readonly id: string;
  readonly localId: string;
  readonly name: string;
}

interface TcgdexSetDetails {
  readonly abbreviation?: { readonly official?: string };
  readonly cardCount?: { readonly official?: number; readonly total?: number };
  readonly cards: readonly TcgdexCardStub[];
  readonly id: string;
  readonly legal?: { readonly expanded?: boolean; readonly standard?: boolean };
  readonly name: string;
  readonly releaseDate?: string;
  readonly serie?: { readonly id: string; readonly name: string };
}

interface TcgdexSetSummary {
  readonly cardCount?: { readonly total?: number };
  readonly id: string;
  readonly name: string;
}

interface TcgdexWatermark {
  /** Per-set card counts from last completed run */
  readonly cardCounts: Record<string, number>;
  /** Discovered set mappings: tcgdexId → liveCode (from abbreviation.official) */
  readonly setMappings?: Record<string, string>;
  /** ETag from the /sets endpoint */
  readonly setsEtag: string;
  /** ISO timestamp of last sync */
  readonly syncedAt: string;
}

// --- Source Config ---

/** Units per work unit. One DML MERGE job covers the whole chunk. */
const TCGDEX_BATCH_SIZE = 50;
/** Concurrent TCGdex API fetches while building a chunk's rows. */
const CARD_FETCH_CONCURRENCY = 10;

/** Read the chunk of units carried by a work unit. */
function readChunk(unit: WorkUnit): readonly WorkUnit[] {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const batch = Array.isArray(record.batch) ? record.batch : [];
  return batch.filter((u): u is WorkUnit => {
    if (u == null || typeof u !== "object") return false;
    const record: Record<string, unknown> = { ...u };
    return typeof record.id === "string";
  });
}

const TCGDEX_BASE_URL = "https://api.tcgdex.net/v2/en";

// Module-level state for passing discovery metadata to the dispatch orchestrator.
// The dispatch orchestrator calls getLastDiscoveryMetadata() after discover() and stores
// it on the run document via setRunMetadata(). When the run completes (in a different
// process), computeWatermark reads from ctx.run.metadata.
let lastDiscoveryMetadata: { cardCounts: Record<string, number>; setMappings: Record<string, string>; setsEtag: string } = {
  cardCounts: {},
  setMappings: {},
  setsEtag: "",
};

/** Get metadata from the most recent discover() call (for dispatch orchestrator to persist) */
export const getLastDiscoveryMetadata = (): Record<string, unknown> => ({ ...lastDiscoveryMetadata });

// --- Factory ---

/**
 * Create a TCGdex card Source with injected BigQuery writer.
 * Factory pattern keeps Source.work() signature simple (no R parameter).
 */
export const makeTcgdexCardSource = (deps: {
  bqIngest: BigQueryIngest;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) =>
    Effect.succeed({
      cardCounts: ctx.run.metadata?.cardCounts ?? {},
      setMappings: ctx.run.metadata?.setMappings ?? {},
      setsEtag: ctx.run.metadata?.setsEtag ?? "",
      syncedAt: new Date().toISOString(),
    }),

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.tryPromise({
      catch: (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex",
        }),
      try: async () => {
        const params =
          ctx.params != null && typeof ctx.params === "object"
            ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof checks
              (ctx.params as Record<string, unknown>)
            : {};
        const force = params.force === true;
        const setLimit = typeof params.setLimit === "number" ? params.setLimit : undefined;

        // Extract watermark from last completed run
        const watermark = ctx.lastRun?.watermark as TcgdexWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed below

        // 1. Fetch sets list — use ETag for incremental detection
        const headers: Record<string, string> = {};
        if (!force && watermark?.setsEtag) {
          headers["If-None-Match"] = watermark.setsEtag;
        }

        const setsRes = await fetch(`${TCGDEX_BASE_URL}/sets`, { headers });

        // 304 Not Modified → catalog unchanged, no work needed
        if (setsRes.status === 304) {
          return [];
        }

        if (!setsRes.ok) {
          return Promise.reject(
            new Error(`TCGdex sets endpoint returned ${setsRes.status}`)
          );
        }

        const newEtag = setsRes.headers.get("etag") ?? "";
        const sets: TcgdexSetSummary[] = await setsRes.json();

        // Use cached set mappings from watermark (tcgdexId → liveCode)
        const cachedMappings = watermark?.setMappings ?? {};

        // Apply set limit for testing (from trigger params)
        let setsToProcess = sets;
        if (typeof setLimit === "number" && setLimit > 0) {
          setsToProcess = setsToProcess.slice(0, setLimit);
        }

        // 2. Determine which sets need detail fetches:
        //    - New sets (not in cached mappings AND not in cardCounts)
        //    - Sets with changed card counts
        //    - On force: all sets
        const previousCounts = !force && watermark?.cardCounts ? watermark.cardCounts : {};
        const setsNeedingDetails: TcgdexSetSummary[] = [];
        const setsUnchanged: TcgdexSetSummary[] = [];

        for (const s of setsToProcess) {
          const currentCount = s.cardCount?.total ?? 0;
          const previousCount = previousCounts[s.id];
          const hasCachedMapping = cachedMappings[s.id] !== undefined;

          if (force || previousCount === undefined || previousCount !== currentCount || !hasCachedMapping) {
            // Fetch details for: forced, new, changed, or sets missing mapping
            setsNeedingDetails.push(s);
          } else {
            // Unchanged set with known mapping — carry forward
            setsUnchanged.push(s);
          }
        }

        // 3. Fetch set details for changed/new sets → extract abbreviation + cards
        const workUnits = [];
        const cardCounts: Record<string, number> = {};
        const setMappings: Record<string, string> = {};

        // Carry forward cached mappings for unchanged sets
        for (const s of setsUnchanged) {
          cardCounts[s.id] = s.cardCount?.total ?? 0;
          setMappings[s.id] = cachedMappings[s.id];
        }

        // Fetch set details in parallel batches to stay within Cloud Run timeout.
        // tcgdex API is public and tolerates moderate concurrency.
        const DISCOVERY_BATCH_SIZE = 10;
        for (let i = 0; i < setsNeedingDetails.length; i += DISCOVERY_BATCH_SIZE) {
          const batch = setsNeedingDetails.slice(i, i + DISCOVERY_BATCH_SIZE);
          const fetchPromises = batch.map(async (set) => {
            const setRes = await fetch(`${TCGDEX_BASE_URL}/sets/${set.id}`);
            if (!setRes.ok) {
              return Promise.reject(
                new Error(`TCGdex set ${set.id} returned ${setRes.status}`)
              );
            }
            const setData: TcgdexSetDetails = await setRes.json();
            return { set, setData };
          });
          const results: { set: TcgdexSetSummary; setData: TcgdexSetDetails }[] = [];
          for (const p of fetchPromises) {
            results.push(await p);
          }

          for (const { set, setData } of results) {
            // Extract Live code from abbreviation.official
            const liveCode = setData.abbreviation?.official;
            if (!liveCode) {
              // No Live code — skip this set (not Live-legal)
              cardCounts[set.id] = set.cardCount?.total ?? 0;
              continue;
            }

            // Valid Live set — include in mappings and emit work units
            cardCounts[set.id] = set.cardCount?.total ?? 0;
            setMappings[set.id] = liveCode;

            // Derive padding width from first card's localId format
            const firstCard = setData.cards[0];
            const paddingWidth = firstCard && /^\d+$/.test(firstCard.localId)
              ? firstCard.localId.length
              : 3; // default to 3 for non-numeric IDs

            // Emit set work unit (content_type='set')
            workUnits.push({
              id: `set:${set.id}`,
              metadata: {
                cardCount: setData.cardCount?.official ?? setData.cards.length,
                contentType: "set",
                era: setData.serie?.id ?? "unknown",
                liveCode,
                name: setData.name,
                paddingWidth,
                releaseDate: setData.releaseDate ?? null,
                tcgdexId: set.id,
              },
            });

            for (const card of setData.cards) {
              workUnits.push({
                id: card.id,
                metadata: {
                  liveCode,
                  localId: card.localId,
                  name: card.name,
                  setId: set.id,
                  setName: set.name,
                },
              });
            }
          }
        }

        lastDiscoveryMetadata = { cardCounts, setMappings, setsEtag: newEtag };

        // A card belongs to many sets, so the same card.id is pushed once per set.
        // Without dedup each occurrence became its own fetch and its own ~20s
        // BQ MERGE job. See docs/adr/0010-bigquery-upsert-write-path.md
        const deduped = dedupeUnits(workUnits);
        const units: WorkUnit[] = [];
        for (let i = 0; i < deduped.length; i += TCGDEX_BATCH_SIZE) {
          units.push({
            id: `batch-${String(i)}`,
            metadata: { batch: deduped.slice(i, i + TCGDEX_BATCH_SIZE) },
          });
        }
        return units;
      },
    }),

  displayName: "TCGdex",

  getDiscoveryMetadata: () => ({ ...lastDiscoveryMetadata }),
  name: "tcgdex",

  /**
   * Process one chunk of units: build a row per unit, then write the whole
   * chunk in a single batched MERGE.
   */
  work: (unit: WorkUnit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const units = readChunk(unit);
      // Row-building fetches card details from the TCGdex API, so cap fan-out.
      const rows = yield* Effect.all(
        units.map((candidate) => buildRowFor(candidate, ctx)),
        { concurrency: CARD_FETCH_CONCURRENCY },
      );

      if (rows.length === 0) {
        return { rowsWritten: 0 };
      }

      // One DML MERGE job for the whole chunk instead of one per card.
      const result = yield* deps.bqIngest
        .mergeItems(rows, MERGE_KEYS)
        .pipe(Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)));

      return { rowsWritten: result.mergedCount ?? rows.length };
    }),
});

// tcgdex is low-frequency but high-volume: one production run dispatched 20,632
// rows. At ~20s of DML scheduling overhead per single-row MERGE that is ~113
// hours of Cloud Run instance time for one run, so rows are batched per chunk.
// See docs/adr/0010-bigquery-upsert-write-path.md

/** Build one row for a single unit (no write — `work` batches the write). */
function buildRowFor(unit: WorkUnit, ctx: WorkContext): Effect.Effect<RawItemRow, WorkError> {
  return Effect.gen(function* () {
      // Extract metadata safely
      const rawMeta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof checks
            (unit.metadata as Record<string, unknown>)
          : {};

      // --- Set work units: all data is in metadata, no API fetch needed ---
      if (rawMeta.contentType === "set") {
        const setFields = {
          cardCount: rawMeta.cardCount ?? null,
          era: rawMeta.era ?? null,
          liveCode: rawMeta.liveCode ?? null,
          name: rawMeta.name ?? null,
          paddingWidth: rawMeta.paddingWidth ?? null,
          releaseDate: rawMeta.releaseDate ?? null,
          tcgdexId: rawMeta.tcgdexId ?? null,
        };

        const hash = stableContentHash(setFields);
        const row = {
          category: "core" as const,
          content_hash: hash,
          content_type: "set" as const,
          ingested_at: new Date().toISOString(),
          metadata: setFields,
          published_at: typeof rawMeta.releaseDate === "string"
            ? (rawMeta.releaseDate.includes("T") ? rawMeta.releaseDate : `${rawMeta.releaseDate}T00:00:00Z`)
            : null,
          row_id: `tcgdex:${unit.id}`,
          run_id: ctx.runId,
          source: "tcgdex" as const,
          source_item_id: unit.id,
          tags: [],
          title: typeof rawMeta.name === "string" ? rawMeta.name : unit.id,
        };

        return row;
      }

      // --- Card work units: fetch full data from TCGdex API ---
      const cardRes = yield* Effect.tryPromise({
        catch: (cause) =>
          new WorkError(
            `Failed to fetch card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause
          ),
        try: () => fetch(`${TCGDEX_BASE_URL}/cards/${unit.id}`),
      });

      if (!cardRes.ok) {
        return yield* Effect.fail(
          new WorkError(`TCGdex returned ${cardRes.status} for card ${unit.id}`)
        );
      }

      const card: TcgdexCardFull = yield* Effect.tryPromise({
        catch: (cause) =>
          new WorkError(
            `Failed to parse card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause
          ),
        try: () => cardRes.json(),
      });

      const meta =
        typeof rawMeta.setId === "string" && typeof rawMeta.setName === "string"
          ? {
              liveCode: typeof rawMeta.liveCode === "string" ? rawMeta.liveCode : undefined,
              setId: rawMeta.setId,
              setName: rawMeta.setName,
            }
          : undefined;
      if (!meta) {
        return yield* Effect.fail(
          new WorkError(`Missing metadata for card ${unit.id}`)
        );
      }

      // Transform to BigQuery row
      const semanticFields = {
        abilities: card.abilities ?? null,
        attacks: card.attacks ?? null,
        category: card.category ?? null,
        dexId: card.dexId ?? null,
        effect: card.effect ?? null,
        energyType: card.energyType ?? null,
        evolveFrom: card.evolveFrom ?? null,
        hp: card.hp ?? null,
        image: card.image ?? null,
        legal: card.legal ?? null,
        liveCode: meta.liveCode ?? null,
        localId: card.localId,
        name: card.name,
        rarity: card.rarity ?? null,
        regulationMark: card.regulationMark ?? null,
        resistances: card.resistances ?? null,
        retreat: card.retreat ?? null,
        stage: card.stage ?? null,
        subtypes: card.subtypes ?? null,
        suffix: card.suffix ?? null,
        trainerType: card.trainerType ?? null,
        types: card.types ?? null,
        weaknesses: card.weaknesses ?? null,
      };

      const hash = stableContentHash(semanticFields);
      const row = {
        category: "core" as const,
        content_hash: hash,
        content_type: "card" as const,
        ingested_at: new Date().toISOString(),
        metadata: {
          ...semanticFields,
          setId: meta.setId,
          setName: meta.setName,
        },
        published_at: null,
        row_id: `tcgdex:${unit.id}`,
        run_id: ctx.runId,
        source: "tcgdex" as const,
        source_item_id: unit.id,
        tags: [],
        title: card.name,
      };

      return row;
  });
}
