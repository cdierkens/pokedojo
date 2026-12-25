import { Data, Effect, Schema } from "effect";

import { CardNamesApiResponseSchema } from "./search-api";

class CardNamesLoadError extends Data.TaggedError("CardNamesLoadError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

let cachedNames: null | Promise<readonly string[]> = null;

export function loadBuilderCardNames(): Promise<readonly string[]> {
  if (cachedNames !== null) return cachedNames;
  const request = Effect.runPromise(loadCardNames()).then(
    (names) => names,
    (error: unknown) => {
      cachedNames = null;
      return Promise.reject(error);
    },
  );
  cachedNames = request;
  return request;
}

export function resetBuilderCardNamesCacheForTests(): void {
  cachedNames = null;
}

function loadCardNames(): Effect.Effect<readonly string[], CardNamesLoadError> {
  return Effect.tryPromise({
    catch: (cause) => new CardNamesLoadError({ cause, message: "Card names unavailable" }),
    try: async (): Promise<unknown> => {
      const response = await fetch("/api/card-names");
      if (!response.ok) return null;
      const body: unknown = await response.json();
      return body;
    },
  }).pipe(
    Effect.flatMap((body: unknown) =>
      Schema.decodeUnknown(CardNamesApiResponseSchema)(body).pipe(
        Effect.mapError((cause) => new CardNamesLoadError({ cause, message: "Card names unavailable" })),
      ),
    ),
    Effect.flatMap((body): Effect.Effect<readonly string[], CardNamesLoadError> =>
      body.ok
        ? Effect.succeed(body.names)
        : Effect.fail(new CardNamesLoadError({ message: "Card names unavailable" })),
    ),
  );
}
