import type { NewsletterEditionDoc } from "@pokedojo/db";
import type { NewsletterBulkMessage } from "@pokedojo/email";

import {
  listWaitlistEmails,
  NewsletterQueries,
  NewsletterQueriesLive,
  ScopedDb,
  ScopedDbLive,
} from "@pokedojo/db";
import {
  buildNewsletterBulkMessages,
  MailerSendApiError,
  MailerSendClient,
  MailerSendClientLive,
  MailerSendConfig,
  MailerSendRateLimitError,
  newsletterSubject,
} from "@pokedojo/email";
import { isPublishedEdition } from "@pokedojo/logic";
import { Data, Effect, Either, Layer } from "effect";

export interface NewsletterSendDryRunResult {
  readonly batchCount: number;
  readonly editionId: string;
  readonly htmlLength: number;
  readonly kind: "dry-run";
  readonly recipientCount: number;
  readonly subject: string;
  readonly textLength: number;
}

export type NewsletterSendFailureKind =
  | "ambiguous"
  | "config"
  | "definitive-rejection"
  | "infrastructure"
  | "partial"
  | "prerequisite"
  | "render";

export type NewsletterSendResult = NewsletterSendDryRunResult | NewsletterSendSentResult;

export interface NewsletterSendSentResult {
  readonly batchCount: number;
  readonly batchEmailIds: readonly string[];
  readonly editionId: string;
  readonly kind: "sent";
  readonly recipientCount: number;
  readonly sentAt: string;
  readonly subject: string;
}

export interface ResolveNewsletterOptions {
  readonly confirm: boolean;
  readonly editionId: string;
  readonly now?: Date;
  readonly status: ResolveStatus;
}

export interface ResolveNewsletterResult {
  readonly editionId: string;
  readonly kind: "resolved";
  readonly sentAt?: string;
  readonly status: ResolveStatus;
  readonly warning: string;
}

export type ResolveStatus = "approved" | "sent";

export interface SendNewsletterOptions {
  readonly batchSize?: number;
  readonly buildMessages?: typeof buildNewsletterBulkMessages;
  readonly confirm: boolean;
  readonly editionId: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now?: Date;
}

export class NewsletterSendError extends Data.TaggedError("NewsletterSendError")<{
  readonly acceptedBatches: number;
  readonly acceptedRecipients: number;
  readonly cause?: unknown;
  readonly editionId: string;
  readonly kind: NewsletterSendFailureKind;
  readonly message: string;
  readonly recipientCount: number;
}> {
  toString() {
    return this.message;
  }
}

export function parseSendScriptArgs(
  args: readonly string[],
): null | { readonly confirm: boolean; readonly editionId: string } {
  const editionId = args.find((arg) => !arg.startsWith("--"));
  if (editionId === undefined) return null;
  return { confirm: !args.includes("--dry-run"), editionId };
}

export function runNewsletterSend(
  options: SendNewsletterOptions,
): Effect.Effect<NewsletterSendResult, NewsletterSendError> {
  const mailerConfig = Layer.succeed(MailerSendConfig, {
    apiKey: options.env.MAILERSEND_API_KEY ?? "",
    fromEmail: options.env.MAILERSEND_FROM_EMAIL ?? "",
    fromName: "PokeDojo",
  });
  const mailerSendLive = MailerSendClientLive.pipe(Layer.provide(mailerConfig));
  return sendNewsletter(options).pipe(
    Effect.provide(NewsletterQueriesLive),
    Effect.provide(ScopedDbLive),
    Effect.provide(mailerSendLive),
  );
}

export function runSendNewsletterScript(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  runSend: (
    options: SendNewsletterOptions,
  ) => Effect.Effect<NewsletterSendResult, NewsletterSendError> = runNewsletterSend,
): Effect.Effect<NewsletterSendResult, NewsletterSendError> | null {
  const parsed = parseSendScriptArgs(args);
  if (parsed === null) return null;
  return runSend({ confirm: parsed.confirm, editionId: parsed.editionId, env });
}

export const RESOLVE_WARNING =
  "Before resolving, check MailerSend to confirm which batches and recipients were delivered.";

const DEFAULT_BATCH_SIZE = 500;

