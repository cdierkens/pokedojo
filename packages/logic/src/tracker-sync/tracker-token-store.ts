import type { TrackerToken } from "@pokedojo/types";

import { Context, Data, type Effect } from "effect";

/**
 * Global store of personal PTCGL Tracker tokens (`trackerTokens/{sha256}`).
 * Implementations live outside `packages/logic`. Clocks are passed in as
 * `now` (ms epoch) so the policy below stays pure and testable.
 */

export const TRACKER_TOKEN_PATTERN = /^pdj_[A-Za-z0-9_-]{43}$/u;
export const MAX_TRACKER_TOKENS_PER_UID = 10;
export const TRACKER_RATE_LIMIT_PER_HOUR = 120;

const HOUR_MS = 3_600_000;

export const isWellFormedTrackerToken = (token: string): boolean => TRACKER_TOKEN_PATTERN.test(token);

/** UTC hour bucket, `yyyymmddhh`. */
export const rateWindowKey = (now: number): string => new Date(now).toISOString().slice(0, 13).replace(/[-T]/gu, "");

export const secondsUntilWindowEnd = (now: number): number => Math.ceil((HOUR_MS - (now % HOUR_MS)) / 1000);

export const shouldTouchLastUsed = (lastUsedAt: null | number, now: number): boolean =>
  lastUsedAt === null || now - lastUsedAt > HOUR_MS;

export interface MintedTrackerToken {
  readonly record: TrackerToken;
  /** Plaintext token; returned only from `mint`, never stored. */
  readonly token: string;
}

export interface MintTrackerTokenArgs {
  readonly label: string;
  readonly now: number;
  readonly uid: string;
}

export interface TrackerTokenStoreService {
  readonly consumeRate: (
    id: string,
    now: number,
  ) => Effect.Effect<void, RateLimitedError | TrackerTokenError | TrackerTokenStoreError>;
  readonly listForUid: (uid: string) => Effect.Effect<readonly TrackerToken[], TrackerTokenStoreError>;
  readonly mint: (args: MintTrackerTokenArgs) => Effect.Effect<MintedTrackerToken, TokenLimitError | TrackerTokenStoreError>;
  readonly resolve: (token: string, now: number) => Effect.Effect<TrackerToken, TrackerTokenError | TrackerTokenStoreError>;
  readonly revoke: (uid: string, id: string) => Effect.Effect<void, TrackerTokenNotFoundError | TrackerTokenStoreError>;
}

export class RateLimitedError extends Data.TaggedError("RateLimitedError")<{
  readonly retryAfterSeconds: number;
}> {}

export class TokenLimitError extends Data.TaggedError("TokenLimitError")<{
  readonly limit: number;
}> {}

/** 401: no bearer token, a token that fails the shape check, or one with no record (incl. revoked). */
export class TrackerTokenError extends Data.TaggedError("TrackerTokenError")<{
  readonly reason: "malformed" | "missing" | "unknown";
}> {}

export class TrackerTokenNotFoundError extends Data.TaggedError("TrackerTokenNotFoundError")<{
  readonly id: string;
}> {}

export class TrackerTokenStore extends Context.Tag("TrackerTokenStore")<TrackerTokenStore, TrackerTokenStoreService>() {}

export class TrackerTokenStoreError extends Data.TaggedError("TrackerTokenStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
