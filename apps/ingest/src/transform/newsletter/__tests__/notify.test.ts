import type {
  MailerSendClientInterface,
  SendEmailOptions,
} from "@pokedojo/email";

import {
  EmailRenderError,
  MailerSendApiError,
  MailerSendRateLimitError,
} from "@pokedojo/email";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { DraftApprovalEdition } from "../notify.js";

import { makeDraftApprovalNotifier } from "../notify.js";

const EDITION: DraftApprovalEdition = {
  id: "2026-12-25",
  sections: [
    { stories: [{}, {}, {}] },
    { stories: [{}, {}] },
  ],
};

const VALID_CONFIG = {
  apiKey: "test-api-key",
  fromEmail: "newsletter@example.com",
  fromName: "PokeDojo",
};

const VALID_RECIPIENT = { recipientEmail: "alerts@example.com" };

function makeFakeClient(
  sendResult: Effect.Effect<
    { messageId: string },
    MailerSendApiError | MailerSendRateLimitError
  > = Effect.succeed({ messageId: "msg-1" }),
) {
  const calls: SendEmailOptions[] = [];
  const client: MailerSendClientInterface = {
    sendBulk: () => Effect.succeed({ bulkEmailId: "bulk-unused" }),
    sendEmail: (opts) => {
      calls.push(opts);
      return sendResult;
    },
  };
  return { calls, client };
}

describe("DraftApprovalNotifier", () => {
  it("sends one email with the minimal facts and publish command", async () => {
    const { calls, client } = makeFakeClient();
    const notifier = makeDraftApprovalNotifier({
      mailerClient: client,
      mailerConfig: VALID_CONFIG,
      recipient: VALID_RECIPIENT,
    });

    expect(notifier.enabled).toBe(true);
    await Effect.runPromise(notifier.notifyDraftReady(EDITION));

    expect(calls).toHaveLength(1);
    const sent = calls[0];
    expect(sent?.to).toEqual([{ email: "alerts@example.com" }]);
    expect(sent?.subject).toBe("Dojo Dispatch 2026-12-25 draft ready for approval");
    for (const body of [
      sent?.text ?? "",
      (sent?.html ?? "").replaceAll("<!-- -->", ""),
    ]) {
      expect(body).toContain("Edition: 2026-12-25");
      expect(body).toContain("Sections: 2");
      expect(body).toContain("Stories: 5");
      expect(body).toContain("pnpm ops newsletter publish 2026-12-25");
    }
  });

  it("returns a config error without calling MailerSend when config is missing", async () => {
    const cases = [
      { ...VALID_CONFIG, apiKey: "" },
      { ...VALID_CONFIG, fromEmail: "  " },
    ];
    for (const mailerConfig of cases) {
      const { calls, client } = makeFakeClient();
      const notifier = makeDraftApprovalNotifier({
        mailerClient: client,
        mailerConfig,
        recipient: VALID_RECIPIENT,
      });

      const result = await Effect.runPromise(
        Effect.either(notifier.notifyDraftReady(EDITION)),
      );

      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(result.left._tag).toBe("DraftApprovalNotificationError");
        expect(result.left.kind).toBe("config");
        expect(result.left.editionId).toBe("2026-12-25");
      }
      expect(calls).toHaveLength(0);
    }

    const { calls, client } = makeFakeClient();
    const notifier = makeDraftApprovalNotifier({
      mailerClient: client,
      mailerConfig: VALID_CONFIG,
      recipient: { recipientEmail: " " },
    });
    const result = await Effect.runPromise(Effect.either(notifier.notifyDraftReady(EDITION)));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left.kind).toBe("config");
    }
    expect(calls).toHaveLength(0);
  });

  it("returns a render error without calling MailerSend", async () => {
    const { calls, client } = makeFakeClient();
    const notifier = makeDraftApprovalNotifier({
      mailerClient: client,
      mailerConfig: VALID_CONFIG,
      recipient: VALID_RECIPIENT,
      renderEmail: () =>
        Effect.fail(new EmailRenderError({ message: "render failed" })),
    });

    const result = await Effect.runPromise(Effect.either(notifier.notifyDraftReady(EDITION)));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left.kind).toBe("render");
      expect(result.left.editionId).toBe("2026-12-25");
      expect(result.left.cause).toBeInstanceOf(EmailRenderError);
    }
    expect(calls).toHaveLength(0);
  });

  it("maps provider failures to a provider error", async () => {
    const providerErrors = [
      new MailerSendApiError({ message: "provider down", statusCode: 500 }),
      new MailerSendRateLimitError({ retryAfter: 60 }),
    ];

    for (const providerError of providerErrors) {
      const { calls, client } = makeFakeClient(Effect.fail(providerError));
      const notifier = makeDraftApprovalNotifier({
        mailerClient: client,
        mailerConfig: VALID_CONFIG,
        recipient: VALID_RECIPIENT,
      });

      const result = await Effect.runPromise(
        Effect.either(notifier.notifyDraftReady(EDITION)),
      );

      expect(calls).toHaveLength(1);
      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(result.left._tag).toBe("DraftApprovalNotificationError");
        expect(result.left.kind).toBe("provider");
        expect(result.left.editionId).toBe("2026-12-25");
        expect(result.left.cause).toBe(providerError);
      }
    }
  });
});