interface FailureDetails {
  readonly acceptedBatches?: number;
  readonly acceptedRecipients?: number;
  readonly cause?: unknown;
  readonly recipientCount?: number;
}

export function formatNewsletterSendResult(result: NewsletterSendResult): string {
  if (result.kind === "dry-run") {
    return [
      `[dry-run] Edition: ${result.editionId}`,
      `Subject: ${result.subject}`,
      `Recipients: ${String(result.recipientCount)}`,
      `Batches: ${String(result.batchCount)}`,
      `Rendered preview: ${String(result.htmlLength)} chars HTML, ${String(result.textLength)} chars text`,
      "No emails sent. Pass --confirm to send.",
    ].join("\n");
  }

  return [
    `Sent edition ${result.editionId} to ${String(result.recipientCount)} recipient(s) in ${String(result.batchCount)} batch(es) at ${result.sentAt}.`,
    `Subject: ${result.subject}`,
    `Batch IDs: ${result.batchEmailIds.join(", ")}`,
  ].join("\n");
}

export function formatResolveResult(result: ResolveNewsletterResult): string {
  const suffix = result.sentAt === undefined ? "" : ` at ${result.sentAt}`;
  return [
    `Warning: ${result.warning}`,
    `Resolved edition ${result.editionId} to ${result.status}${suffix}.`,
    "No email was sent.",
  ].join("\n");
}

export function resolveNewsletter(
  options: ResolveNewsletterOptions,
): Effect.Effect<ResolveNewsletterResult, NewsletterSendError, NewsletterQueries> {
  return Effect.gen(function* () {
    if (!options.confirm) {
      return yield* Effect.fail(
        sendFailure(
          "prerequisite",
          options.editionId,
          `Resolving edition "${options.editionId}" requires --confirm.`,
        ),
      );
    }

    const edition = yield* loadEdition(options.editionId);
    if (edition.status !== "sending") {
      return yield* Effect.fail(
        sendFailure(
          "prerequisite",
          options.editionId,
          `Edition "${options.editionId}" has status "${edition.status}"; resolve only works on editions in "sending".`,
        ),
      );
    }

    const queries = yield* NewsletterQueries;
    const sentAt = options.status === "sent" ? (options.now ?? new Date()).toISOString() : undefined;
    yield* queries.transitionEditionStatus(options.editionId, "sending", options.status, sentAt).pipe(
      Effect.mapError((error) => {
        if (error._tag === "EditionStatusConflictError") {
          return sendFailure(
            "prerequisite",
            options.editionId,
            `Could not resolve edition "${options.editionId}" to "${options.status}": ${String(error)}`,
            { cause: error },
          );
        }
        return sendFailure(
          "infrastructure",
          options.editionId,
          `Failed to resolve edition "${options.editionId}" to "${options.status}": ${String(error)}`,
          { cause: error },
        );
      }),
    );

    return {
      editionId: options.editionId,
      kind: "resolved",
      sentAt,
      status: options.status,
      warning: RESOLVE_WARNING,
    };
  });
}

export function sendNewsletter(
  options: SendNewsletterOptions,
): Effect.Effect<
  NewsletterSendResult,
  NewsletterSendError,
  MailerSendClient | NewsletterQueries | ScopedDb
