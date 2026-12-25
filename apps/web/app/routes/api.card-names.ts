import type { LoaderFunctionArgs } from "react-router";

import { StandardCardPool, StandardCardPoolLive } from "@pokedojo/db";
import { buildCardNameIndex } from "@pokedojo/logic";
import { Effect } from "effect";
import { data } from "react-router";

import { isEnabled } from "~/lib/feature-flags.server";

import type { CardNamesApiResponse } from "../features/workshop/builder/search-api";

import {
  SEARCH_RESPONSE_HEADERS,
  searchDisabledEnvelope,
} from "../features/workshop/builder/search-api";

/** Loader-only compact deduped Standard card-name list for builder suggestions. */
export async function loader({ request }: LoaderFunctionArgs) {
  const headers = SEARCH_RESPONSE_HEADERS;
  const enabled = await isEnabled("card-search", request);
  if (!enabled) {
    return data(searchDisabledEnvelope(), { headers });
  }

  const attempt = await Effect.runPromise(
    Effect.either(
      Effect.gen(function* () {
        const pool = yield* StandardCardPool;
        const poolData = yield* pool.get({ includeBasicEnergy: true, ruleset: "standard" });
        return buildCardNameIndex(poolData.cards);
      }).pipe(Effect.provide(StandardCardPoolLive)),
    ),
  );
  if (attempt._tag === "Left") {
    const payload: CardNamesApiResponse = {
      error: {
        code: "unavailable",
        message: "Card names are unavailable right now. Try again.",
      },
      ok: false,
    };
    return data(payload, { headers });
  }

  const payload: CardNamesApiResponse = { names: attempt.right, ok: true };
  return data(payload, { headers });
}
