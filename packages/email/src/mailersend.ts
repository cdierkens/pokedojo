import { Context, Effect } from "effect";

import type { MailerSendApiError, MailerSendRateLimitError, MailerSendValidationError } from "./errors.js";

export interface MailerSendClient {
  readonly addRecipient: (opts: {
    email: string;
  }) => Effect.Effect<void, MailerSendApiError | MailerSendValidationError>;

  readonly listRecipients: () => Effect.Effect<
    readonly { email: string; id: string; }[],
    MailerSendApiError
  >;

  readonly removeRecipient: (opts: {
    email: string;
  }) => Effect.Effect<void, MailerSendApiError>;

  readonly sendEmail: (
    opts: SendEmailOptions,
  ) => Effect.Effect<{ messageId: string }, MailerSendApiError | MailerSendRateLimitError>;
}

export interface SendEmailOptions {
  readonly html: string;
  readonly subject: string;
  readonly text?: string;
  readonly to: readonly { email: string; name?: string }[];
}

export const MailerSendClient = Context.GenericTag<MailerSendClient>("@pokedojo/MailerSendClient");

export interface MailerSendConfig {
  readonly apiKey: string;
  readonly fromEmail: string;
  readonly fromName: string;
}

export const MailerSendConfig = Context.GenericTag<MailerSendConfig>("@pokedojo/MailerSendConfig");