> {
  return Effect.gen(function* () {
    const config = yield* readSendConfig(options.env, options.editionId);
    const queries = yield* NewsletterQueries;
    const scopedDb = yield* ScopedDb;
    const mailerSend = yield* MailerSendClient;

    const edition = yield* loadEdition(options.editionId);
    if (!isPublishedEdition(edition)) {
      return yield* Effect.fail(
        sendFailure(
          "prerequisite",
          options.editionId,
          `Edition "${options.editionId}" is not published. Run pnpm ops newsletter publish ${options.editionId} first.`,
        ),
      );
    }
    if (edition.status !== "approved") {
      return yield* Effect.fail(
        sendFailure(
          "prerequisite",
          options.editionId,
          `Edition "${options.editionId}" has status "${edition.status}" and must be approved to send.`,
        ),
      );
    }

    const emails = yield* listWaitlistEmails(scopedDb).pipe(
      Effect.mapError((error) =>
        sendFailure(
          "prerequisite",
          options.editionId,
          `Could not load subscribers: ${String(error)}`,
          { cause: error },
        ),
      ),
    );
    if (emails.length === 0) {
      return yield* Effect.fail(
        sendFailure("prerequisite", options.editionId, "No subscribed recipients found."),
      );
    }

    const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    const buildMessages = options.buildMessages ?? buildNewsletterBulkMessages;
    const subject = newsletterSubject(options.editionId);
    const batches = yield* renderBatches(
      edition,
      emails,
      config.unsubscribeSecret,
      batchSize,
      buildMessages,
    );
    const recipientCount = emails.length;
    const firstMessage = batches[0]?.[0];

    if (!options.confirm) {
      return {
        batchCount: batches.length,
        editionId: options.editionId,
        htmlLength: firstMessage?.html.length ?? 0,
        kind: "dry-run",
        recipientCount,
        subject,
        textLength: firstMessage?.text.length ?? 0,
      };
    }

    yield* queries.transitionEditionStatus(options.editionId, "approved", "sending").pipe(
      Effect.mapError((error) => {
        if (error._tag === "EditionStatusConflictError") {
          return sendFailure(
            "prerequisite",
            options.editionId,
            `Could not claim edition "${options.editionId}" for sending: ${String(error)}`,
            { cause: error, recipientCount },
          );
        }
        return sendFailure(
          "infrastructure",
          options.editionId,
          `Failed to mark edition "${options.editionId}" sending: ${String(error)}`,
          { cause: error, recipientCount },
        );
      }),
    );

    let acceptedBatches = 0;
    let acceptedRecipients = 0;
    const batchEmailIds: string[] = [];

    for (const [index, messages] of batches.entries()) {
      const result = yield* mailerSend
        .sendBulk({
          recipients: messages.map((message) => ({
            email: message.email,
            html: message.html,
            text: message.text,
          })),
          subject,
        })
        .pipe(Effect.either);

      if (Either.isLeft(result)) {
        const providerError = result.left;
        const errorText = describeProviderError(providerError);

        if (isDefinitiveProviderRejection(providerError) && acceptedBatches === 0) {
          yield* queries.transitionEditionStatus(options.editionId, "sending", "approved").pipe(
            Effect.mapError((resetError) =>
              sendFailure(
                "infrastructure",
                options.editionId,
                `MailerSend rejected batch ${String(index + 1)} (${errorText}), and resetting status to approved failed: ${String(resetError)}`,
                {
                  acceptedBatches,
                  acceptedRecipients,
                  cause: resetError,
                  recipientCount,
                },
              ),
            ),
          );
          return yield* Effect.fail(
            sendFailure(
              "definitive-rejection",
              options.editionId,
              `MailerSend rejected batch ${String(index + 1)} before acceptance (${errorText}). Status reset to approved. 0 accepted batches, 0 accepted recipients out of ${String(recipientCount)} recipients.`,
              { cause: providerError, recipientCount },
            ),
          );
        }

        const kind = acceptedBatches === 0 ? "ambiguous" : "partial";
        const message =
          acceptedBatches === 0
            ? `Send outcome is ambiguous after batch ${String(index + 1)} (${errorText}). Status left sending. 0 accepted batches, 0 accepted recipients out of ${String(recipientCount)} recipients.`
            : `Send failed after ${String(acceptedBatches)} accepted batch(es) and ${String(acceptedRecipients)} accepted recipient(s) out of ${String(recipientCount)} recipients (${errorText}). Status left sending.`;
        return yield* Effect.fail(
          sendFailure(kind, options.editionId, message, {
            acceptedBatches,
            acceptedRecipients,
            cause: providerError,
            recipientCount,
          }),
        );
      }

      acceptedBatches += 1;
      acceptedRecipients += messages.length;
      batchEmailIds.push(result.right.bulkEmailId);
    }

    const sentAt = (options.now ?? new Date()).toISOString();
    yield* queries.transitionEditionStatus(options.editionId, "sending", "sent", sentAt).pipe(
      Effect.mapError((error) =>
        sendFailure(
          "partial",
          options.editionId,
          `All ${String(acceptedBatches)} batch(es) and ${String(acceptedRecipients)} recipient(s) were accepted by MailerSend, but marking edition sent failed (${String(error)}). Status left sending; verify and run pnpm ops newsletter resolve ${options.editionId} --status sent --confirm.`,
          {
            acceptedBatches,
            acceptedRecipients,
            cause: error,
            recipientCount,
          },
        ),
      ),
    );

    return {
      batchCount: batches.length,
      batchEmailIds,
      editionId: options.editionId,
      kind: "sent",
      recipientCount,
      sentAt,
      subject,
    };
  });
}

