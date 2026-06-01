import { Effect, Layer, Schema } from "effect";

import { MailerSendApiError, MailerSendRateLimitError, MailerSendValidationError } from "./errors.js";
import { MailerSendClient, MailerSendConfig } from "./mailersend.js";

const BASE_URL = "https://api.mailersend.com/v1";

const RecipientSchema = Schema.Struct({
  email: Schema.String,
  id: Schema.String,
});

const RecipientsResponseSchema = Schema.Struct({
  data: Schema.Array(RecipientSchema),
});

function classifyApiOnly(
  status: number,
  body: string,
): MailerSendApiError {
  return new MailerSendApiError({ message: body, statusCode: status });
}

function classifyApiOrRateLimit(
  status: number,
  body: string,
): MailerSendApiError | MailerSendRateLimitError {
  if (status === 429) {
    return new MailerSendRateLimitError({});
  }
  return new MailerSendApiError({ message: body, statusCode: status });
}

function classifyApiOrValidation(
  status: number,
  body: string,
): MailerSendApiError | MailerSendValidationError {
  if (status === 422) {
    return new MailerSendValidationError({ message: body });
  }
  return new MailerSendApiError({ message: body, statusCode: status });
}

export const MailerSendClientLive = Layer.effect(
  MailerSendClient,
  Effect.map(MailerSendConfig, (config) => {
    const headers = {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    };

    return {
      addRecipient: (opts) =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/recipients`, {
                body: JSON.stringify({ email: opts.email }),
                headers,
                method: "POST",
              }),
          });

          if (!response.ok) {
            const body = yield* Effect.tryPromise({
              catch: () => new MailerSendApiError({ message: "Failed to read error response", statusCode: response.status }),
              try: () => response.text(),
            });
            return yield* Effect.fail(classifyApiOrValidation(response.status, body));
          }
        }),

      listRecipients: () =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/recipients?limit=100`, {
                headers,
                method: "GET",
              }),
          });

          if (!response.ok) {
            const body = yield* Effect.tryPromise({
              catch: () => new MailerSendApiError({ message: "Failed to read error response", statusCode: response.status }),
              try: () => response.text(),
            });
            return yield* Effect.fail(classifyApiOnly(response.status, body));
          }

          const raw = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Failed to parse recipients response" }),
            try: () => response.json(),
          });

          const decoded = Schema.decodeUnknownSync(RecipientsResponseSchema, { onExcessProperty: "ignore" })(raw);
          return decoded.data;
        }),

      removeRecipient: (opts) =>
        Effect.gen(function* () {
          // MailerSend uses recipient ID for deletion, so find by email first
          const response = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error connecting to MailerSend" }),
            try: () =>
              fetch(`${BASE_URL}/recipients?email=${encodeURIComponent(opts.email)}`, {
                headers,
                method: "GET",
              }),
          });

          if (!response.ok) {
            const body = yield* Effect.tryPromise({
              catch: () => new MailerSendApiError({ message: "Failed to read error response", statusCode: response.status }),
              try: () => response.text(),
            });
            return yield* Effect.fail(classifyApiOnly(response.status, body));
          }

          const raw = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Failed to parse recipients response" }),
            try: () => response.json(),
          });

          const decoded = Schema.decodeUnknownSync(RecipientsResponseSchema, { onExcessProperty: "ignore" })(raw);
          const recipient = decoded.data.find((r) => r.email === opts.email);
          if (!recipient) return;

          const deleteResponse = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Network error deleting recipient" }),
            try: () =>
              fetch(`${BASE_URL}/recipients/${recipient.id}`, {
                headers,
                method: "DELETE",
              }),
          });

          if (!deleteResponse.ok) {
            const body = yield* Effect.tryPromise({
              catch: () => new MailerSendApiError({ message: "Failed to read error response", statusCode: deleteResponse.status }),
              try: () => deleteResponse.text(),
            });
            return yield* Effect.fail(classifyApiOnly(deleteResponse.status, body));
          }
        }),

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
            return yield* Effect.fail(classifyApiOrRateLimit(response.status, body));
          }

          const messageId = response.headers.get("x-message-id") ?? "unknown";
          return { messageId };
        }),
    } satisfies MailerSendClient;
  }),
);
