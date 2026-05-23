import { Effect, Stream } from "effect";

import type { IngestSource, OutputItem, RunContext, WorkUnit } from "../types.js";

import { DiscoverError, FetchError, TransformError } from "../errors.js";
import { generateSearchTokens } from "../search-tokens.js";
import {
  buildCardDocId,
  buildTcgdexCardId,
  TCGDEX_TO_LIVE,
  ZERO_PADDED_SETS,
} from "../set-mapping.js";

// --- TCGdex API Types ---

export interface TcgdexCardsConfig {
  readonly baseUrl: string;
}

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
  readonly weaknesses?: readonly TcgdexWeakness[];
}

interface TcgdexCardStub {
  readonly id: string;
  readonly localId: string;
  readonly name: string;
}

interface TcgdexSetSummary {
  readonly cardCount?: { readonly total?: number };
  readonly id: string;
  readonly name: string;
}

interface TcgdexWeakness {
  readonly type: string;
  readonly value?: string;
}

// --- Adapter ---

export const tcgdexCardsSource = (
  config: TcgdexCardsConfig = { baseUrl: "https://api.tcgdex.net/v2/en" }
): IngestSource<TcgdexCardsConfig, TcgdexCardFull> => ({
  config,
  discover: (_ctx: RunContext) =>
    Stream.fromEffect(
      Effect.tryPromise({
        catch: (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "tcgdex-cards",
          }),
        try: async () => {
          // 1. Fetch all sets
          const setsRes = await fetch(`${config.baseUrl}/sets`);
          if (!setsRes.ok) {
            throw new Error(`TCGdex sets endpoint returned ${setsRes.status}`);
          }
          const sets: TcgdexSetSummary[] = await setsRes.json();
          const mappedSets = sets.filter((s) => TCGDEX_TO_LIVE[s.id] !== undefined);

          // 2. For each mapped set, fetch card stubs to get IDs
          const workUnits: WorkUnit[] = [];
          for (const set of mappedSets) {
            const setRes = await fetch(`${config.baseUrl}/sets/${set.id}`);
            if (!setRes.ok) {
              throw new Error(`TCGdex set ${set.id} returned ${setRes.status}`);
            }
            const setData: { cards: TcgdexCardStub[] } = await setRes.json();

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
      })
    ).pipe(Stream.flatMap((units) => Stream.fromIterable(units))),

  fetch: (unit) =>
    Effect.tryPromise({
      catch: (cause) =>
        new FetchError({
          cause,
          message: `Failed to fetch card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex-cards",
          workUnitId: unit.id,
        }),
      try: async () => {
        const res = await fetch(`${config.baseUrl}/cards/${unit.id}`);
        if (!res.ok) {
          throw new Error(`TCGdex card ${unit.id} returned ${res.status}`);
        }
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- External API boundary
        return (await res.json()) as TcgdexCardFull;
      },
    }),

  name: "tcgdex-cards",

  transform: (card, unit) =>
    Effect.try({
      catch: (cause) =>
        new TransformError({
          inputId: unit.id,
          message: `Transform failed for card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex-cards",
        }),
      try: () => {
        const setId = String(unit.metadata?.setId ?? "");
        const liveCode = TCGDEX_TO_LIVE[setId];
        if (!liveCode) {
          throw new Error(`No live code mapping for TCGdex set: ${setId}`);
        }

        const collectorNumber = parseCollectorNumber(card.localId);
        if (collectorNumber === null) {
          return [];
        }

        const docId = buildCardDocId(liveCode, collectorNumber);
        const searchTokens = generateSearchTokens(
          {
            category: card.category,
            name: card.name,
            subtypes: card.subtypes,
            types: card.types,
          },
          String(unit.metadata?.setName ?? "")
        );

        const outputs: OutputItem[] = [
          {
            collection: "cards",
            data: {
              abilities: card.abilities ?? [],
              attacks: card.attacks ?? [],
              category: card.category ?? null,
              collectorNumber,
              hp: card.hp ?? null,
              legal: {
                expanded: card.legal?.expanded ?? false,
                standard: card.legal?.standard ?? false,
              },
              name: card.name,
              rarity: card.rarity ?? null,
              regulationMark: card.regulationMark ?? null,
              retreat: card.retreat ?? null,
              searchTokens,
              setCode: liveCode,
              sources: {
                tcgdex: {
                  id: card.id,
                  localId: card.localId,
                },
              },
              stage: card.stage ?? null,
              subtypes: card.subtypes ?? [],
              types: card.types ?? [],
              updatedAt: new Date().toISOString(),
              weaknesses: card.weaknesses ?? [],
            },
            docId,
          },
        ];

        return outputs;
      },
    }),
});

/**
 * Parse collector number from TCGdex localId.
 * Returns null for non-numeric IDs (promos with prefixes like "SWSH001").
 */
function parseCollectorNumber(localId: string): null | number {
  const numericMatch = /^(\d+)$/.exec(localId);
  if (!numericMatch) return null;
  return parseInt(numericMatch[1], 10);
}

// Re-export for use in card ID building
export { buildTcgdexCardId, ZERO_PADDED_SETS };
