import { HttpServerResponse } from "@effect/platform";
import { MailerSendApiError, MailerSendConfig } from "@pokedojo/email";
import { Effect, Logger } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DraftApprovalNotificationError, DraftApprovalRecipientConfig } from "../../transform/newsletter/notify.js";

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
    expect(source).toContain('"newsletter": createNewsletterPipeline(firestoreClient.db, notifier)');
    expect(source).toContain("Effect.provide(DraftApprovalNotifierLive)");
    expect(source).toContain("Effect.provide(MailerSendClientLive)");
    expect(source).toContain("Effect.provide(MailerSendConfigFromEnv)");
    expect(source).toContain("Effect.provide(ApprovalRecipientFromEnv)");
  });

  it("builds MailerSend config from environment values", async () => {
    const { createMailerSendConfigLayer } = await import("../transform.js");
    const config = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* MailerSendConfig;
      }).pipe(
        Effect.provide(
          createMailerSendConfigLayer({
            MAILERSEND_API_KEY: "test-key",
            MAILERSEND_FROM_EMAIL: "newsletter@example.com",
          }),
        ),
      ),
    );

    expect(config).toEqual({
      apiKey: "test-key",
      fromEmail: "newsletter@example.com",
      fromName: "PokeDojo",
    });
  });

  it("builds the approval recipient from environment values", async () => {
    const { createApprovalRecipientLayer } = await import("../transform.js");
    const config = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* DraftApprovalRecipientConfig;
      }).pipe(
        Effect.provide(
          createApprovalRecipientLayer({
            NEWSLETTER_APPROVAL_EMAIL: "alerts@example.com",
          }),
        ),
      ),
    );

    expect(config).toEqual({ recipientEmail: "alerts@example.com" });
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

  it("logs the provider cause details on notification failure", async () => {
    const { handleTransformError } = await import("../transform.js");
    const logs: string[] = [];
    const captureLogger = Logger.make(({ message }) => {
      logs.push(String(message));
    });
    const error = new DraftApprovalNotificationError({
      cause: new MailerSendApiError({
        message: "MailerSend unavailable",
        statusCode: 503,
      }),
      editionId: "2026-12-25",
      kind: "provider",
      message: "provider down",
    });

    await Effect.runPromise(
      handleTransformError(error).pipe(
        Effect.provide(Logger.replace(Logger.defaultLogger, captureLogger)),
      ),
    );

    const output = logs.join("\n");
    expect(output).toContain("MailerSendApiError");
    expect(output).toContain("statusCode=503");
    expect(output).toContain("MailerSend unavailable");
  });
});
