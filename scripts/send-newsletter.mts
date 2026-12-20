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

import {
  formatNewsletterSendResult,
  runSendNewsletterScript,
} from "./lib/newsletter-send.js";

const program = runSendNewsletterScript(process.argv.slice(2), process.env);

if (program === null) {
  process.stderr.write("Usage: pnpm tsx scripts/send-newsletter.mts <editionId> [--dry-run]\n");
  process.exit(1);
}

Effect.runPromise(program)
  .then((result) => {
    process.stdout.write(`${formatNewsletterSendResult(result)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`Fatal error: ${String(error)}\n`);
    process.exit(1);
  });
