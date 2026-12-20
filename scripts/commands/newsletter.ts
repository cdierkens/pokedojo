/**
 * `pnpm ops newsletter` — Dojo Dispatch publishing workflow.
 *
 * Usage:
 *   pnpm ops newsletter list
 *   pnpm ops newsletter publish <editionId>
 *   pnpm ops newsletter backfill-published [--apply]
 */
import { Args, Command, Options } from "@effect/cli";
import {
  type NewsletterEditionDoc,
  type NewsletterFirestoreError,
  type NewsletterPublishError,
  NewsletterQueries,
  NewsletterQueriesLive,
  ScopedDbLive,
} from "@pokedojo/db";
import {
  MailerSendClientLive,
  MailerSendConfig,
} from "@pokedojo/email";
import { Effect, Layer } from "effect";

import {
  formatNewsletterSendResult,
  formatResolveResult,
  type NewsletterSendError,
  type NewsletterSendResult,
  resolveNewsletter,
  sendNewsletter,
} from "../lib/newsletter-send.js";

export interface BackfillCandidate {
  readonly id: string;
  readonly publishedAt: string;
  readonly status: NewsletterEditionDoc["status"];
}

export interface BackfillResult {
  readonly appliedCount: number;
  readonly candidates: readonly BackfillCandidate[];
}

export interface PublishNewsletterResult {
  readonly editionId: string;
  readonly publishedAt: string;
}

export function backfillPublished(
  apply: boolean,
): Effect.Effect<BackfillResult, NewsletterFirestoreError, NewsletterQueries> {
  return Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    const editions = yield* queries.listEditions();
    const candidates: BackfillCandidate[] = editions
      .filter((edition) => edition.publishedAt === undefined && edition.status !== "draft")
      .map((edition) => ({
        id: edition.id,
        publishedAt: edition.sentAt ?? edition.generatedAt,
        status: edition.status,
      }));

    if (apply) {
      yield* Effect.forEach(
        candidates,
        (candidate) => queries.setPublishedAt(candidate.id, candidate.publishedAt),
        { concurrency: 1 },
      );
    }

    return { appliedCount: apply ? candidates.length : 0, candidates };
  });
}

export function formatEditionList(editions: readonly NewsletterEditionDoc[]): string {
  const header = [
    pad("EDITION", 12),
    pad("STATUS", 9),
    pad("PUBLISHED AT", 28),
    pad("SENT AT", 28),
    pad("SECTIONS", 8),
    "STORIES",
  ].join(" ");
  const rows = editions.map((edition) => {
    const storyCount = edition.sections.reduce((total, section) => total + section.stories.length, 0);
    return [
      pad(edition.id, 12),
      pad(edition.status, 9),
      pad(edition.publishedAt ?? "-", 28),
      pad(edition.sentAt ?? "-", 28),
      pad(String(edition.sections.length), 8),
      String(storyCount),
    ].join(" ");
  });
  return [header, ...rows].join("\n");
}

export function parseSendScriptArgs(
  args: readonly string[],
): null | { readonly confirm: boolean; readonly editionId: string } {
  const editionId = args.find((arg) => !arg.startsWith("--"));
  if (editionId === undefined) return null;
  return { confirm: !args.includes("--dry-run"), editionId };
}

export function publishNewsletter(
  editionId: string,
  now: Date = new Date(),
): Effect.Effect<PublishNewsletterResult, NewsletterPublishError, NewsletterQueries> {
  return Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    const publishedAt = now.toISOString();
    yield* queries.publishEdition(editionId, publishedAt);
    return { editionId, publishedAt };
  });
}

export function runNewsletterSend(
  options: Parameters<typeof sendNewsletter>[0],
): Effect.Effect<NewsletterSendResult, NewsletterSendError> {
  const mailerConfig = Layer.succeed(MailerSendConfig, {
    apiKey: options.env.MAILERSEND_API_KEY ?? "",
    fromEmail: options.env.MAILERSEND_FROM_EMAIL ?? "",
    fromName: "PokeDojo",
  });
  const mailerSendLive = MailerSendClientLive.pipe(Layer.provide(mailerConfig));
  return sendNewsletter(options).pipe(
    Effect.provide(NewsletterQueriesLive),
    Effect.provide(ScopedDbLive),
    Effect.provide(mailerSendLive),
  );
}

function pad(value: string, width: number): string {
  return value.padEnd(width);
}

const handleError = (prefix: string) => (error: unknown) =>
  Effect.sync(() => {
    process.stderr.write(`${prefix}: ${String(error)}\n`);
    process.exitCode = 1;
  });

