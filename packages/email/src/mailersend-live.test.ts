import { Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MailerSendClientLive } from "./mailersend-live.js";
import { MailerSendClient, MailerSendConfig } from "./mailersend.js";

const fetchMock = vi.fn<typeof fetch>();

const configLayer = Layer.succeed(MailerSendConfig, {
  apiKey: "test-api-key",
  fromEmail: "newsletter@example.com",
  fromName: "PokeDojo",
});

const clientLayer = MailerSendClientLive.pipe(Layer.provide(configLayer));

describe("MailerSend bulk payload", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts each recipient's rendered html and text with the shared subject", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ bulk_email_id: "bulk-123" }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* MailerSendClient;
        return yield* client.sendBulk({
          recipients: [
            { email: "a@example.com", html: "<p>first unsubscribe</p>", text: "first text" },
            { email: "b@example.com", html: "<p>second unsubscribe</p>", text: "second text" },
          ],
          subject: "⚡ Dojo Dispatch: 2026-12-19",
        });
      }).pipe(Effect.provide(clientLayer)),
    );

    expect(result).toEqual({ bulkEmailId: "bulk-123" });
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe("https://api.mailersend.com/v1/bulk-email");
    const init = call?.[1];
    expect(init?.method).toBe("POST");
    expect(typeof init?.body).toBe("string");
    if (typeof init?.body !== "string") return;

    expect(JSON.parse(init.body)).toEqual([
      {
        from: { email: "newsletter@example.com", name: "PokeDojo" },
        html: "<p>first unsubscribe</p>",
        subject: "⚡ Dojo Dispatch: 2026-12-19",
        text: "first text",
        to: [{ email: "a@example.com" }],
      },
      {
        from: { email: "newsletter@example.com", name: "PokeDojo" },
        html: "<p>second unsubscribe</p>",
        subject: "⚡ Dojo Dispatch: 2026-12-19",
        text: "second text",
        to: [{ email: "b@example.com" }],
      },
    ]);
  });
});
