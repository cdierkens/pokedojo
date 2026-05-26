import type {
  DiscoverContext,
  Source,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { TCGDEX_TO_LIVE } from "@pokedojo/ingest-framework/src/set-mapping.js";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { stableContentHash } from "../bigquery/schema.js";

// --- TCGdex API Types ---

interface TcgdexAbility {
  readonly effect: string;
  readonly name: string;
  readonly type: string;
}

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

// --- Source Config ---

const TCGDEX_BASE_URL = "https://api.tcgdex.net/v2/en";

// --- Factory ---

/**
 * Create a TCGdex card Source with injected BigQuery writer.
 * Factory pattern keeps Source.work() signature simple (no R parameter).
 */
export const makeTcgdexCardSource = (deps: {
  bqIngest: BigQueryIngest;
}): Source => ({
  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.tryPromise({
      catch: (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex",
        }),
      try: async () => {
        // 1. Fetch all sets
        const setsRes = await fetch(`${TCGDEX_BASE_URL}/sets`);
        if (!setsRes.ok) {
          return Promise.reject(
            new Error(`TCGdex sets endpoint returned ${setsRes.status}`)
          );
        }
        const sets: TcgdexSetSummary[] = await setsRes.json();
        let mappedSets = sets.filter((s) => TCGDEX_TO_LIVE[s.id] !== undefined);

        // Apply set limit for testing (from trigger params)
        const params =
          ctx.params != null && typeof ctx.params === "object"
            ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof checks
              (ctx.params as Record<string, unknown>)
            : {};
        const setLimit = typeof params.setLimit === "number" ? params.setLimit : undefined;
        if (typeof setLimit === "number" && setLimit > 0) {
          mappedSets = mappedSets.slice(0, setLimit);
        }

        // 2. For each mapped set, fetch card stubs to get IDs
        const workUnits = [];
        for (const set of mappedSets) {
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

        return workUnits;
      },
    }),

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
