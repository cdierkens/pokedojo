export { EmailRenderError, MailerSendApiError, MailerSendRateLimitError } from "./errors.js";
export { MailerSendClientLive } from "./mailersend-live.js";
export { MailerSendClient, MailerSendConfig } from "./mailersend.js";
export type {
  MailerSendClient as MailerSendClientInterface,
  SendBulkOptions,
  SendBulkRecipient,
  SendEmailOptions,
} from "./mailersend.js";
export {
  buildNewsletterBulkMessages,
  buildNewsletterUnsubscribeUrl,
  newsletterSubject,
} from "./newsletter-batch.js";
export type { NewsletterBulkMessage } from "./newsletter-batch.js";
export { renderDraftReadyEmail, type RenderedDraftReadyEmail, renderEditionEmail } from "./render.js";
export {
  DraftReadyEmail,
  type DraftReadyEmailProps,
  draftReadySubject,
} from "./templates/draft-ready.js";
export { NewsletterEditionEmail } from "./templates/newsletter-edition.js";
