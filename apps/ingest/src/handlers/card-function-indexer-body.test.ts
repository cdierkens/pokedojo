import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  CardFunctionIndexerBodySchema,
  resolveRulesetBody,
} from "./card-function-indexer-body.js";

const decode = (input: unknown) => Schema.decodeUnknownSync(CardFunctionIndexerBodySchema)(input);

describe("CardFunctionIndexerBodySchema", () => {
  it("accepts the canonical ruleset spelling", () => {
    expect(resolveRulesetBody(decode({ ruleset: "expanded" }))).toBe("expanded");
  });

  it("accepts the legacy format spelling", () => {
    expect(resolveRulesetBody(decode({ format: "expanded" }))).toBe("expanded");
  });

  it("prefers ruleset when both are present", () => {
    expect(resolveRulesetBody(decode({ format: "expanded", ruleset: "standard" }))).toBe("standard");
  });

  it("defaults to Standard", () => {
    expect(resolveRulesetBody(decode({}))).toBe("standard");
  });

  it("rejects an unknown ruleset", () => {
    expect(() => decode({ ruleset: "vintage" })).toThrow();
  });
});
