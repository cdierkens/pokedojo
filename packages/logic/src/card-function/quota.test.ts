import { describe, expect, it } from "vitest";

import { rateWindowKey, secondsUntilWindowEnd } from "../tracker-sync/tracker-token-store.js";
import {
  CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR,
  CARD_SEARCH_QUOTA_RETENTION_MS,
  CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR,
  CardSearchQuotaExceededError,
  CardSearchQuotaStoreError,
} from "./quota.js";

describe("Card Search quota policy", () => {
  it("uses the approved hourly limits and retention", () => {
    expect(CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR).toBe(60);
    expect(CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR).toBe(600);
    expect(CARD_SEARCH_QUOTA_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("carries bucket and retry seconds on the limit error", () => {
    const error = new CardSearchQuotaExceededError({ bucket: "uid", retryAfterSeconds: 1800 });
    expect(error._tag).toBe("CardSearchQuotaExceededError");
    expect(error.bucket).toBe("uid");
    expect(error.retryAfterSeconds).toBe(1800);

    const ipError = new CardSearchQuotaExceededError({ bucket: "ip", retryAfterSeconds: 90 });
    expect(ipError.bucket).toBe("ip");
    expect(ipError.retryAfterSeconds).toBe(90);
  });

  it("carries message and cause on the store error", () => {
    const cause = new Error("boom");
    const error = new CardSearchQuotaStoreError({ cause, message: "quota unavailable" });
    expect(error._tag).toBe("CardSearchQuotaStoreError");
    expect(error.message).toBe("quota unavailable");
    expect(error.cause).toBe(cause);
  });

  it("reuses the UTC hourly window helpers", () => {
    const now = Date.UTC(2026, 9, 12, 14, 30);
    expect(rateWindowKey(now)).toBe("2026101214");
    expect(secondsUntilWindowEnd(now)).toBe(1800);
  });
});
