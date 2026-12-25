import type { LoaderFunctionArgs } from "react-router";

import { StandardCardPool, StandardCardPoolLive } from "@pokedojo/db";
import { buildCardNameIndex } from "@pokedojo/logic";
import { Effect } from "effect";
import { data } from "react-router";

import { isEnabled } from "~/lib/feature-flags.server";

/** Loader-only compact deduped Standard card-name list for builder suggestions. */
export async function loader({ request }: LoaderFunctionArgs) {
  const headers = { "Cache-Control": "no-store" };
  const enabled = await isEnabled("card-search", request);
  if (!enabled) {
    return data(
      { error: { code: "disabled", message: "Card search is unavailable." }, ok: false },
      { headers },
    );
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
    return data(
      {
        error: {
          code: "unavailable",
          message: "Card names are unavailable right now. Try again.",
        },
        ok: false,
      },
      { headers },
    );
  }

  return data({ names: attempt.right, ok: true }, { headers });
}
