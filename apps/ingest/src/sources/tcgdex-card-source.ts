import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { TCGDEX_TO_LIVE } from "@pokedojo/ingest-framework/src/set-mapping.js";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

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
  readonly hp?: number;
  readonly id: string;
  readonly image?: string;
  readonly legal?: { readonly expanded?: boolean; readonly standard?: boolean };
  readonly localId: string;
  readonly name: string;
  readonly rarity?: string;
  readonly regulationMark?: string;
  readonly retreat?: number;
  readonly stage?: string;
  readonly subtypes?: readonly string[];
  readonly types?: readonly string[];
  readonly weaknesses?: readonly { readonly type: string; readonly value?: string }[];
}

interface TcgdexCardStub {
  readonly id: string;
  readonly localId: string;
  readonly name: string;
}

interface TcgdexSetDetails {
  readonly cards: readonly TcgdexCardStub[];
}

interface TcgdexSetSummary {
  readonly cardCount?: { readonly total?: number };
  readonly id: string;
  readonly name: string;
}

interface TcgdexWatermark {
  /** Per-set card counts from last completed run */
  readonly cardCounts: Record<string, number>;
  /** ETag from the /sets endpoint */
  readonly setsEtag: string;
  /** ISO timestamp of last sync */
  readonly syncedAt: string;
}

// --- Source Config ---

const TCGDEX_BASE_URL = "https://api.tcgdex.net/v2/en";

// Module-level state for passing discovery metadata to the dispatch orchestrator.
// The dispatch orchestrator calls getLastDiscoveryMetadata() after discover() and stores
// it on the run document via setRunMetadata(). When the run completes (in a different
// process), computeWatermark reads from ctx.run.metadata.
let lastDiscoveryMetadata: { cardCounts: Record<string, number>; setsEtag: string } = {
  cardCounts: {},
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
        let mappedSets = sets.filter((s) => TCGDEX_TO_LIVE[s.id] !== undefined);

        // Apply set limit for testing (from trigger params)
        if (typeof setLimit === "number" && setLimit > 0) {
          mappedSets = mappedSets.slice(0, setLimit);
        }

        // 2. Determine which sets changed (unless force or first run)
        const previousCounts = !force && watermark?.cardCounts ? watermark.cardCounts : {};
        const setsToSync = mappedSets.filter((s) => {
          const currentCount = s.cardCount?.total ?? 0;
          const previousCount = previousCounts[s.id];
          // Sync if: new set (not in watermark) OR count changed
          return previousCount === undefined || previousCount !== currentCount;
        });

        // 3. For each set to sync, fetch card stubs
        const workUnits = [];
        const cardCounts: Record<string, number> = {};

        // Track all mapped sets for watermark (not just synced ones)
        for (const s of mappedSets) {
          cardCounts[s.id] = s.cardCount?.total ?? 0;
        }

        for (const set of setsToSync) {
          const setRes = await fetch(`${TCGDEX_BASE_URL}/sets/${set.id}`);
          if (!setRes.ok) {
            return Promise.reject(
              new Error(`TCGdex set ${set.id} returned ${setRes.status}`)
            );
          }
          const setData: TcgdexSetDetails = await setRes.json();

          for (const card of setData.cards) {
            workUnits.push({
              id: card.id,
              metadata: {
                localId: card.localId,
                name: card.name,
                setId: set.id,
                setName: set.name,
              },
            });
          }
        }

        // Store ETag + card counts in run metadata for watermark computation
        // The dispatch orchestrator stores params on the run, but we need run-level metadata
        // We'll use a convention: store discovery metadata on the work units' parent context
        // Actually, we store it via the Source interface's computeWatermark method
        // For now, stash in a module-level variable that computeWatermark reads
        lastDiscoveryMetadata = { cardCounts, setsEtag: newEtag };

        return workUnits;
      },
    }),

  getDiscoveryMetadata: () => ({ ...lastDiscoveryMetadata }),

  name: "tcgdex",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      // Fetch full card data from TCGdex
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

      // Extract metadata safely
      const rawMeta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof checks
            (unit.metadata as Record<string, unknown>)
          : {};
      const meta =
        typeof rawMeta.setId === "string" && typeof rawMeta.setName === "string"
          ? { setId: rawMeta.setId, setName: rawMeta.setName }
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
        hp: card.hp ?? null,
        image: card.image ?? null,
        legal: card.legal ?? null,
        localId: card.localId,
        name: card.name,
        rarity: card.rarity ?? null,
        regulationMark: card.regulationMark ?? null,
        retreat: card.retreat ?? null,
        stage: card.stage ?? null,
        subtypes: card.subtypes ?? null,
        types: card.types ?? null,
        weaknesses: card.weaknesses ?? null,
      };

      const hash = stableContentHash(semanticFields);
      const row = {
        category: "core" as const,
        content_hash: hash,
        ingested_at: new Date().toISOString(),
        metadata: {
          ...semanticFields,
          setId: meta.setId,
          setName: meta.setName,
        },
        published_at: new Date().toISOString(), // cards don't have real publish dates
        row_id: `tcgdex:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "tcgdex" as const,
        source_item_id: unit.id,
        tags: [],
        title: card.name,
      };

      // Write to BigQuery — map BQ errors to WorkError
      const result = yield* deps.bqIngest
        .loadItems([row], ctx.runId)
        .pipe(
          Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e))
        );

      return { rowsWritten: result.insertedCount };
    }),
});
