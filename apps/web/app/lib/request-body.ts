import { Data, Effect, Either } from "effect";

import { readCappedRequestBody } from "./capped-stream";

/** Public form actions accept at most 256 KiB; workshop mutations may import backups up to 8 MiB. */
export const MAX_FORM_BODY_BYTES = 256 * 1024;
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;
export const MAX_SNAPSHOT_BYTES = 64 * 1024;
export const MAX_BODY_DRAIN_MS = 5_000;

export class RequestBodyError extends Data.TaggedError("RequestBodyError")<{
  readonly message: string;
  readonly reason: "too-large" | "unreadable";
}> {}

export const readCappedBytes = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
  drainDeadlineMs = MAX_BODY_DRAIN_MS,
): Effect.Effect<Uint8Array<ArrayBuffer>, RequestBodyError> =>
  readCappedRequestBody(request, limit, drainDeadlineMs, {
    tooLarge: () => new RequestBodyError({ message: "Request body is too large", reason: "too-large" }),
    unreadable: () => new RequestBodyError({ message: "Request body could not be read", reason: "unreadable" }),
  });

export const readCappedFormData = (
  request: Pick<Request, "body" | "headers">,
  limit = MAX_FORM_BODY_BYTES,
): Effect.Effect<FormData, RequestBodyError> =>
  Effect.gen(function* () {
    const bytes = yield* readCappedBytes(request, limit);
    const contentType = request.headers.get("content-type") ?? "";
    const body = new Uint8Array(bytes);
    return yield* Effect.tryPromise({
      catch: () => new RequestBodyError({ message: "Malformed form body", reason: "unreadable" }),
      try: () => new Response(body, { headers: { "content-type": contentType } }).formData(),
    });
  });

/** Route-handler bridge: throws a 413/400 Response so React Router stops before any write. */
export const requireFormData = async (
  request: Pick<Request, "body" | "headers">,
  limit = MAX_FORM_BODY_BYTES,
): Promise<FormData> => {
  const result = await Effect.runPromise(Effect.either(readCappedFormData(request, limit)));
  if (Either.isRight(result)) return result.right;
  if (result.left.reason === "too-large") {
    // eslint-disable-next-line no-restricted-syntax -- React Router route handlers signal 4xx by throwing a Response
    throw new Response("Payload Too Large", { status: 413 });
  }
  // eslint-disable-next-line no-restricted-syntax -- React Router route handlers signal 4xx by throwing a Response
  throw new Response("Malformed request body", { status: 400 });
};
