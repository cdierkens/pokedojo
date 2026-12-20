#!/usr/bin/env npx tsx
/**
 * Compatibility wrapper for the old send script.
 *
 * Usage:
 *   pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]
 *
 * Delegates to the ops newsletter send workflow, preserving the documented
 * --dry-run behavior without sending or changing edition status.
 */
import { Effect } from "effect";

import { parseSendScriptArgs, runNewsletterSend } from "./commands/newsletter.js";
import { formatNewsletterSendResult } from "./lib/newsletter-send.js";

const parsed = parseSendScriptArgs(process.argv.slice(2));

if (parsed === null) {
  process.stderr.write("Usage: pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]\n");
  process.exit(1);
}

Effect.runPromise(
  runNewsletterSend({
    confirm: parsed.confirm,
    editionId: parsed.editionId,
    env: process.env,
  }),
)
  .then((result) => {
    process.stdout.write(`${formatNewsletterSendResult(result)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`Fatal error: ${String(error)}\n`);
    process.exit(1);
  });
