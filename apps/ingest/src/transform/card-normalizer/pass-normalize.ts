import { cardDocId, DEFAULT_PADDING_WIDTH, DuplicateLiveCodeError, isRetiredSetId, liveAddressableSets, SET_CATALOG, tokenize } from "@pokedojo/logic";
/**
 * Card Normalizer Pass — transforms raw BQ card/set rows into normalized
 * Firestore-ready documents.
 *
 * Input: RawItemRow[] (mixed content_type='card' and 'set')
 * Output: NormalizedDoc[] (with collection + docId for the sink)
 *
 * Failure policy (STRICT): any malformed or incomplete row aborts the pass
 * with a typed error. No silent skips — a single bad row surfaces immediately
 * rather than being buried in an aggregate skip counter.
 */
import { Schema as S } from "effect";
import { Effect } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { Pass, PassContext } from "../types.js";

import { IncompleteMetadataError, MalformedMetadataError, PassExecutionError } from "../errors.js";

// ---------------------------------------------------------------------------
// Output schema
// ---------------------------------------------------------------------------

export interface NormalizedCardDoc {
  readonly abilities: null | unknown[];
  readonly attacks: null | unknown[];
  readonly category: null | string;
  readonly collection: "cards";
  readonly dexId: null | number[];
  readonly docId: string;
  readonly effect: null | string;
  readonly energyType: null | string;
  readonly evolveFrom: null | string;
  readonly hp: null | number;
  readonly image: null | string;
  readonly liveCode: string;
  readonly localId: string;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
  readonly resistances: null | unknown[];
  readonly retreat: null | number;
  readonly searchTokens: string[];
  readonly setId: string;
  readonly setName: string;
  readonly stage: null | string;
  readonly subtypes: null | string[];
  readonly suffix: null | string;
  readonly trainerType: null | string;
  readonly types: null | string[];
  readonly weaknesses: null | unknown[];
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
// Metadata extraction (Effect-based, no try/catch, no silent returns)
// ---------------------------------------------------------------------------

/**
 * Incremental runs only carry changed sets, so check the batch against the
 * committed catalog as the known set universe (batch docs win by tcgdexId).
 */
function assertUniqueLiveCodes(
  sets: readonly NormalizedSetDoc[],
): Effect.Effect<void, DuplicateLiveCodeError> {
  const batchIds = new Set(sets.map((s) => s.tcgdexId));
  const known = SET_CATALOG
    .filter((entry) => !batchIds.has(entry.tcgdexId))
    .map((entry) => ({ liveCode: entry.liveCode, tcgdexId: entry.tcgdexId }));
  const index = liveAddressableSets([...sets, ...known]);
  return index._tag === "ambiguous"
    ? Effect.fail(new DuplicateLiveCodeError({ liveCode: index.liveCode, tcgdexIds: index.tcgdexIds }))
    : Effect.void;
}

// ---------------------------------------------------------------------------
// Search-token construction
// ---------------------------------------------------------------------------

/** Build searchTokens array from all text fields on a card */
function buildSearchTokens(meta: Record<string, unknown>): string[] {
  const allTokens: string[] = [];

  if (typeof meta.name === "string") allTokens.push(...tokenize(meta.name), ...tokenizeNameForSearch(meta.name));
  if (typeof meta.effect === "string") allTokens.push(...tokenize(meta.effect));

  if (Array.isArray(meta.abilities)) {
    for (const ability of meta.abilities) {
      for (const text of extractTextFields(ability)) allTokens.push(...tokenize(text));
    }
  }
  if (Array.isArray(meta.attacks)) {
    for (const attack of meta.attacks) {
      for (const text of extractTextFields(attack)) allTokens.push(...tokenize(text));
    }
  }

  return [...new Set(allTokens)].sort();
}

const NAME_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "s", "that",
  "the", "this", "to", "was", "with", "you", "your",
]);

