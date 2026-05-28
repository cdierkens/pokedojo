import { describe, expect, it } from "vitest";

import { promptHash } from "../prompt-hash.js";

describe("promptHash", () => {
  it("produces a consistent SHA-256 for the same input", () => {
    const hash1 = promptHash("Extract turns from transcript");
    const hash2 = promptHash("Extract turns from transcript");
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64);
  });

  it("produces different hashes for different inputs", () => {
    const hash1 = promptHash("prompt A");
    const hash2 = promptHash("prompt B");
    expect(hash1).not.toBe(hash2);
  });
});
