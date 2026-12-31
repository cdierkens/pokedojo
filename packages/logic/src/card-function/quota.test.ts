import { describe, expect, it } from "vitest";

import { rateWindowKey, secondsUntilWindowEnd } from "../tracker-sync/tracker-token-store.js";
import {
  canonicalizeCardSearchQuotaIp,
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

  it("canonicalizes IPv4 exactly and folds IPv4-mapped IPv6", () => {
    expect(canonicalizeCardSearchQuotaIp("203.0.113.9")).toBe("203.0.113.9");
    expect(canonicalizeCardSearchQuotaIp(" 203.0.113.9 ")).toBe("203.0.113.9");
    expect(canonicalizeCardSearchQuotaIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(canonicalizeCardSearchQuotaIp("::ffff:cb00:7109")).toBe("203.0.113.9");
    expect(canonicalizeCardSearchQuotaIp("::FFFF:203.0.113.9")).toBe("203.0.113.9");
  });

  it("aggregates IPv6 addresses to their /64 prefix", () => {
    expect(canonicalizeCardSearchQuotaIp("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(canonicalizeCardSearchQuotaIp("2001:db8:1:2:ffff:1234:5678:9abc")).toBe("2001:db8:1:2::/64");
    expect(canonicalizeCardSearchQuotaIp("2001:DB8:0000:0000::1")).toBe("2001:db8:0:0::/64");
    expect(canonicalizeCardSearchQuotaIp("2001:db8::203.0.113.9")).toBe("2001:db8:0:0::/64");
    expect(canonicalizeCardSearchQuotaIp("9999::1")).toBe("9999:0:0:0::/64");
    expect(canonicalizeCardSearchQuotaIp("2001:db8:1:3::1")).not.toBe(
      canonicalizeCardSearchQuotaIp("2001:db8:1:2::1"),
    );
  });

  it("returns trimmed input unchanged for non-IP and malformed values", () => {
    expect(canonicalizeCardSearchQuotaIp("  unknown  ")).toBe("unknown");
    expect(canonicalizeCardSearchQuotaIp("cli")).toBe("cli");
    expect(canonicalizeCardSearchQuotaIp("   ")).toBe("");
    expect(canonicalizeCardSearchQuotaIp(" 192.168.001.001 ")).toBe("192.168.001.001");
    for (const invalid of [
      "01.2.3.4",
      "256.1.1.1",
      "1.2.3",
      "fe80::1%eth0",
      "[2001:db8::1]",
      "2001:db8::1::2",
      "2001:db8:1:2:3:4:5:6:7",
      "2001:db8::12345",
      "10000::1",
      "gggg::1",
    ]) {
      expect(canonicalizeCardSearchQuotaIp(invalid), invalid).toBe(invalid);
    }
  });
});
