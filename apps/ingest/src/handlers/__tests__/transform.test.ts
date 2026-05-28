import { describe, expect, it } from "vitest";

describe("Transform handler", () => {
  it("module exports transformHandler", async () => {
    const mod = await import("../transform.js");
    expect(mod.transformHandler).toBeDefined();
  });
});
