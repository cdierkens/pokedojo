import type { ArchetypeDetectionProfile } from "@pokedojo/logic";
import type { FormatWindowDoc } from "@pokedojo/types";

import { MAX_PENDING_SYNCED_LOGS, type SyncedLogStore, type WorkspaceStore } from "@pokedojo/logic";
import { Effect, Either, Schema } from "effect";

import type { ActionFailureReason } from "~/lib/workshop.server";

import type { InboxDeckOption } from "./inbox-loader";

import { type AssignSyncedLogOutcome, assignSyncedLogs, dismissSyncedLogs } from "./assign-synced-logs";
import { createStandardDeck, WorkshopNotFoundError } from "./mutations";

/** Inbox mutations. The route authorizes and provides the uid-scoped stores. */

const LogKeysSchema = Schema.Array(Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/u))).pipe(
  Schema.minItems(1),
  Schema.maxItems(MAX_PENDING_SYNCED_LOGS),
);

const AssignIntentSchema = Schema.Struct({
  deckId: Schema.NonEmptyString,
  intent: Schema.Literal("assign"),
  localPlayerName: Schema.optional(Schema.NonEmptyString),
  logKeys: LogKeysSchema,
});

const AssignNewDeckIntentSchema = Schema.Struct({
  deckName: Schema.optionalWith(Schema.String.pipe(Schema.maxLength(100)), { default: () => "" }),
  intent: Schema.Literal("assign-new-deck"),
  localPlayerName: Schema.optional(Schema.NonEmptyString),
  logKeys: LogKeysSchema,
});

const DismissIntentSchema = Schema.Struct({
  intent: Schema.Literal("dismiss"),
  logKeys: LogKeysSchema,
});

// A picked side belongs to one log, so it only comes with a single row.
export const InboxIntentSchema = Schema.Union(AssignIntentSchema, AssignNewDeckIntentSchema, DismissIntentSchema).pipe(
  Schema.filter((input) => input.intent === "dismiss" || input.localPlayerName === undefined || input.logKeys.length === 1),
);

export type InboxActionData = InboxActionFailure | InboxAssignSucceeded | InboxDismissSucceeded;

export interface InboxActionFailure {
  /** A deck made for this request before it failed; a retry should assign into it. */
  readonly createdDeck?: InboxDeckOption;
  readonly message: string;
  readonly ok: false;
  readonly reason: "unavailable" | ActionFailureReason;
}

export interface InboxAssignSucceeded {
  readonly deckId: string;
  readonly intent: "assign";
  readonly ok: true;
  readonly outcomes: readonly AssignSyncedLogOutcome[];
}

export interface InboxDismissSucceeded {
  readonly dismissed: number;
  readonly intent: "dismiss";
  readonly ok: true;
}

const FAILURE_STATUS: Record<InboxActionFailure["reason"], number> = {
  forbidden: 403,
  invalid: 400,
  "not-found": 404,
  "too-large": 413,
  unauthenticated: 401,
  unavailable: 503,
  unprocessable: 422,
};

export const inboxActionStatus = (result: InboxActionData): number => (result.ok ? 200 : FAILURE_STATUS[result.reason]);

export const inboxFailure = (reason: InboxActionFailure["reason"], message: string): InboxActionFailure => ({
  message,
  ok: false,
  reason,
});

export const inboxUnavailable = inboxFailure("unavailable", "PokeDojo couldn't reach its database. Try again in a moment.");

interface Failure {
  readonly _tag: string;
  readonly message: string;
}

/** Logs the outage and answers `inboxUnavailable` so the page renders it inline. */
export const recoverInboxUnavailable = (error: Failure) =>
  Effect.as(Effect.logError(`workshop inbox: ${error._tag}: ${error.message}`), inboxUnavailable);

const recoverAssign = (error: Failure) =>
  error instanceof WorkshopNotFoundError
    ? Effect.succeed(inboxFailure("not-found", "That deck is no longer in your workshop."))
    : recoverInboxUnavailable(error);

export const inboxAction = <E extends Failure>(args: {
  readonly currentWindow?: FormatWindowDoc | null;
  readonly form: FormData;
  readonly loadProfiles: Effect.Effect<readonly ArchetypeDetectionProfile[], E>;
}): Effect.Effect<InboxActionData, never, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const fields = { ...Object.fromEntries(args.form.entries()), logKeys: args.form.getAll("logKey") };
    const input = yield* Effect.either(Schema.decodeUnknown(InboxIntentSchema)(fields));
    if (Either.isLeft(input)) return inboxFailure("invalid", "That request was malformed.");
    const request = input.right;

    if (request.intent === "dismiss") {
      return yield* dismissSyncedLogs(request.logKeys).pipe(
        Effect.map((dismissed): InboxActionData => ({ dismissed, intent: "dismiss", ok: true })),
        Effect.catchAll(recoverInboxUnavailable),
      );
    }

    const rows = request.logKeys.map((logKey) => ({ localPlayerName: request.localPlayerName, logKey }));
    const assignInto = (deckId: string, profiles: readonly ArchetypeDetectionProfile[]) =>
      assignSyncedLogs({ deckId, profiles, rows }).pipe(
        Effect.map((outcomes): InboxActionData => ({ deckId, intent: "assign", ok: true, outcomes })),
        Effect.catchAll(recoverAssign),
      );

    return yield* Effect.gen(function* () {
      const profiles = yield* args.loadProfiles;
      if (request.intent === "assign") return yield* assignInto(request.deckId, profiles);
      const deck = yield* createStandardDeck(request.deckName, args.currentWindow ?? null);
      const result = yield* assignInto(deck.id, profiles);
      return result.ok ? result : { ...result, createdDeck: { id: deck.id, name: deck.name } };
    }).pipe(Effect.catchAll(recoverAssign));
  });
