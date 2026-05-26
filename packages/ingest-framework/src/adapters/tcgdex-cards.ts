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

interface TcgdexCardCount {
  readonly total?: number;
}

interface TcgdexCardFull {
  readonly abilities?: readonly TcgdexAbility[];
  readonly attacks?: readonly TcgdexAttack[];
  readonly category?: string;
  readonly hp?: number;
  readonly id: string;
  readonly image?: string;
  readonly legal?: TcgdexCardLegal;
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

interface TcgdexCardLegal {
  readonly expanded?: boolean;
  readonly standard?: boolean;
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
  readonly cardCount?: TcgdexCardCount;
  readonly id: string;
  readonly name: string;
}

interface TcgdexWeakness {
  readonly type: string;
  readonly value?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isString = (value: unknown): value is string => typeof value === "string";

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const isArrayOf = <T>(value: unknown, guard: (item: unknown) => item is T): value is readonly T[] =>
  Array.isArray(value) && value.every((item) => guard(item));

const isOptional = <T>(
  value: unknown,
  guard: (item: unknown) => item is T
): value is T | undefined => value === undefined || guard(value);

const isTcgdexAbility = (value: unknown): value is TcgdexAbility =>
  isRecord(value) && isString(value.effect) && isString(value.name) && isString(value.type);

const isTcgdexAttack = (value: unknown): value is TcgdexAttack =>
  isRecord(value) &&
  isString(value.name) &&
  isOptional(value.cost, (item) => isArrayOf(item, isString)) &&
  isOptional(value.damage, isString) &&
  isOptional(value.effect, isString);

const isTcgdexWeakness = (value: unknown): value is TcgdexWeakness =>
  isRecord(value) && isString(value.type) && isOptional(value.value, isString);

const isTcgdexCardCount = (value: unknown): value is TcgdexCardCount =>
  isRecord(value) && isOptional(value.total, isNumber);

const isTcgdexSetSummary = (value: unknown): value is TcgdexSetSummary =>
  isRecord(value) &&
  isString(value.id) &&
  isString(value.name) &&
  isOptional(value.cardCount, isTcgdexCardCount);

const isTcgdexCardStub = (value: unknown): value is TcgdexCardStub =>
  isRecord(value) && isString(value.id) && isString(value.localId) && isString(value.name);

const isTcgdexSetDetails = (value: unknown): value is TcgdexSetDetails =>
  isRecord(value) && isArrayOf(value.cards, isTcgdexCardStub);

const isTcgdexCardLegal = (value: unknown): value is TcgdexCardLegal =>
  isRecord(value) &&
  isOptional(value.expanded, isBoolean) &&
  isOptional(value.standard, isBoolean);

const isTcgdexCardFull = (value: unknown): value is TcgdexCardFull =>
  isRecord(value) &&
  isString(value.id) &&
  isString(value.localId) &&
  isString(value.name) &&
  isOptional(value.abilities, (item) => isArrayOf(item, isTcgdexAbility)) &&
  isOptional(value.attacks, (item) => isArrayOf(item, isTcgdexAttack)) &&
  isOptional(value.category, isString) &&
  isOptional(value.hp, isNumber) &&
  isOptional(value.image, isString) &&
  isOptional(value.legal, isTcgdexCardLegal) &&
  isOptional(value.rarity, isString) &&
  isOptional(value.regulationMark, isString) &&
  isOptional(value.retreat, isNumber) &&
  isOptional(value.stage, isString) &&
  isOptional(value.subtypes, (item) => isArrayOf(item, isString)) &&
  isOptional(value.types, (item) => isArrayOf(item, isString)) &&
  isOptional(value.weaknesses, (item) => isArrayOf(item, isTcgdexWeakness));

// --- Adapter ---

export const tcgdexCardsSource = (
  config: TcgdexCardsConfig = { baseUrl: "https://api.tcgdex.net/v2/en" }
): IngestSource<TcgdexCardsConfig, TcgdexCardFull> => ({
  config,
  discover: (_ctx: RunContext) =>
    Stream.fromEffect(
      Effect.gen(function* () {
        const setsRes = yield* Effect.tryPromise({
          catch: (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
              source: "tcgdex-cards",
            }),
          try: () => fetch(`${config.baseUrl}/sets`),
        });

        if (!setsRes.ok) {
          return yield* Effect.fail(
            new DiscoverError({
              message: `TCGdex sets endpoint returned ${setsRes.status}`,
              source: "tcgdex-cards",
            })
          );
        }

        const setsJson = yield* Effect.tryPromise({
          catch: (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to decode sets response: ${cause instanceof Error ? cause.message : String(cause)}`,
              source: "tcgdex-cards",
            }),
          try: () => setsRes.json(),
        });

        if (!isArrayOf(setsJson, isTcgdexSetSummary)) {
          return yield* Effect.fail(
            new DiscoverError({
              message: "TCGdex sets response had an unexpected shape",
              source: "tcgdex-cards",
            })
          );
        }

        const mappedSets = setsJson.filter((set) => TCGDEX_TO_LIVE[set.id] !== undefined);
        const workUnits: WorkUnit[] = [];

        for (const set of mappedSets) {
          const setRes = yield* Effect.tryPromise({
            catch: (cause) =>
              new DiscoverError({
                cause,
                message: `Failed to discover cards: ${cause instanceof Error ? cause.message : String(cause)}`,
                source: "tcgdex-cards",
              }),
            try: () => fetch(`${config.baseUrl}/sets/${set.id}`),
          });

          if (!setRes.ok) {
            return yield* Effect.fail(
              new DiscoverError({
                message: `TCGdex set ${set.id} returned ${setRes.status}`,
                source: "tcgdex-cards",
              })
            );
          }

          const setDataJson = yield* Effect.tryPromise({
            catch: (cause) =>
              new DiscoverError({
                cause,
                message: `Failed to decode set ${set.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
                source: "tcgdex-cards",
              }),
            try: () => setRes.json(),
          });

          if (!isTcgdexSetDetails(setDataJson)) {
            return yield* Effect.fail(
              new DiscoverError({
                message: `TCGdex set ${set.id} response had an unexpected shape`,
                source: "tcgdex-cards",
              })
            );
          }

          for (const card of setDataJson.cards) {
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
      })
    ).pipe(Stream.flatMap((units) => Stream.fromIterable(units))),

  fetch: (unit) =>
    Effect.gen(function* () {
      const res = yield* Effect.tryPromise({
        catch: (cause) =>
          new FetchError({
            cause,
            message: `Failed to fetch card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "tcgdex-cards",
            workUnitId: unit.id,
          }),
        try: () => fetch(`${config.baseUrl}/cards/${unit.id}`),
      });

      if (!res.ok) {
        return yield* Effect.fail(
          new FetchError({
            message: `TCGdex card ${unit.id} returned ${res.status}`,
            source: "tcgdex-cards",
            workUnitId: unit.id,
          })
        );
      }

      const cardJson = yield* Effect.tryPromise({
        catch: (cause) =>
          new FetchError({
            cause,
            message: `Failed to fetch card ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "tcgdex-cards",
            workUnitId: unit.id,
          }),
        try: () => res.json(),
      });

      if (!isTcgdexCardFull(cardJson)) {
        return yield* Effect.fail(
          new FetchError({
            message: `TCGdex card ${unit.id} response had an unexpected shape`,
            source: "tcgdex-cards",
            workUnitId: unit.id,
          })
        );
      }

      return cardJson;
    }),

  name: "tcgdex-cards",

  transform: (card, unit) =>
    Effect.gen(function* () {
      const setId = String(unit.metadata?.setId ?? "");
      const liveCode = TCGDEX_TO_LIVE[setId];

      if (!liveCode) {
        return yield* Effect.fail(
          new TransformError({
            inputId: unit.id,
            message: `No live code mapping for TCGdex set: ${setId}`,
            source: "tcgdex-cards",
          })
        );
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
