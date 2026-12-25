import { Data, Effect } from "effect";

interface CardNamesFailure {
  readonly error: { readonly code: string; readonly message: string };
  readonly ok: false;
}

type CardNamesResponse = CardNamesFailure | CardNamesSuccess;

interface CardNamesSuccess {
  readonly names: readonly string[];
  readonly ok: true;
}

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

function isCardNamesResponse(value: unknown): value is CardNamesResponse {
  if (typeof value !== "object" || value === null || !("ok" in value) || typeof value.ok !== "boolean") {
    return false;
  }
  if (value.ok) {
    return (
      "names" in value &&
      Array.isArray(value.names) &&
      value.names.every((name) => typeof name === "string")
    );
  }
  if (!("error" in value) || typeof value.error !== "object" || value.error === null) return false;
  return (
    "code" in value.error &&
    typeof value.error.code === "string" &&
    "message" in value.error &&
    typeof value.error.message === "string"
  );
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
    Effect.flatMap((body: unknown): Effect.Effect<readonly string[], CardNamesLoadError> => {
      if (!isCardNamesResponse(body) || !body.ok) {
        return Effect.fail(new CardNamesLoadError({ message: "Card names unavailable" }));
      }
      return Effect.succeed(body.names);
    }),
  );
}
