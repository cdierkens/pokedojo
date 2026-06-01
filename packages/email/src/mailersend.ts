import { Context, Effect } from "effect";

import type { MailerSendApiError, MailerSendRateLimitError } from "./errors.js";

export interface MailerSendClient {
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
