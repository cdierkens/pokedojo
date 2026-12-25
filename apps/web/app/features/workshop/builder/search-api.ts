import type { FacetSpec } from "@pokedojo/logic";

import { CardFaceSchema, CardFunctionEntrySchema, CardReferenceSchema } from "@pokedojo/types";
import { Effect, Schema } from "effect";

import { facetsToParams } from "~/features/card-search/facet-params";

const PrintingUnaddableReasonSchema = Schema.Literal(
  "missing-live-code",
  "missing-collector-number",
  "unsupported-collector-number",
);

const CardPrintingInfoSchema = Schema.Struct({
  addable: Schema.Boolean,
  collectorNumber: Schema.NullOr(Schema.String),
  liveCode: Schema.NullOr(Schema.String),
  ref: Schema.NullOr(CardReferenceSchema),
  setReleaseDate: Schema.NullOr(Schema.String),
  unaddableReason: Schema.optional(PrintingUnaddableReasonSchema),
});

const MatchedArchetypeSchema = Schema.Struct({
  archetype: Schema.String,
  inclusion: Schema.Number,
});

const CardFunctionResultSchema = Schema.Struct({
  card: CardFaceSchema,
  cardId: Schema.String,
  category: Schema.NullOr(Schema.String),
  matchedArchetypes: Schema.Array(MatchedArchetypeSchema),
  matchedEntries: Schema.Array(CardFunctionEntrySchema),
  name: Schema.String,
  playRate: Schema.Number,
  printing: CardPrintingInfoSchema,
  regulationMark: Schema.NullOr(Schema.String),
  score: Schema.Number,
  setName: Schema.String,
  stage: Schema.NullOr(Schema.String),
  types: Schema.NullOr(Schema.Array(Schema.String)),
});

export const CardSearchApiSuccessSchema = Schema.Struct({
  didYouMean: Schema.Array(Schema.String),
  matchKind: Schema.Literal("literal", "near"),
  mode: Schema.Literal("cards"),
  ok: Schema.Literal(true),
  results: Schema.Array(CardFunctionResultSchema),
  textFacetsParams: Schema.String,
  totalMatching: Schema.Number,
});

const CardSearchApiErrorSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.Literal("disabled", "invalid", "unavailable"),
    message: Schema.String,
  }),
  ok: Schema.Literal(false),
});

export const CardSearchApiResponseSchema = Schema.Union(CardSearchApiSuccessSchema, CardSearchApiErrorSchema);

const CardNamesApiSuccessSchema = Schema.Struct({
  names: Schema.Array(Schema.String),
  ok: Schema.Literal(true),
});

const CardNamesApiErrorSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.Literal("disabled", "unavailable"),
    message: Schema.String,
  }),
  ok: Schema.Literal(false),
});

export const CardNamesApiResponseSchema = Schema.Union(CardNamesApiSuccessSchema, CardNamesApiErrorSchema);

export type CardNamesApiResponse = Schema.Schema.Type<typeof CardNamesApiResponseSchema>;
export type CardSearchApiResponse = Schema.Schema.Type<typeof CardSearchApiResponseSchema>;
export type CardSearchApiSuccess = Schema.Schema.Type<typeof CardSearchApiSuccessSchema>;

export const SEARCH_RESPONSE_HEADERS = { "Cache-Control": "no-store" } as const;
export const BUILDER_SEARCH_ERROR_MESSAGE = "Card search is unavailable right now. Try again.";

export type BuilderSearchRequestOutcome =
  | { readonly _tag: "disabled" }
  | { readonly _tag: "error" }
  | { readonly _tag: "ok"; readonly response: CardSearchApiSuccess };

export interface BuilderSearchSnapshot {
  readonly facets: FacetSpec;
  readonly q: string;
}

export function buildBuilderSearchPath(snapshot: BuilderSearchSnapshot, offset: number): string {
  const params = facetsToParams(snapshot.facets);
  params.set("mode", "cards");
  params.set("limit", "10");
  params.set("offset", String(offset));
  if (snapshot.q !== "") params.set("q", snapshot.q);
  params.sort();
  return `/api/card-search?${params.toString()}`;
}

export function requestBuilderSearch(
  snapshot: BuilderSearchSnapshot,
  offset: number,
  signal: AbortSignal,
): Effect.Effect<BuilderSearchRequestOutcome> {
  return Effect.tryPromise({
    catch: () => null,
    try: async (): Promise<unknown> => {
      const response = await fetch(buildBuilderSearchPath(snapshot, offset), { signal });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      return body;
    },
  }).pipe(
    Effect.flatMap((body: unknown) => Schema.decodeUnknown(CardSearchApiResponseSchema)(body)),
    Effect.match({
      onFailure: (): BuilderSearchRequestOutcome => ({ _tag: "error" }),
      onSuccess: (body): BuilderSearchRequestOutcome => {
        if (body.ok) return { _tag: "ok", response: body };
        return body.error.code === "disabled" ? { _tag: "disabled" } : { _tag: "error" };
      },
    }),
  );
}

export function searchDisabledEnvelope(): {
  readonly error: { readonly code: "disabled"; readonly message: string };
  readonly ok: false;
} {
  return { error: { code: "disabled", message: "Card search is unavailable." }, ok: false };
}
