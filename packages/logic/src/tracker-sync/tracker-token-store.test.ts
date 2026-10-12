import { describe, expect, it } from "vitest";

import {
  isWellFormedTrackerToken,
  rateWindowKey,
  secondsUntilWindowEnd,
  shouldTouchLastUsed,
} from "./tracker-token-store.js";

const HOUR = 3_600_000;

describe("tracker token helpers", () => {
  it("accepts only pdj_ + 43 base64url characters", () => {
    expect(isWellFormedTrackerToken(`pdj_${"A".repeat(21)}_-${"9".repeat(20)}`)).toBe(true);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(42)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(44)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdk_${"a".repeat(43)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(42)}=`)).toBe(false);
    expect(isWellFormedTrackerToken("")).toBe(false);
  });

  it("keys rate windows by UTC hour as yyyymmddhh", () => {
    expect(rateWindowKey(Date.UTC(2026, 9, 12, 14, 30))).toBe("2026101214");
    expect(rateWindowKey(Date.UTC(2026, 0, 2, 3, 59, 59))).toBe("2026010203");
  });

  it("counts seconds to the end of the current hour window", () => {
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 30))).toBe(1800);
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 0))).toBe(3600);
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 59, 59, 500))).toBe(1);
  });

  it("touches lastUsedAt only when never used or more than an hour old", () => {
    const now = Date.UTC(2026, 9, 12, 14, 30);
    expect(shouldTouchLastUsed(null, now)).toBe(true);
    expect(shouldTouchLastUsed(now - HOUR, now)).toBe(false);
    expect(shouldTouchLastUsed(now - HOUR - 1, now)).toBe(true);
    expect(shouldTouchLastUsed(now - 60_000, now)).toBe(false);
  });
});
