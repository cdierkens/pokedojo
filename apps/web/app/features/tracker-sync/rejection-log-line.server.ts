import { hashTrackerToken } from "@pokedojo/db";
import { isWellFormedTrackerToken } from "@pokedojo/logic";
import { Option } from "effect";

import type { ReceiveBattleLogError } from "./receive-battle-log";

import { receiveErrorResponse } from "./receive-response";
import { readBearerToken } from "./require-tracker-token";

const rejectionReason = (error: ReceiveBattleLogError): string =>
  "reason" in error && typeof error.reason === "string" ? error.reason : error._tag;

export const rejectionLogLine = (
  request: Pick<Request, "headers">,
  error: ReceiveBattleLogError,
): string => {
  const token = readBearerToken(request.headers);
  const tokenId = Option.match(token, {
    onNone: () => null,
    onSome: (value) => (isWellFormedTrackerToken(value) ? hashTrackerToken(value) : null),
  });
  const status = receiveErrorResponse(error).status;
  return `tracker-sync: rejected status=${status} error=${error._tag} reason=${rejectionReason(error)} tokenId=${tokenId ?? "none"}`;
};