const listCommand = Command.make("list").pipe(
  Command.withDescription("List recent newsletter editions with status, dates, and counts"),
  Command.withHandler(() =>
    Effect.gen(function* () {
      const queries = yield* NewsletterQueries;
      const editions = yield* queries.listEditions();
      yield* Effect.sync(() => {
        process.stdout.write(`${formatEditionList(editions)}\n`);
      });
    }).pipe(
      Effect.provide(NewsletterQueriesLive),
      Effect.catchAll(handleError("Failed to list newsletter editions")),
    ),
  ),
);

const editionIdArg = Args.text({ name: "editionId" }).pipe(
  Args.withDescription("Edition id to publish (YYYY-MM-DD)"),
);

const publishCommand = Command.make("publish", { editionId: editionIdArg }).pipe(
  Command.withDescription("Publish a newsletter edition to the archive and mark it approved"),
  Command.withHandler(({ editionId }) =>
    publishNewsletter(editionId).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          process.stdout.write(
            `Published edition ${result.editionId} at ${result.publishedAt} (status approved)\n`,
          );
        }),
      ),
      Effect.provide(NewsletterQueriesLive),
      Effect.catchAll(handleError("Failed to publish newsletter edition")),
    ),
  ),
);

const applyFlag = Options.boolean("apply").pipe(
  Options.withDefault(false),
  Options.withDescription("Write missing publishedAt values; without this flag the command is a dry run"),
);

const backfillCommand = Command.make("backfill-published", { apply: applyFlag }).pipe(
  Command.withDescription("Backfill publishedAt on existing non-draft editions missing it"),
  Command.withHandler(({ apply }) =>
    backfillPublished(apply).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          if (result.candidates.length === 0) {
            process.stdout.write("No newsletter editions need publishedAt.\n");
            return;
          }

          const heading = apply
            ? `Published ${String(result.appliedCount)} newsletter edition(s):`
            : `[dry-run] ${String(result.candidates.length)} newsletter edition(s) need publishedAt:`;
          process.stdout.write(`${heading}\n`);
          for (const candidate of result.candidates) {
            process.stdout.write(
              `  ${candidate.id} -> ${candidate.publishedAt} (${candidate.status})\n`,
            );
          }
          if (!apply) {
            process.stdout.write("No changes made. Re-run with --apply to write.\n");
          }
        }),
      ),
      Effect.provide(NewsletterQueriesLive),
      Effect.catchAll(handleError("Failed to backfill newsletter publication dates")),
    ),
  ),
);

const confirmFlag = Options.boolean("confirm").pipe(
  Options.withDefault(false),
  Options.withDescription("Perform the action; without this flag send/resolve are refused"),
);

const sendCommand = Command.make("send", { confirm: confirmFlag, editionId: editionIdArg }).pipe(
  Command.withDescription("Preview or send a published approved edition to subscribers"),
  Command.withHandler(({ confirm, editionId }) =>
    runNewsletterSend({ confirm, editionId, env: process.env }).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          process.stdout.write(`${formatNewsletterSendResult(result)}\n`);
        }),
      ),
      Effect.catchAll(handleError("Failed to send newsletter edition")),
    ),
  ),
);

const RESOLVE_STATUSES = ["approved", "sent"] as const;

const resolveStatusOption = Options.choice("status", RESOLVE_STATUSES).pipe(
  Options.withDescription("Target status for the stuck edition: approved or sent"),
);

const resolveCommand = Command.make("resolve", {
  confirm: confirmFlag,
  editionId: editionIdArg,
  status: resolveStatusOption,
}).pipe(
  Command.withDescription("Resolve an edition stuck in sending after checking MailerSend"),
  Command.withHandler(({ confirm, editionId, status }) =>
    resolveNewsletter({ confirm, editionId, now: new Date(), status }).pipe(
      Effect.tap((result) =>
        Effect.sync(() => {
          process.stdout.write(`${formatResolveResult(result)}\n`);
        }),
      ),
      Effect.provide(NewsletterQueriesLive),
      Effect.catchAll(handleError("Failed to resolve newsletter edition")),
    ),
  ),
);

export const newsletterCommand = Command.make("newsletter").pipe(
  Command.withDescription("Dojo Dispatch publishing workflow"),
  Command.withSubcommands([
    listCommand,
    publishCommand,
    backfillCommand,
    sendCommand,
    resolveCommand,
  ]),
);
