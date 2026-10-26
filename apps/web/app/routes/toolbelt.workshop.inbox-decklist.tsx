import type { LoaderFunctionArgs } from "react-router";

import { SyncedLogStoreLive } from "@pokedojo/db";
import { SyncedLogStore } from "@pokedojo/logic";
import { Effect, Either, Option, Schema } from "effect";
import { data } from "react-router";

import { getVerifiedIdentityStrict, IdentityVerifierLive } from "~/lib/auth/identity.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { runLoader } from "~/lib/run-effect";

const QuerySchema = Schema.Struct({
  logKey: Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/u)),
});

type DecklistLoad =
  | { readonly _tag: "found"; readonly decklist: string }
  | { readonly _tag: "invalid" }
  | { readonly _tag: "not-found" }
  | { readonly _tag: "unavailable" };

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  const logKey = new URL(request.url).searchParams.get("logKey");
  const program = Effect.gen(function* () {
    const query = yield* Effect.either(Schema.decodeUnknown(QuerySchema)({ logKey }));
    if (Either.isLeft(query)) return { _tag: "invalid" } as const;
    const identity = yield* getVerifiedIdentityStrict(request);
    if (Option.isNone(identity)) return { _tag: "not-found" } as const;
    return yield* Effect.gen(function* () {
      const logs = yield* SyncedLogStore;
      const log = yield* logs.get(query.right.logKey);
      return Option.match(log, {
        onNone: () => ({ _tag: "not-found" } as const),
        onSome: (value) =>
          value.status === "pending" && value.deckHint !== null && value.deckHint.decklist.trim() !== ""
            ? ({ _tag: "found", decklist: value.deckHint.decklist } as const)
            : ({ _tag: "not-found" } as const),
      });
    }).pipe(Effect.provide(SyncedLogStoreLive(identity.value.uid)));
  }).pipe(
    Effect.provide(IdentityVerifierLive),
    Effect.catchTag("SyncedLogStoreError", () => Effect.succeed({ _tag: "unavailable" } as const)),
    Effect.catchTag("IdentityError", () => Effect.succeed({ _tag: "unavailable" } as const)),
  );

  const result: DecklistLoad = await runLoader(program, { spanName: "workshop.inbox.decklist" });
  if (result._tag === "invalid") return data({ error: "invalid" }, { status: 400 });
  if (result._tag === "not-found") return data({ error: "not-found" }, { status: 404 });
  if (result._tag === "unavailable") return data({ error: "unavailable" });
  return data({ decklist: result.decklist });
}
