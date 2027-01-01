import { describe, expect, it } from "vitest";

import {
  isRetiredGlossaryId,
  isRetiredGlossaryTerm,
  normalizeGlossaryKey,
} from "./glossary-hygiene.js";

describe("glossary hygiene", () => {
  it("normalizes apostrophes and punctuation to the stored glossary key", () => {
    expect(normalizeGlossaryKey("Boss's Orders")).toBe("bosss-orders");
    expect(normalizeGlossaryKey("Boss’d")).toBe("bossd");
  });

  it("recognizes retired ids and terms", () => {
    expect(isRetiredGlossaryId("bosss-orders")).toBe(true);
    expect(isRetiredGlossaryTerm("Boss's Orders")).toBe(true);
    expect(isRetiredGlossaryTerm("gusting")).toBe(false);
  });
});
