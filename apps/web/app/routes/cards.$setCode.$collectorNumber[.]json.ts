import type { LoaderFunctionArgs } from "react-router";

import { CardSearch, CardSearchLive } from "@pokedojo/db";
import { Effect } from "effect";

import { runLoader } from "~/lib/run-effect";

/**
 * Loader-only resource route serving a single card face as JSON, used by the
 * client-side `useCardFace` lazy fetch on hover. Returns 404 for unknown cards.
 */
export async function loader({ params }: LoaderFunctionArgs): Promise<Response> {
  const setCode = params.setCode ?? "";
  // Keep the raw collector-number string — promo localIds ("TG017", "SV001")
  // are non-numeric and must survive to the Firestore docId lookup.
  const collectorNumber = params.collectorNumber ?? "";
  if (setCode === "" || collectorNumber === "") {
    return new Response("Not Found", { status: 404 });
  }

  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    return yield* search.getByRef({ collectorNumber, setCode });
  });

  const card = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
    spanName: "loader.card-detail-json",
  });

  if (card === null) {
    return new Response("Not Found", { status: 404 });
  }

  return Response.json(card, {
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
  });
}
