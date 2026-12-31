import { Context, Data, type Effect } from "effect";

export const CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR = 60;
export const CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR = 600;
export const CARD_SEARCH_QUOTA_RETENTION_MS = 24 * 60 * 60 * 1000;

export type CardSearchQuotaBucket = "ip" | "uid";

export interface CardSearchQuotaContext {
  readonly ip: string;
  readonly now: number;
  readonly uid: null | string;
}

export interface CardSearchQuotaStoreService {
  readonly consume: (
    context: CardSearchQuotaContext,
  ) => Effect.Effect<void, CardSearchQuotaExceededError | CardSearchQuotaStoreError>;
}

export class CardSearchQuotaExceededError extends Data.TaggedError("CardSearchQuotaExceededError")<{
  readonly bucket: CardSearchQuotaBucket;
  readonly retryAfterSeconds: number;
}> {}

export class CardSearchQuotaStore extends Context.Tag("CardSearchQuotaStore")<
  CardSearchQuotaStore,
  CardSearchQuotaStoreService
>() {}

export class CardSearchQuotaStoreError extends Data.TaggedError("CardSearchQuotaStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
