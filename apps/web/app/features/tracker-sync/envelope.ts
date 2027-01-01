import type { DeckHint } from "@pokedojo/types";

import { DeckHintSchema } from "@pokedojo/types";
import { Data, Effect, ParseResult, Schema } from "effect";

import { readCappedRequestBody } from "../../lib/capped-stream";

/** PTCGL Tracker log-sync envelope (contract v1) and the capped body reader. */

export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_BODY_DRAIN_MS = 5_000;

export class EnvelopeError extends Data.TaggedError("EnvelopeError")<{
  readonly message: string;
  readonly reason: "empty-log" | "not-json" | "schema" | "unsupported-version";
}> {}

export class PayloadTooLargeError extends Data.TaggedError("PayloadTooLargeError")<{
  readonly limit: number;
}> {}

export const EnvelopeV1Schema = Schema.Struct({
  appVersion: Schema.String,
  deck: Schema.optional(Schema.Unknown),
  log: Schema.String,
  playerName: Schema.optional(Schema.String),
  savedAt: Schema.Date,
  schemaVersion: Schema.Literal(1),
});

export type EnvelopeV1 = Omit<Schema.Schema.Type<typeof EnvelopeV1Schema>, "deck"> & {
  readonly deckHint: DeckHint | null;
};

const decodeJson = Schema.decodeUnknown(Schema.parseJson());
const decodeV1 = Schema.decodeUnknown(EnvelopeV1Schema, { onExcessProperty: "ignore" });
const decodeHint = Schema.decodeUnknown(DeckHintSchema, { onExcessProperty: "ignore" });

const hintIssue = (error: ParseResult.ParseError): string => {
  const [issue] = ParseResult.ArrayFormatter.formatErrorSync(error);
  return issue === undefined
    ? "unknown issue"
    : `${issue.path.join(".") || "<root>"}: ${issue.message.slice(0, 200)}`;
};

/**
 * Decodes the optional deck payload as a hint. A malformed hint never rejects
 * the log: the raw battle log is authoritative and the player can assign a deck
 * without it.
 */
export const decodeDeckHint = (deck: unknown): Effect.Effect<DeckHint | null> =>
  deck === undefined || deck === null
    ? Effect.succeed(null)
    : decodeHint(deck).pipe(
        Effect.catchAll((error) =>
          Effect.as(Effect.logWarning(`tracker-sync: ignoring invalid deck hint (${hintIssue(error)})`), null),
        ),
      );

const hasForeignVersion = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  "schemaVersion" in value &&
  value.schemaVersion !== undefined &&
  value.schemaVersion !== 1;

export const decodeEnvelope = (text: string): Effect.Effect<EnvelopeV1, EnvelopeError> =>
  Effect.gen(function* () {
    const json = yield* decodeJson(text).pipe(
      Effect.mapError(() => new EnvelopeError({ message: "Body is not valid JSON", reason: "not-json" })),
    );
    if (hasForeignVersion(json)) {
      return yield* Effect.fail(new EnvelopeError({ message: "Only schemaVersion 1 is supported", reason: "unsupported-version" }));
    }
    const envelope = yield* decodeV1(json).pipe(
      Effect.mapError(
        (error) => new EnvelopeError({ message: ParseResult.TreeFormatter.formatErrorSync(error), reason: "schema" }),
      ),
    );
    if (envelope.log.trim() === "") {
      return yield* Effect.fail(new EnvelopeError({ message: "The log is empty", reason: "empty-log" }));
    }
    const { deck, ...base } = envelope;
    return { ...base, deckHint: yield* decodeDeckHint(deck) };
  });

/** Reads the body as UTF-8, refusing anything over `limit` bytes by header or by stream. */
export const readCappedBody = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
  drainDeadlineMs = MAX_BODY_DRAIN_MS,
): Effect.Effect<string, EnvelopeError | PayloadTooLargeError> =>
  readCappedRequestBody<EnvelopeError | PayloadTooLargeError>(request, limit, drainDeadlineMs, {
    tooLarge: () => new PayloadTooLargeError({ limit }),
    unreadable: () => new EnvelopeError({ message: "Request body could not be read", reason: "not-json" }),
  }).pipe(Effect.map((bytes) => new TextDecoder().decode(bytes)));
