import { Effect, Layer } from "effect";

import { MailerSendApiError, MailerSendRateLimitError } from "./errors.js";
import { MailerSendClient, MailerSendConfig } from "./mailersend.js";

const BASE_URL = "https://api.mailersend.com/v1";

export const MailerSendClientLive = Layer.effect(
  MailerSendClient,
  Effect.map(MailerSendConfig, (config) => {
    const headers = {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    };

    return {
      sendEmail: (opts) =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/email`, {
                body: JSON.stringify({
                  from: { email: config.fromEmail, name: config.fromName },
                  html: opts.html,
                  subject: opts.subject,
                  text: opts.text,
                  to: opts.to.map((r) => ({ email: r.email, name: r.name })),
                }),
                headers,
                method: "POST",
              }),
          });

          if (!response.ok) {
            const body = yield* Effect.tryPromise({
              catch: () => new MailerSendApiError({ message: "Failed to read error response", statusCode: response.status }),
              try: () => response.text(),
            });
            if (response.status === 429) {
              return yield* Effect.fail(new MailerSendRateLimitError({}));
            }
            return yield* Effect.fail(new MailerSendApiError({ message: body, statusCode: response.status }));
          }

          const messageId = response.headers.get("x-message-id") ?? "unknown";
          return { messageId };
        }),
    } satisfies MailerSendClient;
  }),
);
