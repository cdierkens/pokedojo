import { Data, Effect } from "effect";

export class ClipboardUnavailableError extends Data.TaggedError("ClipboardUnavailableError")<{
  readonly reason: "unavailable";
}> {}

export class ClipboardWriteError extends Data.TaggedError("ClipboardWriteError")<{
  readonly message: string;
}> {}

export const writeDecklistToClipboard = (
  text: string,
): Effect.Effect<void, ClipboardUnavailableError | ClipboardWriteError> =>
  Effect.gen(function* () {
    if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
      return yield* Effect.fail(new ClipboardUnavailableError({ reason: "unavailable" }));
    }

    const clipboard = navigator.clipboard;
    return yield* Effect.tryPromise({
      catch: (cause) => new ClipboardWriteError({ message: String(cause) }),
      try: () => clipboard.writeText(text),
    });
  });
