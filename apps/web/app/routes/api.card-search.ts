import type { CardBuilderQuery } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardBuilderSearch, CardBuilderSearchLive } from "@pokedojo/db";
import { Effect, Schema } from "effect";
import { data } from "react-router";

import { facetsToParams, parseSearchParams, TEXT_PREFIX } from "~/features/card-search/facet-params";
import { isEnabled } from "~/lib/feature-flags.server";

const SearchQuerySchema = Schema.Struct({
  limit: Schema.optionalWith(
    Schema.NumberFromString.pipe(Schema.int(), Schema.between(1, 100)),
    { default: () => 50 },
  ),
  mode: Schema.optionalWith(Schema.Literal("cards", "function"), { default: () => "cards" }),
  q: Schema.optionalWith(Schema.String, { default: () => "" }),
});

/**
 * Loader-only JSON resource route for builder card search. Expected failures
 * (flag off, invalid query, service down) return a normal envelope so the
 * builder can render inline retry/fallback states instead of an error boundary.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const headers = { "Cache-Control": "no-store" };
  const enabled = await isEnabled("card-search", request);
  if (!enabled) {
    return data(
      { error: { code: "disabled", message: "Card search is unavailable." }, ok: false },
      { headers },
    );
  }

  const params = new URL(request.url).searchParams;
  const modeRaw = params.get("mode");
  const limitRaw = params.get("limit");
  const qRaw = params.get("q");
  const decoded = await Effect.runPromise(
    Effect.either(
      Schema.decodeUnknown(SearchQuerySchema)({
        ...(limitRaw === null ? {} : { limit: limitRaw }),
        ...(modeRaw === null ? {} : { mode: modeRaw }),
        ...(qRaw === null ? {} : { q: qRaw }),
      }),
    ),
  );
  const rulesetParam = params.get("ruleset");
  if (decoded._tag === "Left" || (rulesetParam !== null && rulesetParam !== "standard")) {
    return data(
      { error: { code: "invalid", message: "That search request was invalid." }, ok: false },
      { headers },
    );
  }
  const { limit, mode: modeParam, q } = decoded.right;

  const state = parseSearchParams(params);
  const query: CardBuilderQuery =
    modeParam === "cards"
      ? {
          facets: state.facets,
          limit,
          mode: "cards",
          ruleset: "standard",
          text: q.trim(),
        }
      : {
          facets: state.facets,
          facetsMaterialized: state.materialized,
          freeTextForVector: state.freeTextForVector,
          limit,
          mode: "function",
          ruleset: "standard",
          text: q.trim(),
          textFacets: state.textFacets,
          tilt: state.tilt,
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
    return data(
      {
        error: {
          code,
          message:
            code === "invalid"
              ? "That search request was invalid."
              : "Card search is unavailable right now. Try again.",
        },
        ok: false,
      },
      { headers },
    );
  }

  const response = attempt.right;
  return data(
    {
      mode: modeParam,
      ok: true,
      ...(response.parsedFreeTextForVector === undefined
        ? {}
        : { parsedFreeTextForVector: response.parsedFreeTextForVector }),
      ...(response.parsedTilt === undefined ? {} : { parsedTilt: response.parsedTilt }),
      results: response.results,
      textFacetsParams: facetsToParams(response.textFacets, TEXT_PREFIX).toString(),
      totalMatching: response.totalMatching,
    },
    { headers },
  );
}
