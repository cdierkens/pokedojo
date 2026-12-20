#!/usr/bin/env npx tsx
/**
 * CLI script to send a newsletter edition to all waitlist subscribers.
 *
 * Usage:
 *   pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]
 *
 * Expects MAILERSEND_API_KEY, MAILERSEND_FROM_EMAIL, and NEWSLETTER_UNSUBSCRIBE_SECRET
 * in environment (via .envrc). Pulls subscriber list from Firestore waitlist collection.
 * Each recipient gets a unique signed unsubscribe link in the footer.
 * The --dry-run flag renders a preview and lists recipients without sending.
 */
import { Effect, Layer } from "effect";

import { listWaitlistEmails, NewsletterQueries, NewsletterQueriesLive, ScopedDb, ScopedDbLive } from "@pokedojo/db";
import {
  buildNewsletterBulkMessages,
  MailerSendClient,
  MailerSendClientLive,
  MailerSendConfig,
  newsletterSubject,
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

if (!process.env.MAILERSEND_FROM_EMAIL) {
  process.stderr.write("Error: MAILERSEND_FROM_EMAIL environment variable is required\n");
  process.exit(1);
}

const unsubscribeSecret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET;
if (!unsubscribeSecret) {
  process.stderr.write("Error: NEWSLETTER_UNSUBSCRIBE_SECRET environment variable is required\n");
  process.exit(1);
}

const MailerSendConfigLive = Layer.succeed(MailerSendConfig, {
  apiKey: process.env.MAILERSEND_API_KEY,
  fromEmail: process.env.MAILERSEND_FROM_EMAIL,
  fromName: "PokeDojo",
});

const MailerSendLive = MailerSendClientLive.pipe(Layer.provide(MailerSendConfigLive));

const program = Effect.gen(function* () {
  const queries = yield* NewsletterQueries;
  const mailerSend = yield* MailerSendClient;
  const scopedDb = yield* ScopedDb;

  // Environment guard — log which DB we're targeting
  const env = process.env.POKEDOJO_ENV ?? "dev";
  yield* Effect.logInfo(`Environment: ${env}`);

  if (!dryRun && env !== "prod") {
    yield* Effect.logWarning("⚠️  Not running in prod! Set POKEDOJO_ENV=prod for real sends.");
    yield* Effect.logWarning("Continuing anyway — MailerSend suppression will filter test addresses.");
  }

  yield* Effect.logInfo(`Fetching edition: ${editionId}`);
  const edition = yield* queries.getEdition(editionId);

  // Status guard — only send approved editions
  if (edition.status === "sent") {
    yield* Effect.logWarning("This edition has already been sent. Aborting.");
    return;
  }
  if (edition.status !== "approved" && !dryRun) {
    yield* Effect.logWarning(`Edition status is "${edition.status}" — must be "approved" to send. Aborting.`);
    return;
  }

  yield* Effect.logInfo("Fetching subscribers from Firestore...");
  const emails = yield* listWaitlistEmails(scopedDb);
  yield* Effect.logInfo(`Found ${String(emails.length)} subscribers (deduplicated + validated)`);

  if (emails.length === 0) {
    yield* Effect.logWarning("No subscribers found. Aborting.");
    return;
  }

  if (dryRun) {
    yield* Effect.logInfo("Rendering preview email...");
    const preview = yield* buildNewsletterBulkMessages(edition, emails.slice(0, 1), unsubscribeSecret);
    const firstMessage = preview[0];
    if (firstMessage !== undefined) {
      yield* Effect.logInfo(
        `Rendered: ${String(firstMessage.html.length)} chars HTML, ${String(firstMessage.text.length)} chars text`,
      );
    }
    yield* Effect.logInfo(`Subject: ${newsletterSubject(editionId)}`);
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

  // Mark as sending to prevent duplicate sends from concurrent runs
  yield* queries.updateEditionStatus(editionId, "sending");
  yield* Effect.logInfo("Edition marked as 'sending'");

  // Send via bulk endpoint — each recipient gets their own individual email
  // MailerSend bulk accepts up to 500 messages per request
  const batchSize = 500;
  let sent = 0;
  for (let i = 0; i < emails.length; i += batchSize) {
    const batchEmails = emails.slice(i, i + batchSize);
    const messages = yield* buildNewsletterBulkMessages(edition, batchEmails, unsubscribeSecret);
    const result = yield* mailerSend.sendBulk({
      recipients: messages.map((message) => ({
        email: message.email,
        html: message.html,
        text: message.text,
      })),
      subject: newsletterSubject(editionId),
    });
    sent += messages.length;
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
