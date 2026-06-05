/**
 * Card Normalizer Pass — transforms raw BQ card/set rows into normalized
 * Firestore-ready documents.
 *
 * Input: RawItemRow[] (mixed content_type='card' and 'set')
 * Output: NormalizedDoc[] (with collection + docId for the sink)
 */
import { Schema as S } from "effect";
import { Effect } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";

import { PassExecutionError } from "../errors.js";

// ---------------------------------------------------------------------------
// Output schema
// ---------------------------------------------------------------------------

export interface NormalizedCardDoc {
  readonly abilities: null | unknown[];
  readonly attacks: null | unknown[];
  readonly category: null | string;
  readonly collection: "cards";
  readonly docId: string;
  readonly effect: null | string;
  readonly hp: null | number;
  readonly image: null | string;
  readonly liveCode: string;
  readonly localId: string;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
  readonly retreat: null | number;
  readonly setId: string;
  readonly setName: string;
  readonly stage: null | string;
  readonly subtypes: null | string[];
  readonly types: null | string[];
}

export type NormalizedDoc = NormalizedCardDoc | NormalizedSetDoc;

export interface NormalizedSetDoc {
  readonly cardCount: number;
  readonly collection: "sets";
  readonly docId: string;
  readonly era: string;
  readonly liveCode: string;
  readonly name: string;
  readonly paddingWidth: number;
  readonly releaseDate: null | string;
  readonly tcgdexId: string;
}

const NormalizedDocSchema = S.Unknown;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractMetadata(row: RawItemRow): Record<string, unknown> {
  if (row.metadata != null && typeof row.metadata === "object") {
    return Object.fromEntries(Object.entries(row.metadata));
  }
  return {};
}

function normalizeCard(row: RawItemRow): NormalizedCardDoc | null {
  const meta = extractMetadata(row);
  const name = typeof meta.name === "string" ? meta.name : null;
  const localId = typeof meta.localId === "string" ? meta.localId : null;
  const liveCode = typeof meta.liveCode === "string" ? meta.liveCode : null;
  const setId = typeof meta.setId === "string" ? meta.setId : null;
  const setName = typeof meta.setName === "string" ? meta.setName : null;

  if (!name || !localId || !liveCode || !setId || !setName) return null;

  const docId = `${liveCode}-${localId}`;

  return {
    abilities: Array.isArray(meta.abilities) ? meta.abilities : null,
    attacks: Array.isArray(meta.attacks) ? meta.attacks : null,
    category: typeof meta.category === "string" ? meta.category : null,
    collection: "cards",
    docId,
    effect: typeof meta.effect === "string" ? meta.effect : null,
    hp: typeof meta.hp === "number" ? meta.hp : null,
    image: typeof meta.image === "string" ? meta.image : null,
    liveCode,
    localId,
    name,
    rarity: typeof meta.rarity === "string" ? meta.rarity : null,
    regulationMark: typeof meta.regulationMark === "string" ? meta.regulationMark : null,
    retreat: typeof meta.retreat === "number" ? meta.retreat : null,
    setId,
    setName,
    stage: typeof meta.stage === "string" ? meta.stage : null,
    subtypes: Array.isArray(meta.subtypes) ? meta.subtypes.filter((s): s is string => typeof s === "string") : null,
    types: Array.isArray(meta.types) ? meta.types.filter((t): t is string => typeof t === "string") : null,
  };
}

function normalizeSet(row: RawItemRow): NormalizedSetDoc | null {
  const meta = extractMetadata(row);
  const liveCode = typeof meta.liveCode === "string" ? meta.liveCode : null;
  const tcgdexId = typeof meta.tcgdexId === "string" ? meta.tcgdexId : null;
  const name = typeof meta.name === "string" ? meta.name : null;

  if (!liveCode || !tcgdexId || !name) return null;

  return {
    cardCount: typeof meta.cardCount === "number" ? meta.cardCount : 0,
    collection: "sets",
    docId: liveCode,
    era: typeof meta.era === "string" ? meta.era : "unknown",
    liveCode,
    name,
    paddingWidth: typeof meta.paddingWidth === "number" ? meta.paddingWidth : 3,
    releaseDate: typeof meta.releaseDate === "string" ? meta.releaseDate : null,
    tcgdexId,
  };
}

// ---------------------------------------------------------------------------
// Pass
// ---------------------------------------------------------------------------

export const normalizePass: Pass<RawItemRow, NormalizedDoc> = {
  execute: (items, _ctx: PassContext) =>
    Effect.gen(function* () {
      const results: NormalizedDoc[] = [];
      let skipped = 0;

      for (const row of items) {
        if (row.content_type === "set") {
          const doc = normalizeSet(row);
          if (doc) results.push(doc);
          else skipped++;
        } else if (row.content_type === "card") {
          const doc = normalizeCard(row);
          if (doc) results.push(doc);
          else skipped++;
        }
      }

      if (skipped > 0) {
        yield* Effect.logWarning(`[card-normalizer] Skipped ${skipped} rows with incomplete metadata`);
      }

      yield* Effect.logInfo(
        `[card-normalizer] Normalized ${results.filter((r) => r.collection === "sets").length} sets, ` +
        `${results.filter((r) => r.collection === "cards").length} cards`,
      );

      return results;
    }).pipe(
      Effect.mapError((cause) =>
        new PassExecutionError({
          cause,
          message: `Card normalizer pass failed: ${String(cause)}`,
          pass: "normalize",
        }),
      ),
    ),
  name: "normalize",
  outputSchema: NormalizedDocSchema,
};
