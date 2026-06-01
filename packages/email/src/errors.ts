import { Data } from "effect";

export class EmailRenderError extends Data.TaggedError("EmailRenderError")<{
  readonly message: string;
}> {}

export class MailerSendApiError extends Data.TaggedError("MailerSendApiError")<{
  readonly message: string;
  readonly statusCode?: number;
}> {}

export class MailerSendRateLimitError extends Data.TaggedError("MailerSendRateLimitError")<{
  readonly retryAfter?: number;
}> {}

export class MailerSendValidationError extends Data.TaggedError("MailerSendValidationError")<{
  readonly field?: string;
  readonly message: string;
}> {}
