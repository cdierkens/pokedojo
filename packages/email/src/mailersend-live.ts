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

    const from = { email: config.fromEmail, name: config.fromName };

    return {
      sendBulk: (opts) =>
        Effect.gen(function* () {
          // Build one email object per recipient — each gets their own personalized delivery
          const messages = opts.recipients.map((recipient) => ({
            from,
            html: opts.html,
            subject: opts.subject,
            text: opts.text,
            to: [{ email: recipient.email, name: recipient.name }],
          }));

          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/bulk-email`, {
                body: JSON.stringify(messages),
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

          const json: unknown = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Failed to parse bulk response" }),
            try: () => response.json(),
          });

          const bulkEmailId =
            typeof json === "object" && json !== null && "bulk_email_id" in json && typeof json.bulk_email_id === "string"
              ? json.bulk_email_id
              : "unknown";

          return { bulkEmailId };
        }),

      sendEmail: (opts) =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/email`, {
                body: JSON.stringify({
                  from,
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
