import { HttpServerResponse } from "@effect/platform";
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DraftApprovalNotificationError } from "../../transform/newsletter/notify.js";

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

  it("maps a notification failure to HTTP 500 with structured details", async () => {
    const { handleTransformError } = await import("../transform.js");
    const error = new DraftApprovalNotificationError({
      editionId: "2026-12-25",
      kind: "provider",
      message: "provider down",
    });

    const response = await Effect.runPromise(handleTransformError(error));
    const webResponse = HttpServerResponse.toWeb(response);

    expect(webResponse.status).toBe(500);
    await expect(webResponse.json()).resolves.toEqual({
      editionId: "2026-12-25",
      error: "provider down",
      kind: "provider",
      tag: "DraftApprovalNotificationError",
    });
  });
});
