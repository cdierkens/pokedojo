import type { TrackerToken } from "@pokedojo/types";

import { TrackerTokenError, TrackerTokenStore, type TrackerTokenStoreError } from "@pokedojo/logic";
import { Effect, Option } from "effect";

const BEARER = /^Bearer[ \t]+(\S+)[ \t]*$/iu;

export const readBearerToken = (headers: Headers): Option.Option<string> =>
  Option.fromNullable(headers.get("authorization")).pipe(
    Option.flatMap((header) => Option.fromNullable(BEARER.exec(header)?.[1])),
  );

/** Resolves the request's bearer token. Never reads cookies: the endpoint is token-only. */
export const requireTrackerToken = (
  request: Pick<Request, "headers">,
  now: number,
): Effect.Effect<TrackerToken, TrackerTokenError | TrackerTokenStoreError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const token = readBearerToken(request.headers);
    if (Option.isNone(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "missing" }));
    const store = yield* TrackerTokenStore;
    return yield* store.resolve(token.value, now);
  });
