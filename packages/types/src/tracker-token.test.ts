import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { TRACKER_TOKEN_SCOPE, TrackerTokenLabelSchema, TrackerTokenSchema } from "./tracker-token.js";

const record = {
  createdAt: 1_760_000_000_000,
  id: "c".repeat(64),
  label: "Gaming PC",
  lastUsedAt: null,
  scope: TRACKER_TOKEN_SCOPE,
  uid: "user-1",
};

describe("TrackerTokenSchema", () => {
  it("round-trips a never-used token record", () => {
    expect(S.decodeUnknownSync(TrackerTokenSchema)(record)).toEqual(record);
  });

  it("round-trips a used token record", () => {
    const used = { ...record, lastUsedAt: 1_760_000_360_000 };
    expect(S.decodeUnknownSync(TrackerTokenSchema)(used)).toEqual(used);
  });

  it("rejects any other scope", () => {
    expect(() => S.decodeUnknownSync(TrackerTokenSchema)({ ...record, scope: "admin" })).toThrow();
  });

  it("uses the battle-logs:write scope", () => {
    expect(TRACKER_TOKEN_SCOPE).toBe("battle-logs:write");
  });
});

describe("TrackerTokenLabelSchema", () => {
  it("trims the label", () => {
    expect(S.decodeUnknownSync(TrackerTokenLabelSchema)("  Gaming PC  ")).toBe("Gaming PC");
  });

  it("accepts 40 characters and rejects 41", () => {
    expect(S.decodeUnknownSync(TrackerTokenLabelSchema)("x".repeat(40))).toBe("x".repeat(40));
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("x".repeat(41))).toThrow();
  });

  it("rejects empty and whitespace-only labels", () => {
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("")).toThrow();
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("   ")).toThrow();
  });
});
