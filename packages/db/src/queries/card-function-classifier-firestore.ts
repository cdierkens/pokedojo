/**
 * CardFunctionClassifier Firestore + Vertex AI implementation.
 *
 * Lazy + cached: read `card_functions`, on miss classify via the shared Vertex
 * client, set the primary flag on the highest-strength entry, and write back.
 */
import { isSourceAllowedForVerb, isTargetAllowedForVerb, renderTaxonomyPrompt } from "@pokedojo/logic";
import {
  CARD_FUNCTION_VERBS,
  type CardFunctionEntry,
  type CardFunctions,
  CardFunctionsSchema,
  type CardFunctionVerb,
  FUNCTION_SOURCES,
  type FunctionSource,
} from "@pokedojo/types";
import { Effect, Layer, Schema } from "effect";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardFunctionClassifier } from "./card-function-classifier.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";
import type { FirestoreInfraError } from "./errors.js";

import { decodeFirestoreDoc } from "../decode.js";
import { FirestoreClient } from "../firestore-client.js";
import { VertexAiService as VertexAiTag } from "../llm/vertex.js";
import { CardFunctionClassifier as CardFunctionClassifierTag, CardFunctionClassifyError } from "./card-function-classifier.js";
import { CardSearch as CardSearchTag } from "./card-search.js";
import { classifyFirestoreError } from "./errors.js";

const COLLECTION = "card_functions";

/** Minimal DB seam so tests don't need real Firestore types. */
export interface ClassifierDb {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ data(): Record<string, unknown> | undefined; exists: boolean }>;
      set(data: Record<string, unknown>): Promise<unknown>;
    };
  };
}

export const LlmResponseSchema = Schema.Struct({
  entries: Schema.Array(
    Schema.Struct({
      confidence: Schema.Number,
      function: Schema.String,
      scope: Schema.NullOr(Schema.String),
      source: Schema.String,
      strength: Schema.Number,
      target: Schema.NullOr(Schema.String),
    }),
  ),
});

const VALID_VERBS: ReadonlySet<string> = new Set<CardFunctionVerb>(CARD_FUNCTION_VERBS);
const VALID_SOURCES: ReadonlySet<string> = new Set<FunctionSource>(FUNCTION_SOURCES);

export function applyPrimary(entries: readonly CardFunctionEntry[]): readonly CardFunctionEntry[] {
  if (entries.length === 0) return entries;
  let bestIndex = 0;
  for (let i = 1; i < entries.length; i++) {
    if ((entries[i]?.strength ?? 0) > (entries[bestIndex]?.strength ?? 0)) bestIndex = i;
  }
  return entries.map((e, i) => (i === bestIndex ? { ...e, primary: true } : { ...e, primary: false }));
}

