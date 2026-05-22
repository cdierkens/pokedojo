import { Effect, Schema } from "effect";

const LoopsResponseSchema = Schema.Struct({
  error: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
  success: Schema.Boolean,
});

export type LoopsResponse = typeof LoopsResponseSchema.Type;

class LoopsApiError {
  readonly _tag = "LoopsApiError";
  constructor(readonly message: string) {}
}

/**
 * Subscribes a user to the Loops.so mailing list.
 * Returns an Effect so the caller can handle errors explicitly.
 */
export function subscribeToLoops(options: {
  apiKey: string;
  email: string;
  listId?: string;
}): Effect.Effect<LoopsResponse, LoopsApiError> {
  const { apiKey, email, listId } = options;

  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: () => new LoopsApiError("Network error connecting to Loops.so"),
      try: () =>
        fetch("https://app.loops.so/api/v1/contacts/update", {
          body: JSON.stringify({
            email,
            subscribed: true,
            ...(listId ? { mailingLists: { [listId]: true } } : {}),
          }),
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          method: "PUT",
        }),
    });

    if (!response.ok) {
      const raw = yield* Effect.tryPromise({
        catch: () => new LoopsApiError("Failed to parse Loops error response"),
        try: () => response.json(),
      });
      const decoded = Schema.decodeUnknownSync(
        Schema.Struct({ error: Schema.optional(Schema.String), message: Schema.optional(Schema.String) }),
        { onExcessProperty: "ignore" },
      )(raw);
      return {
        error: decoded.message ?? decoded.error ?? "Failed to subscribe to mailing list.",
        success: false,
      };
    }

    return { success: true };
  });
}
