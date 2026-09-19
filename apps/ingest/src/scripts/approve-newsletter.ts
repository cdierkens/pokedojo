/**
 * One-off script to flip a newsletter edition's status to "approved".
 *
 * Usage: npx tsx src/scripts/approve-newsletter.ts <editionId>
 */
import { Effect } from "effect";

import { NewsletterQueries, NewsletterQueriesLive } from "@pokedojo/db";

const editionId = process.argv[2];

if (!editionId) {
  process.stderr.write("Usage: npx tsx src/scripts/approve-newsletter.ts <editionId>\n");
  process.exit(1);
}

const program = Effect.gen(function* () {
  const queries = yield* NewsletterQueries;

  const edition = yield* queries.getEdition(editionId);
  yield* Effect.logInfo(`Current status: ${edition.status}`);

  if (edition.status === "sent" || edition.status === "sending") {
    yield* Effect.logWarning(`Edition is already "${edition.status}" — refusing to change. Aborting.`);
    return;
  }

  yield* queries.updateEditionStatus(editionId, "approved");
  yield* Effect.logInfo(`✅ Edition "${editionId}" marked as approved.`);
});

Effect.runPromise(program.pipe(Effect.provide(NewsletterQueriesLive))).catch((err: unknown) => {
  process.stderr.write(`Fatal error: ${String(err)}\n`);
  process.exit(1);
});