function describeProviderError(error: MailerSendApiError | MailerSendRateLimitError): string {
  if (error._tag === "MailerSendRateLimitError") {
    return `MailerSend rate limited (retry after ${String(error.retryAfter)}s)`;
  }
  if (error.statusCode === undefined) {
    return `MailerSend API error: ${error.message}`;
  }
  return `MailerSend API error HTTP ${String(error.statusCode)}: ${error.message}`;
}

function isDefinitiveProviderRejection(
  error: MailerSendApiError | MailerSendRateLimitError,
): boolean {
  if (error._tag !== "MailerSendApiError") return false;
  const status = error.statusCode;
  if (status === undefined || status < 400 || status >= 500) return false;
  return status !== 408 && status !== 425 && status !== 429;
}

function loadEdition(
  editionId: string,
): Effect.Effect<NewsletterEditionDoc, NewsletterSendError, NewsletterQueries> {
  return Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.getEdition(editionId).pipe(
      Effect.mapError((error) =>
        sendFailure(
          "prerequisite",
          editionId,
          error._tag === "EditionNotFoundError"
            ? `Edition "${editionId}" not found.`
            : `Could not load edition "${editionId}": ${String(error)}`,
          { cause: error },
        ),
      ),
    );
  });
}

function readSendConfig(
  env: Readonly<Record<string, string | undefined>>,
  editionId: string,
): Effect.Effect<
  { readonly apiKey: string; readonly fromEmail: string; readonly unsubscribeSecret: string },
  NewsletterSendError
> {
  const apiKey = env.MAILERSEND_API_KEY ?? "";
  if (apiKey.length === 0) {
    return Effect.fail(
      sendFailure("config", editionId, "MAILERSEND_API_KEY environment variable is required"),
    );
  }
  const fromEmail = env.MAILERSEND_FROM_EMAIL ?? "";
  if (fromEmail.length === 0) {
    return Effect.fail(
      sendFailure("config", editionId, "MAILERSEND_FROM_EMAIL environment variable is required"),
    );
  }
  const unsubscribeSecret = env.NEWSLETTER_UNSUBSCRIBE_SECRET ?? "";
  if (unsubscribeSecret.length === 0) {
    return Effect.fail(
      sendFailure(
        "config",
        editionId,
        "NEWSLETTER_UNSUBSCRIBE_SECRET environment variable is required",
      ),
    );
  }
  return Effect.succeed({ apiKey, fromEmail, unsubscribeSecret });
}

function renderBatches(
  edition: NewsletterEditionDoc,
  emails: readonly string[],
  unsubscribeSecret: string,
  batchSize: number,
  buildMessages: typeof buildNewsletterBulkMessages,
): Effect.Effect<readonly (readonly NewsletterBulkMessage[])[], NewsletterSendError> {
  return Effect.gen(function* () {
    const batches: (readonly NewsletterBulkMessage[])[] = [];
    for (let index = 0; index < emails.length; index += batchSize) {
      const batchEmails = emails.slice(index, index + batchSize);
      const messages = yield* buildMessages(edition, batchEmails, unsubscribeSecret).pipe(
        Effect.mapError((error) =>
          sendFailure(
            "render",
            edition.id,
            `Failed to render newsletter email batch ${String(batches.length + 1)}: ${error.message}`,
            { cause: error, recipientCount: emails.length },
          ),
        ),
      );
      batches.push(messages);
    }
    return batches;
  });
}

function sendFailure(
  kind: NewsletterSendFailureKind,
  editionId: string,
  message: string,
  details: FailureDetails = {},
): NewsletterSendError {
  return new NewsletterSendError({
    acceptedBatches: details.acceptedBatches ?? 0,
    acceptedRecipients: details.acceptedRecipients ?? 0,
    cause: details.cause,
    editionId,
    kind,
    message,
    recipientCount: details.recipientCount ?? 0,
  });
}