/**
 * Extract the metadata object from a row. Fails loudly with
 * `MalformedMetadataError` if the metadata is null, is a string that cannot
 * be JSON-parsed, or does not decode to a plain object.
 */
function extractMetadata(
  row: RawItemRow,
): Effect.Effect<Record<string, unknown>, MalformedMetadataError> {
  const raw: unknown = row.metadata;

  if (raw === null || raw === undefined) {
    return Effect.fail(
      new MalformedMetadataError({ message: "metadata is null", rowId: row.row_id }),
    );
  }

  if (typeof raw === "string") {
    return Effect.gen(function* () {
      const parsed = yield* Effect.try({
        catch: (cause) =>
          new MalformedMetadataError({
            cause,
            message: `JSON.parse failed for metadata: ${cause instanceof Error ? cause.message : String(cause)}`,
            rowId: row.row_id,
          }),
        try: (): unknown => JSON.parse(raw),
      });
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return yield* Effect.fail(
          new MalformedMetadataError({
            message: "metadata JSON did not decode to an object",
            rowId: row.row_id,
          }),
        );
      }
      return toRecord(parsed);
    });
  }

  if (typeof raw === "object" && !Array.isArray(raw)) {
    return Effect.succeed(toRecord(raw));
  }

  return Effect.fail(
    new MalformedMetadataError({
      message: `metadata has unexpected type: ${typeof raw}`,
      rowId: row.row_id,
    }),
  );
}

/** Extract text fields from an object for tokenization */
function extractTextFields(obj: unknown): string[] {
  const texts: string[] = [];
  if (obj !== null && typeof obj === "object") {
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(obj));
    if (typeof record.name === "string") texts.push(record.name);
    if (typeof record.effect === "string") texts.push(record.effect);
  }
  return texts;
}

function getString(meta: Record<string, unknown>, key: string): string | undefined {
  const v = meta[key];
  return typeof v === "string" && v.trim() !== "" ? v : undefined;
}

// ---------------------------------------------------------------------------
// Row-level normalization (Effect-based, typed failures)
// ---------------------------------------------------------------------------

function normalizeCard(
  row: RawItemRow,
): Effect.Effect<NormalizedCardDoc, IncompleteMetadataError | MalformedMetadataError> {
  return Effect.gen(function* () {
    const meta = yield* extractMetadata(row);

    const name = getString(meta, "name");
    const localId = getString(meta, "localId");
    const liveCode = getString(meta, "liveCode");
    const setId = getString(meta, "setId");
    const setName = getString(meta, "setName");

    const setNameMissing = setName === undefined || setName.trim() === "";

    const missing: string[] = [];
    if (name === undefined) missing.push("name");
    if (localId === undefined) missing.push("localId");
    if (liveCode === undefined) missing.push("liveCode");
    if (setId === undefined) missing.push("setId");
    if (setNameMissing) missing.push("setName");

    if (name === undefined || localId === undefined || liveCode === undefined || setId === undefined || setNameMissing) {
      return yield* Effect.fail(
        new IncompleteMetadataError({ missingFields: missing, rowId: row.row_id }),
      );
    }

    return {
      abilities: Array.isArray(meta.abilities) ? meta.abilities : null,
      attacks: Array.isArray(meta.attacks) ? meta.attacks : null,
      category: getString(meta, "category") ?? null,
      collection: "cards" as const,
      dexId: Array.isArray(meta.dexId) ? meta.dexId.filter((n): n is number => typeof n === "number") : null,
      docId: cardDocId(setId, localId),
      effect: getString(meta, "effect") ?? null,
      energyType: getString(meta, "energyType") ?? null,
      evolveFrom: getString(meta, "evolveFrom") ?? null,
      hp: typeof meta.hp === "number" ? meta.hp : null,
      image: getString(meta, "image") ?? null,
      liveCode,
      localId,
      name,
      rarity: getString(meta, "rarity") ?? null,
      regulationMark: getString(meta, "regulationMark") ?? null,
      resistances: Array.isArray(meta.resistances) ? meta.resistances : null,
      retreat: typeof meta.retreat === "number" ? meta.retreat : null,
      searchTokens: buildSearchTokens(meta),
      setId,
      setName,
      stage: getString(meta, "stage") ?? null,
      subtypes: Array.isArray(meta.subtypes) ? meta.subtypes.filter((s): s is string => typeof s === "string") : null,
      suffix: getString(meta, "suffix") ?? null,
      trainerType: getString(meta, "trainerType") ?? null,
      types: Array.isArray(meta.types) ? meta.types.filter((t): t is string => typeof t === "string") : null,
      weaknesses: Array.isArray(meta.weaknesses) ? meta.weaknesses : null,
    };
  });
}

