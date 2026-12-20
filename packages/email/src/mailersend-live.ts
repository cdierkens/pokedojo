import { Effect, Layer, Schedule } from "effect";

import { MailerSendApiError, MailerSendRateLimitError } from "./errors.js";
import { MailerSendClient, MailerSendConfig } from "./mailersend.js";

const BASE_URL = "https://api.mailersend.com/v1";

const DEFAULT_RETRY_AFTER = 60;

function parseRetryAfter(response: Response): number {
  const header = response.headers.get("retry-after");
  if (!header) return DEFAULT_RETRY_AFTER;
  const parsed = Number(header);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETRY_AFTER;
}

/** Retry schedule: up to 3 attempts with exponential backoff for transient failures */
const retrySchedule = Schedule.intersect(
  Schedule.recurs(3),
  Schedule.exponential("2 seconds"),
);

function isRetryable(err: MailerSendApiError | MailerSendRateLimitError): boolean {
  if (err._tag === "MailerSendRateLimitError") return true;
  if (err._tag === "MailerSendApiError" && err.statusCode !== undefined && err.statusCode >= 500) return true;
  return false;
}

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
          const messages = opts.recipients.map((recipient) => ({
            from,
            html: recipient.html,
            subject: opts.subject,
            text: recipient.text,
            to: [{ email: recipient.email, name: recipient.name }],
          }));

          const response = yield* Effect.tryPromise({
            catch: (cause) => new MailerSendApiError({ cause, message: "Network error connecting to MailerSend" }),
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
              return yield* Effect.fail(new MailerSendRateLimitError({ retryAfter: parseRetryAfter(response) }));
            }
            return yield* Effect.fail(new MailerSendApiError({ message: body, statusCode: response.status }));
          }

          const json: unknown = yield* Effect.tryPromise({
            catch: () => new MailerSendApiError({ message: "Failed to parse bulk response" }),
            try: () => response.json(),
          });

          if (typeof json !== "object" || json === null || !("bulk_email_id" in json) || typeof json.bulk_email_id !== "string") {
            return yield* Effect.fail(new MailerSendApiError({ message: `Unexpected bulk response: ${JSON.stringify(json)}`, statusCode: response.status }));
          }

          return { bulkEmailId: json.bulk_email_id };
        }).pipe(Effect.retry(Schedule.whileInput(retrySchedule, isRetryable))),

      sendEmail: (opts) =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            catch: (cause) => new MailerSendApiError({ cause, message: "Network error connecting to MailerSend" }),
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
              return yield* Effect.fail(new MailerSendRateLimitError({ retryAfter: parseRetryAfter(response) }));
            }
            return yield* Effect.fail(new MailerSendApiError({ message: body, statusCode: response.status }));
          }

          const messageId = response.headers.get("x-message-id") ?? "unknown";
          return { messageId };
        }).pipe(Effect.retry(Schedule.whileInput(retrySchedule, isRetryable))),
    } satisfies MailerSendClient;
  }),
);
