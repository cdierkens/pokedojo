#!/usr/bin/env npx tsx
/**
 * CLI script to send a newsletter edition to all MailerSend recipients.
 *
 * Usage:
 *   npx tsx scripts/send-newsletter.mts <editionId> [--dry-run]
 *
 * Loads environment from apps/web/.env automatically.
 * The --dry-run flag renders the email and lists recipients without sending.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Load .env from apps/web/.env (same file the dev server uses)
const envPath = resolve(import.meta.dirname, "../apps/web/.env");
try {
  const envFile = readFileSync(envPath, "utf-8");
  for (const line of envFile.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
} catch {
  // .env not found — rely on environment variables
}

import { Effect, Layer } from "effect";

import { NewsletterQueries, NewsletterQueriesLive } from "@pokedojo/db";
import {
  MailerSendClient,
  MailerSendClientLive,
  MailerSendConfig,
  renderEditionEmail,
} from "@pokedojo/email";

const editionId = process.argv[2];
const dryRun = process.argv.includes("--dry-run");

if (!editionId) {
  process.stderr.write("Usage: npx tsx scripts/send-newsletter.mts <editionId> [--dry-run]\n");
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

  yield* Effect.logInfo(`Fetching edition: ${editionId}`);
  const edition = yield* queries.getEdition(editionId);

  if (edition.status === "sent") {
    yield* Effect.logWarning("This edition has already been sent. Aborting.");
    return;
  }

  yield* Effect.logInfo("Rendering email template...");
  const { html, text } = yield* renderEditionEmail(edition);
  yield* Effect.logInfo(`Rendered: ${String(html.length)} chars HTML, ${String(text.length)} chars text`);

  yield* Effect.logInfo("Fetching recipients from MailerSend...");
  const recipients = yield* mailerSend.listRecipients();
  yield* Effect.logInfo(`Found ${String(recipients.length)} recipients`);

  if (recipients.length === 0) {
    yield* Effect.logWarning("No recipients found. Aborting.");
    return;
  }

  if (dryRun) {
    yield* Effect.logInfo("[DRY RUN] Would send to:");
    for (const r of recipients.slice(0, 10)) {
      yield* Effect.logInfo(`  - ${r.email}`);
    }
    if (recipients.length > 10) {
      yield* Effect.logInfo(`  ... and ${String(recipients.length - 10)} more`);
    }
    yield* Effect.logInfo("[DRY RUN] No emails sent.");
    return;
  }

  // Send in batches of 50
  const batchSize = 50;
  let sent = 0;
  for (let i = 0; i < recipients.length; i += batchSize) {
    const batch = recipients.slice(i, i + batchSize).map((r) => ({ email: r.email }));
    yield* mailerSend.sendEmail({
      html,
      subject: `⚡ PokeDojo Weekly — ${editionId}`,
      text,
      to: batch,
    });
    sent += batch.length;
    yield* Effect.logInfo(`Sent batch: ${String(sent)}/${String(recipients.length)}`);
  }

  yield* queries.updateEditionStatus(editionId, "sent", new Date().toISOString());
  yield* Effect.logInfo(`✅ Done! Newsletter sent to ${String(recipients.length)} recipients.`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(NewsletterQueriesLive),
    Effect.provide(MailerSendLive),
  ),
).catch((err: unknown) => {
  process.stderr.write(`Fatal error: ${String(err)}\n`);
  process.exit(1);
});
