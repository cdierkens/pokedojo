import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("Transform handler", () => {
  it(
    "module exports transformHandler",
    async () => {
      const mod = await import("../transform.js");
      expect(mod.transformHandler).toBeDefined();
    },
    // The transform module pulls in the full pipeline graph; first import is
    // slow under a fully parallel test run, so give it extra headroom.
    30_000,
  );

  it("wires format-window to a sink-backed pipeline", () => {
    const source = readFileSync(fileURLToPath(new URL("../transform.ts", import.meta.url)), "utf8");
    expect(source).toContain("createFormatWindowPipelineWithSink");
    expect(source).toContain('"format-window": createFormatWindowPipelineWithSink(firestoreClient.db)');
  });

  it("wires matchup-baseline to a sink-backed pipeline", () => {
    const source = readFileSync(fileURLToPath(new URL("../transform.ts", import.meta.url)), "utf8");
    expect(source).toContain("createMatchupBaselinePipelineWithSink");
    expect(source).toContain('"matchup-baseline": createMatchupBaselinePipelineWithSink(firestoreClient.db)');
  });

  it("wires card-normalizer to a sink-backed pipeline", () => {
    const source = readFileSync(fileURLToPath(new URL("../transform.ts", import.meta.url)), "utf8");
    expect(source).toContain("createCardNormalizerSink");
    expect(source).toContain('"card-normalizer": makeCardNormalizerPipeline(createCardNormalizerSink(firestoreClient.db))');
  });

  it("wires newsletter to the Draft Ready notifier", () => {
    const source = readFileSync(fileURLToPath(new URL("../transform.ts", import.meta.url)), "utf8");
    expect(source).toContain("DraftApprovalNotifier");
    expect(source).toContain("DraftApprovalNotifierLive");
    expect(source).toContain("createNewsletterPipeline(firestoreClient.db, notifier)");
  });
});