export function buildCardPrompt(card: CardSearchResult): string {
  const lines: string[] = [`Name: ${card.name}`, `Category: ${card.category ?? ""}`];
  if (card.trainerType !== null) lines.push(`Trainer type: ${card.trainerType}`);
  if (card.energyType !== null) lines.push(`Energy type: ${card.energyType}`);
  if (card.stage !== null) lines.push(`Stage: ${card.stage}`);
  if (card.effect !== null) lines.push(`Effect: ${card.effect}`);
  for (const a of card.abilities ?? []) lines.push(`Ability ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) lines.push(`Attack ${atk.name ?? ""} (${atk.damage ?? ""}): ${atk.effect ?? ""}`);
  return lines.join("\n");
}

export function buildSystemPrompt(): string {
  return `You are a Pokémon TCG expert. Classify each card by its *functions* using this taxonomy.

Each entry is a relation: function (verb) × target (object) × source (form) × scope.
Valid sources: ${FUNCTION_SOURCES.join(", ")}.
target must be one of the verb's listed targets (or null when the verb has no targets). source must be one of the verb's listed sources. scope is a free string; use null when not applicable.

Function definitions:
${renderTaxonomyPrompt()}

Strength is 0..1 (how central the function is to the card). Confidence is 0..1 (your certainty).

Respond with JSON:
{ "entries": [ { "function": "accel", "target": "energy", "source": "supporter", "scope": "generic", "strength": 0.9, "confidence": 0.8 } ] }

A Basic Energy card or a pure attacker with no utility should return an empty entries array.`;
}

export function makeCardFunctionClassifier(
  db: ClassifierDb,
  cards: CardSearch,
  vertex: VertexAiService,
): CardFunctionClassifier {
  type CacheRead =
    | { readonly _tag: "absent" }
    | { readonly _tag: "decoded"; readonly doc: CardFunctions }
    | { readonly _tag: "undecodable" };

  const decodeCardFunctions = decodeFirestoreDoc(CardFunctionsSchema);

  const readCache = (cardId: string): Effect.Effect<CacheRead, FirestoreInfraError> =>
    Effect.gen(function* () {
      const snap = yield* Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardFunctionClassifier.readCache", err),
        try: () => db.collection(COLLECTION).doc(cardId).get(),
      });
      if (!snap.exists) return { _tag: "absent" } as const;
      const decoded = yield* decodeCardFunctions({
        collection: COLLECTION,
        docId: cardId,
        operation: "cardFunctionClassifier.readCache",
        raw: snap.data(),
      });
      return decoded === null
        ? ({ _tag: "undecodable" } as const)
        : ({ _tag: "decoded", doc: decoded } as const);
    });

  const writeCache = (cardId: string, entries: readonly CardFunctionEntry[]) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardFunctionClassifier.writeCache", err),
      try: async () => {
        await db.collection(COLLECTION).doc(cardId).set({
          cardId,
          classifiedAt: new Date().toISOString(),
          classifiedBy: "llm",
          entries: entries.map((e) => ({
            confidence: e.confidence,
            function: e.function,
            primary: e.primary,
            scope: e.scope,
            source: e.source,
            strength: e.strength,
            target: e.target,
          })),
          functions: [...new Set(entries.map((e) => e.function))],
        });
      },
    });

  const classifyCardFresh = (cardId: string) =>
    Effect.gen(function* () {
      const card = yield* cards.getByDocId(cardId).pipe(
        Effect.mapError(
          (e) =>
            new CardFunctionClassifyError({
              cause: e,
              message: "Card search failed",
            }),
        ),
      );
      if (card === null) {
        return yield* Effect.fail(
          new CardFunctionClassifyError({ message: `Card ${cardId} not found` }),
        );
      }

      const raw = yield* vertex
        .generateJson({
          maxOutputTokens: 2048,
          model: "gemini-2.5-flash",
          prompt: buildCardPrompt(card),
          systemPrompt: buildSystemPrompt(),
        })
        .pipe(
          Effect.mapError(
            (e) =>
              new CardFunctionClassifyError({
                cause: e,
                message: `Vertex AI classification failed: ${e.message}`,
              }),
          ),
        );

      const parsed = yield* Schema.decodeUnknown(LlmResponseSchema)(raw).pipe(
        Effect.mapError((e) => new CardFunctionClassifyError({ message: `Invalid LLM response: ${String(e)}` })),
      );

      const entries = applyPrimary(normalizeEntries(parsed.entries));
      yield* writeCache(cardId, entries);
      return entries;
    });

  const classifyCard = (cardId: string) =>
    Effect.gen(function* () {
      const cached = yield* readCache(cardId);
      if (cached._tag === "decoded") return cached.doc.entries;
      if (cached._tag === "undecodable") {
        return yield* Effect.fail(new CardFunctionClassifyError({ message: `Card ${cardId} cache doc is malformed` }));
      }
      return yield* classifyCardFresh(cardId);
    });

  const reclassify = (cardId: string) =>
    Effect.gen(function* () {
      const existing = yield* readCache(cardId);
      if (existing._tag === "decoded" && existing.doc.classifiedBy !== "llm") return existing.doc.entries;
      if (existing._tag === "undecodable") {
        return yield* Effect.fail(new CardFunctionClassifyError({ message: `Card ${cardId} cache doc is malformed` }));
      }
      return yield* classifyCardFresh(cardId);
    });

  return {
    classify: (cardId) => classifyCard(cardId),
    classifyMany: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map<string, readonly CardFunctionEntry[]>();
        const results = yield* Effect.all(
          unique.map((id) => classifyCard(id).pipe(Effect.either)),
          { concurrency: 8 },
        );
        const map = new Map<string, readonly CardFunctionEntry[]>();
        for (let i = 0; i < unique.length; i++) {
          const res = results[i];
          const id = unique[i];
          if (res._tag === "Right" && id !== undefined) map.set(id, res.right);
        }
        return map;
      }),

    reclassify: (cardId) => reclassify(cardId),
  };
}

export function normalizeEntries(raw: readonly unknown[]): readonly CardFunctionEntry[] {
  const entries: CardFunctionEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = toRecord(item);
    if (typeof record.function !== "string" || !isVerb(record.function)) continue;
    if (typeof record.source !== "string" || !isSource(record.source)) continue;
    if (!isSourceAllowedForVerb(record.function, record.source)) continue;
    const target = normalizeNullableText(record.target);
    if (target !== null && !isTargetAllowedForVerb(record.function, target)) continue;
    const strength = typeof record.strength === "number" && Number.isFinite(record.strength)
      ? clamp01(record.strength)
      : 0;
    const confidence = typeof record.confidence === "number" && Number.isFinite(record.confidence)
      ? clamp01(record.confidence)
      : 0;
    entries.push({
      confidence,
      function: record.function,
      primary: false,
      scope: normalizeNullableText(record.scope),
      source: record.source,
      strength,
      target,
    });
  }
  return entries;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function isSource(value: string): value is FunctionSource {
  return VALID_SOURCES.has(value);
}

function isVerb(value: string): value is CardFunctionVerb {
  return VALID_VERBS.has(value);
}

function normalizeNullableText(value: unknown): null | string {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.toLowerCase() === "null" ? null : trimmed;
}

function toRecord(value: object): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- boundary narrowing from unknown object
  return value as Record<string, unknown>;
}

export const CardFunctionClassifierLive = Layer.effect(
  CardFunctionClassifierTag,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    const vertex = yield* VertexAiTag;
    const cards = yield* CardSearchTag;
    return makeCardFunctionClassifier(db, cards, vertex);
  }),
);