function normalizeSet(
  row: RawItemRow,
): Effect.Effect<NormalizedSetDoc, IncompleteMetadataError | MalformedMetadataError> {
  return Effect.gen(function* () {
    const meta = yield* extractMetadata(row);

    const liveCode = getString(meta, "liveCode");
    const tcgdexId = getString(meta, "tcgdexId");
    const name = getString(meta, "name");

    const missing: string[] = [];
    if (liveCode === undefined) missing.push("liveCode");
    if (tcgdexId === undefined) missing.push("tcgdexId");
    if (name === undefined) missing.push("name");

    if (liveCode === undefined || tcgdexId === undefined || name === undefined) {
      return yield* Effect.fail(
        new IncompleteMetadataError({ missingFields: missing, rowId: row.row_id }),
      );
    }

    return {
      cardCount: typeof meta.cardCount === "number" ? meta.cardCount : 0,
      collection: "sets" as const,
      docId: tcgdexId,
      era: getString(meta, "era") ?? "unknown",
      liveCode,
      name,
      paddingWidth: typeof meta.paddingWidth === "number" ? meta.paddingWidth : DEFAULT_PADDING_WIDTH,
      releaseDate: getString(meta, "releaseDate") ?? null,
      tcgdexId,
    };
  });
}

function tokenizeNameForSearch(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0 && !NAME_STOP_WORDS.has(token));
}

function toRecord(value: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pass
// ---------------------------------------------------------------------------

export const normalizePass: Pass<RawItemRow, NormalizedDoc> = {
  execute: (items, _ctx: PassContext) =>
    Effect.gen(function* () {
      const results: NormalizedDoc[] = [];
      let retiredRows = 0;

      // First pass: normalize set rows, then fail on playable live-code duplicates.
      const setDocs: NormalizedSetDoc[] = [];
      for (const row of items) {
        if (row.content_type === "set") {
          const setDoc = yield* normalizeSet(row);
          // A retired id is upstream's rename debris: projecting it recreates a
          // live-code collision with its replacement (see RETIRED_SET_IDS).
          if (isRetiredSetId(setDoc.tcgdexId)) {
            retiredRows += 1;
            continue;
          }
          setDocs.push(setDoc);
          results.push(setDoc);
        }
      }
      yield* assertUniqueLiveCodes(setDocs);

      // Second pass: normalize card rows by their TCGdex identity.
      for (const row of items) {
        if (row.content_type === "card") {
          const cardDoc = yield* normalizeCard(row);
          if (isRetiredSetId(cardDoc.setId)) {
            retiredRows += 1;
            continue;
          }
          results.push(cardDoc);
        }
        // Rows of other content_types are ignored by design — the input
        // query is expected to constrain to card/set at the BQ boundary.
      }

      if (retiredRows > 0) {
        yield* Effect.logInfo(`[card-normalizer] Skipped ${retiredRows} row(s) for retired tcgdex set ids`);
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
          message: `Card normalizer pass failed: ${cause instanceof Error ? cause.message : JSON.stringify(cause)}`,
          pass: "normalize",
        }),
      ),
    ),
  name: "normalize",
  outputSchema: NormalizedDocSchema,
};
