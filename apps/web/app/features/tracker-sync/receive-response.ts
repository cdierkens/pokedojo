import type { ReceiveBattleLogError, ReceiveResult } from "./receive-battle-log";

const INBOX_FULL_RETRY_SECONDS = 3600;

/** The single place receive errors become HTTP. Exhaustive: a new error tag fails typecheck here. */
export const receiveErrorResponse = (error: ReceiveBattleLogError): Response => {
  switch (error._tag) {
    case "EnvelopeError":
      return Response.json({ error: error._tag, reason: error.reason }, { status: 422 });
    case "InboxFullError":
      return Response.json(
        { error: error._tag },
        { headers: { "Retry-After": String(INBOX_FULL_RETRY_SECONDS) }, status: 429 },
      );
    case "PayloadTooLargeError":
      return Response.json({ error: error._tag }, { status: 413 });
    case "RateLimitedError":
      return Response.json(
        { error: error._tag },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    case "SyncedLogStoreError":
    case "TrackerTokenStoreError":
      return Response.json({ error: error._tag }, { status: 503 });
    case "TrackerTokenError":
      return Response.json({ error: error._tag, reason: error.reason }, { status: 401 });
  }
};

export const receiveSuccessResponse = (result: ReceiveResult): Response =>
  Response.json(result.body, { status: result.status });
