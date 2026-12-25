import type { CardBuilderQuery } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardBuilderSearch, CardBuilderSearchLive } from "@pokedojo/db";
import { Effect, Schema } from "effect";
import { data } from "react-router";

import { facetsToParams, parseSearchParams, TEXT_PREFIX } from "~/features/card-search/facet-params";
import { isEnabled } from "~/lib/feature-flags.server";

import type { CardSearchApiResponse } from "../features/workshop/builder/search-api";

import {
  SEARCH_RESPONSE_HEADERS,
  searchDisabledEnvelope,
} from "../features/workshop/builder/search-api";

const SearchQuerySchema = Schema.Struct({
  limit: Schema.optionalWith(
    Schema.NumberFromString.pipe(Schema.int(), Schema.between(1, 100)),
    { default: () => 10 },
  ),
  mode: Schema.optionalWith(Schema.Literal("cards"), { default: () => "cards" }),
  offset: Schema.optionalWith(
    Schema.NumberFromString.pipe(Schema.int(), Schema.nonNegative()),
    { default: () => 0 },
  ),
  q: Schema.optionalWith(Schema.String, { default: () => "" }),
});

/**
 * Loader-only JSON resource route for builder card search. Expected failures
 * (flag off, invalid query, service down) return a normal envelope so the
 * builder can render inline retry/fallback states instead of an error boundary.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const headers = SEARCH_RESPONSE_HEADERS;
  const enabled = await isEnabled("card-search", request);
  if (!enabled) {
    return data(searchDisabledEnvelope(), { headers });
  }

  const params = new URL(request.url).searchParams;
  const modeRaw = params.get("mode");
  const limitRaw = params.get("limit");
  const offsetRaw = params.get("offset");
  const qRaw = params.get("q");
  const decoded = await Effect.runPromise(
    Effect.either(
      Schema.decodeUnknown(SearchQuerySchema)({
        ...(limitRaw === null ? {} : { limit: limitRaw }),
        ...(modeRaw === null ? {} : { mode: modeRaw }),
        ...(offsetRaw === null ? {} : { offset: offsetRaw }),
        ...(qRaw === null ? {} : { q: qRaw }),
      }),
    ),
  );
  const rulesetParam = params.get("ruleset");
  if (decoded._tag === "Left" || (rulesetParam !== null && rulesetParam !== "standard")) {
    const payload: CardSearchApiResponse = {
      error: { code: "invalid", message: "That search request was invalid." },
      ok: false,
    };
    return data(payload, { headers });
  }
  const { limit, offset, q } = decoded.right;

  const state = parseSearchParams(params);
  const query: CardBuilderQuery = {
    facets: state.facets,
    limit,
    offset,
    ruleset: "standard",
    text: q.trim(),
  };

  const attempt = await Effect.runPromise(
    Effect.either(
      Effect.gen(function* () {
        const search = yield* CardBuilderSearch;
        return yield* search.search(query);
      }).pipe(Effect.provide(CardBuilderSearchLive)),
    ),
  );
  if (attempt._tag === "Left") {
    const code = attempt.left._tag === "RulesetNotPopulatedError" ? "invalid" : "unavailable";
    const payload: CardSearchApiResponse = {
      error: {
        code,
        message:
          code === "invalid"
            ? "That search request was invalid."
            : "Card search is unavailable right now. Try again.",
      },
      ok: false,
    };
    return data(payload, { headers });
  }

  const response = attempt.right;
  const payload: CardSearchApiResponse = {
    didYouMean: response.didYouMean,
    matchKind: response.matchKind,
    mode: "cards",
    ok: true,
    results: response.results,
    textFacetsParams: facetsToParams(response.textFacets, TEXT_PREFIX).toString(),
    totalMatching: response.totalMatching,
  };
  return data(payload, { headers });
}
