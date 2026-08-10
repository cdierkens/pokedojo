import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("Transform handler", () => {
  it("module exports transformHandler", async () => {
    const mod = await import("../transform.js");
    expect(mod.transformHandler).toBeDefined();
  });

  it("wires matchup-baseline to a sink-backed pipeline", () => {
    const source = readFileSync(fileURLToPath(new URL("../transform.ts", import.meta.url)), "utf8");
    expect(source).toContain("createMatchupBaselinePipelineWithSink");
    expect(source).toContain('"matchup-baseline": createMatchupBaselinePipelineWithSink(firestoreClient.db)');
  });
});
