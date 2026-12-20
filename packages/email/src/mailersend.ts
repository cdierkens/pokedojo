import { Context, Effect } from "effect";

import type { MailerSendApiError, MailerSendRateLimitError } from "./errors.js";

export interface MailerSendClient {
  /** Send individual emails to many recipients via the bulk endpoint. Each recipient gets their own email with personalized unsubscribe. */
  readonly sendBulk: (
    opts: SendBulkOptions,
  ) => Effect.Effect<{ bulkEmailId: string }, MailerSendApiError | MailerSendRateLimitError>;

  readonly sendEmail: (
    opts: SendEmailOptions,
  ) => Effect.Effect<{ messageId: string }, MailerSendApiError | MailerSendRateLimitError>;
}

export interface SendBulkOptions {
  readonly recipients: readonly SendBulkRecipient[];
  readonly subject: string;
}

export interface SendBulkRecipient {
  readonly email: string;
  readonly html: string;
  readonly name?: string;
  readonly text?: string;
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
