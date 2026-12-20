import type { NewsletterEditionDoc } from "@pokedojo/db";

import {
  NewsletterTokenError,
  normalizeNewsletterEmail,
  signNewsletterUnsubscribeToken,
} from "@pokedojo/logic";
import { Effect } from "effect";

import { EmailRenderError } from "./errors.js";
import { renderEditionEmail } from "./render.js";

export interface NewsletterBulkMessage {
  readonly email: string;
  readonly html: string;
  readonly text: string;
}

export function buildNewsletterBulkMessages(
  edition: NewsletterEditionDoc,
  emails: readonly string[],
  secret: string,
  baseUrl = "https://pokedojo.pro",
): Effect.Effect<NewsletterBulkMessage[], EmailRenderError | NewsletterTokenError> {
  return Effect.gen(function* () {
    const messages: NewsletterBulkMessage[] = [];
    for (const email of emails) {
      const normalized = normalizeNewsletterEmail(email);
      const unsubscribeUrl = yield* buildNewsletterUnsubscribeUrl(normalized, secret, baseUrl);
      const { html, text } = yield* renderEditionEmail(edition, unsubscribeUrl);
      messages.push({ email: normalized, html, text });
    }
    return messages;
  });
}

export function buildNewsletterUnsubscribeUrl(
  email: string,
  secret: string,
  baseUrl = "https://pokedojo.pro",
): Effect.Effect<string, NewsletterTokenError> {
  return signNewsletterUnsubscribeToken(email, secret).pipe(
    Effect.map((token) => `${baseUrl}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`),
  );
}

export function newsletterSubject(editionId: string): string {
  return `⚡ Dojo Dispatch: ${editionId}`;
}
