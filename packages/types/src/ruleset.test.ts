import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { KNOWN_RULESET_IDS, KNOWN_RULESET_LABELS, RulesetRefSchema } from "./ruleset.js";

const decode = (input: unknown) => S.decodeUnknownSync(RulesetRefSchema)(input);

describe("RulesetRefSchema", () => {
  it("canonicalises known ids and their labels", () => {
    expect(decode({ id: " Standard " })).toEqual({ id: "standard", label: "Standard" });
    expect(decode({ id: "expanded", label: "Custom label" })).toEqual({
      id: "expanded",
      label: "Expanded",
    });
  });

  it("preserves open ids and labels", () => {
    expect(decode({ id: " trial:2024-worlds-rematch ", label: " 2024 Worlds Rematch " })).toEqual({
      id: "trial:2024-worlds-rematch",
      label: "2024 Worlds Rematch",
    });
  });

  it("defaults an open id label to null", () => {
    expect(decode({ id: "trial:regional-2026" })).toEqual({
      id: "trial:regional-2026",
      label: null,
    });
  });

  it("rejects an empty id", () => {
    expect(() => decode({ id: "   " })).toThrow();
  });
});

describe("known ruleset vocabulary", () => {
  it("includes Unlimited", () => {
    expect(KNOWN_RULESET_IDS).toEqual(["standard", "expanded", "glc", "unlimited"]);
    expect(KNOWN_RULESET_LABELS.unlimited).toBe("Unlimited");
  });
});
