#!/usr/bin/env npx tsx
/**
 * CLI script to send a newsletter edition to all waitlist subscribers.
 *
 * Usage:
 *   pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]
 *
 * Expects MAILERSEND_API_KEY and MAILERSEND_FROM_EMAIL in environment (via .envrc).
 * Pulls subscriber list from Firestore waitlist collection.
 * MailerSend handles unsubscribe suppression automatically at send time.
 * The --dry-run flag renders the email and lists recipients without sending.
 */
import { Effect, Layer } from "effect";

import { listWaitlistEmails, NewsletterQueries, NewsletterQueriesLive, ScopedDb, ScopedDbLive } from "@pokedojo/db";
import {
  MailerSendClient,
  MailerSendClientLive,
  MailerSendConfig,
  renderEditionEmail,
} from "@pokedojo/email";

const editionId = process.argv[2];
const dryRun = process.argv.includes("--dry-run");

if (!editionId) {
  process.stderr.write("Usage: pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]\n");
  process.exit(1);
}

if (!process.env.MAILERSEND_API_KEY) {
  process.stderr.write("Error: MAILERSEND_API_KEY environment variable is required\n");
  process.exit(1);
}

const MailerSendConfigLive = Layer.succeed(MailerSendConfig, {
  apiKey: process.env.MAILERSEND_API_KEY,
  fromEmail: process.env.MAILERSEND_FROM_EMAIL ?? "newsletter@mail.pokedojo.pro",
  fromName: "PokeDojo",
});

const MailerSendLive = MailerSendClientLive.pipe(Layer.provide(MailerSendConfigLive));

const program = Effect.gen(function* () {
  const queries = yield* NewsletterQueries;
  const mailerSend = yield* MailerSendClient;
  const scopedDb = yield* ScopedDb;

  yield* Effect.logInfo(`Fetching edition: ${editionId}`);
  const edition = yield* queries.getEdition(editionId);

  if (edition.status === "sent") {
    yield* Effect.logWarning("This edition has already been sent. Aborting.");
    return;
  }

  yield* Effect.logInfo("Rendering email template...");
  const { html, text } = yield* renderEditionEmail(edition);
  yield* Effect.logInfo(`Rendered: ${String(html.length)} chars HTML, ${String(text.length)} chars text`);

  yield* Effect.logInfo("Fetching subscribers from Firestore...");
  const emails = yield* listWaitlistEmails(scopedDb);
  yield* Effect.logInfo(`Found ${String(emails.length)} subscribers`);

  if (emails.length === 0) {
    yield* Effect.logWarning("No subscribers found. Aborting.");
    return;
  }

  if (dryRun) {
    yield* Effect.logInfo("[DRY RUN] Would send to:");
    for (const email of emails.slice(0, 10)) {
      yield* Effect.logInfo(`  - ${email}`);
    }
    if (emails.length > 10) {
      yield* Effect.logInfo(`  ... and ${String(emails.length - 10)} more`);
    }
    yield* Effect.logInfo("[DRY RUN] No emails sent.");
    return;
  }

  // Send via bulk endpoint — each recipient gets their own individual email
  // MailerSend bulk accepts up to 500 messages per request
  const batchSize = 500;
  let sent = 0;
  for (let i = 0; i < emails.length; i += batchSize) {
    const batch = emails.slice(i, i + batchSize).map((email) => ({ email }));
    const result = yield* mailerSend.sendBulk({
      html,
      recipients: batch,
      subject: `⚡ PokeDojo Weekly — ${editionId}`,
      text,
    });
    sent += batch.length;
    yield* Effect.logInfo(`Sent batch: ${String(sent)}/${String(emails.length)} (bulk_email_id: ${result.bulkEmailId})`);
  }

  yield* queries.updateEditionStatus(editionId, "sent", new Date().toISOString());
  yield* Effect.logInfo(`✅ Done! Newsletter sent to ${String(emails.length)} subscribers.`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(NewsletterQueriesLive),
    Effect.provide(MailerSendLive),
    Effect.provide(ScopedDbLive),
  ),
).catch((err: unknown) => {
  process.stderr.write(`Fatal error: ${String(err)}\n`);
  process.exit(1);
});
