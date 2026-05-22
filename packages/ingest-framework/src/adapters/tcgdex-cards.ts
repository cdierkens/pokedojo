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

interface TcgdexCard {
  readonly abilities?: readonly TcgdexAbility[];
  readonly attacks?: readonly TcgdexAttack[];
  readonly category?: string;
  readonly hp?: number;
  readonly id: string;
  readonly image?: string;
  readonly legal?: { readonly expanded?: boolean; readonly standard?: boolean; };
  readonly localId: string;
  readonly name: string;
  readonly rarity?: string;
  readonly regulationMark?: string;
  readonly stage?: string;
  readonly subtypes?: readonly string[];
  readonly types?: readonly string[];
  readonly weaknesses?: readonly TcgdexWeakness[];
}

interface TcgdexSetFull {
  readonly cardCount?: { readonly total?: number };
  readonly cards: readonly TcgdexCard[];
  readonly id: string;
  readonly name: string;
}

interface TcgdexSetSummary {
  readonly cardCount?: { readonly total?: number };
  readonly id: string;
  readonly name: string;
}

// --- Config ---

interface TcgdexWeakness {
  readonly type: string;
  readonly value?: string;
}

// --- Adapter ---

export const tcgdexCardsSource = (
  config: TcgdexCardsConfig = { baseUrl: "https://api.tcgdex.net/v2/en" }
): IngestSource<TcgdexCardsConfig, TcgdexSetFull> => ({
  config,
  discover: (_ctx: RunContext) =>
    Stream.fromEffect(
      Effect.tryPromise({
        catch: (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to fetch set list: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "tcgdex-cards",
          }),
        try: async () => {
          const res = await fetch(`${config.baseUrl}/sets`);
          if (!res.ok) {
            throw new Error(`TCGdex sets endpoint returned ${res.status}`);
          }
          const sets: TcgdexSetSummary[] = await res.json();

          // Only include sets we have a live code mapping for
          return sets
            .filter((s) => TCGDEX_TO_LIVE[s.id] !== undefined)
            .map(
              (s): WorkUnit => ({
                id: s.id,
                metadata: {
                  expectedCardCount: s.cardCount?.total,
                  name: s.name,
                },
              })
            );
        },
      })
    ).pipe(Stream.flatMap((units) => Stream.fromIterable(units))),

  fetch: (unit) =>
    Effect.tryPromise({
      catch: (cause) =>
        new FetchError({
          cause,
          message: `Failed to fetch set ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex-cards",
          workUnitId: unit.id,
        }),
      try: async () => {
        const res = await fetch(`${config.baseUrl}/sets/${unit.id}`);
        if (!res.ok) {
          throw new Error(
            `TCGdex set ${unit.id} returned ${res.status}`
          );
        }
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- External API boundary
        return (await res.json()) as TcgdexSetFull;
      },
    }),

  name: "tcgdex-cards",

  transform: (setData, _unit) =>
    Effect.try({
      catch: (cause) =>
        new TransformError({
          inputId: _unit.id,
          message: `Transform failed for set ${_unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "tcgdex-cards",
        }),
      try: () => {
        const liveCode = TCGDEX_TO_LIVE[setData.id];
        if (!liveCode) {
          throw new Error(`No live code mapping for TCGdex set: ${setData.id}`);
        }

        const outputs: OutputItem[] = [];

        // Output for set metadata
        outputs.push({
          collection: "sets",
          data: {
            cardCount: setData.cards.length,
            liveCode,
            name: setData.name,
            sources: {
              tcgdex: { id: setData.id },
            },
            updatedAt: new Date().toISOString(),
          },
          docId: liveCode,
        });

        // Output for each card
        for (const card of setData.cards) {
          const collectorNumber = parseCollectorNumber(
            card.localId,
            setData.id
          );
          if (collectorNumber === null) continue;

          const docId = buildCardDocId(liveCode, collectorNumber);
          const searchTokens = generateSearchTokens(
            {
              category: card.category,
              name: card.name,
              subtypes: card.subtypes,
              types: card.types,
            },
            setData.name
          );

          outputs.push({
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
          });
        }

        return outputs;
      },
    }),
});

/**
 * Parse collector number from TCGdex localId.
 * Handles zero-padded ("076" → 76) and unpadded ("58" → 58) forms.
 * Returns null for non-numeric IDs (promos with prefixes like "SWSH001").
 */
function parseCollectorNumber(
  localId: string,
  _tcgdexSetId: string
): null | number {
  // Some promos have letter prefixes — skip those
  const numericMatch = /^(\d+)$/.exec(localId);
  if (!numericMatch) return null;
  return parseInt(numericMatch[1], 10);
}

// Re-export for use in card ID building
export { buildTcgdexCardId, ZERO_PADDED_SETS };
