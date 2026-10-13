import type { ArchetypeDetectionProfile, SyncedLogStoreError, WorkspaceStoreError } from "@pokedojo/logic";
import type { Deck, DeckVersion, SyncedLog } from "@pokedojo/types";

import { SyncedLogStore, versionAt, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Option } from "effect";

import { buildGameFromLog, resolvePlayers, WorkshopNotFoundError } from "./mutations";

/**
 * Inbox write programs: turn pending Synced logs into Games of a deck, or
 * dismiss them. Each row is independent so a bulk action partly succeeds.
 */

export type AssignSyncedLogOutcome =
  | { readonly _tag: "ambiguous"; readonly logKey: string; readonly names: readonly string[] }
  | { readonly _tag: "assigned"; readonly gameId: string; readonly logKey: string }
  /** A store read or write failed; the log is untouched and can be retried. */
  | { readonly _tag: "failed"; readonly logKey: string }
  | { readonly _tag: "not-assignable"; readonly logKey: string };

export interface AssignSyncedLogRow {
  /** The side the player picked for an ambiguous log. */
  readonly localPlayerName: string | undefined;
  readonly logKey: string;
}

interface AssignContext {
  readonly deck: Deck;
  readonly now: number;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly versions: readonly DeckVersion[];
}

// Bounds parallel Firestore transactions per request; forEach keeps input order.
const ASSIGN_CONCURRENCY = 6;

const notAssignable = (logKey: string): AssignSyncedLogOutcome => ({ _tag: "not-assignable", logKey });

const tryAssignRow = (
  context: AssignContext,
  row: AssignSyncedLogRow,
): Effect.Effect<AssignSyncedLogOutcome, SyncedLogStoreError, SyncedLogStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const record = yield* logs.get(row.logKey);
    const log: null | SyncedLog = Option.getOrNull(record);
    if (log?.status !== "pending" || log.rawLog === null) return notAssignable(row.logKey);
    const rawLog = log.rawLog;

    const built = yield* Effect.gen(function* () {
      const players = yield* resolvePlayers(rawLog, row.localPlayerName ?? log.preview?.localPlayerName ?? undefined);
      if (players._tag !== "resolved") return players;
      const game = yield* buildGameFromLog({
        createdAt: Math.min(log.savedAt, context.now),
        deck: context.deck,
        deckVersionId: Option.match(versionAt(context.versions, log.savedAt, context.deck.currentVersionId), {
          onNone: () => context.deck.currentVersionId,
          onSome: (version) => version.id,
        }),
        localPlayerName: players.localPlayerName,
        opponentName: players.opponentName,
        profiles: context.profiles,
        rawLog,
      });
      return { _tag: "built", game } as const;
    }).pipe(Effect.catchTag("UnmatchedBattleLogLineError", () => Effect.succeed({ _tag: "unparseable" } as const)));

    if (built._tag === "ambiguous") return { _tag: "ambiguous", logKey: row.logKey, names: built.names };
    if (built._tag !== "built") return notAssignable(row.logKey);
    const result = yield* logs.assign(row.logKey, built.game);
    return result === "assigned" ? { _tag: "assigned", gameId: built.game.id, logKey: row.logKey } : notAssignable(row.logKey);
  });

const assignRow = (
  context: AssignContext,
  row: AssignSyncedLogRow,
): Effect.Effect<AssignSyncedLogOutcome, never, SyncedLogStore> =>
  tryAssignRow(context, row).pipe(
    Effect.catchTag("SyncedLogStoreError", (error) =>
      Effect.as(Effect.logError(`assign ${row.logKey}: ${error.message}`), { _tag: "failed", logKey: row.logKey } as const),
    ),
  );

const firstPerKey = (rows: readonly AssignSyncedLogRow[]): readonly AssignSyncedLogRow[] => {
  const byKey = new Map<string, AssignSyncedLogRow>();
  for (const row of rows) if (!byKey.has(row.logKey)) byKey.set(row.logKey, row);
  return [...byKey.values()];
};

/** Assigns pending Synced logs to `deckId`, one outcome per distinct log key in input order. */
export const assignSyncedLogs = (args: {
  readonly deckId: string;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly rows: readonly AssignSyncedLogRow[];
}): Effect.Effect<
  readonly AssignSyncedLogOutcome[],
  SyncedLogStoreError | WorkshopNotFoundError | WorkspaceStoreError,
  SyncedLogStore | WorkspaceStore
> =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const deckOpt = yield* workspace.getDeck(args.deckId);
    if (Option.isNone(deckOpt)) return yield* new WorkshopNotFoundError({ id: args.deckId, kind: "deck" });
    const versions = yield* workspace.listVersionsForDeck(args.deckId);
    const now = yield* Effect.sync(() => Date.now());
    const context: AssignContext = { deck: deckOpt.value, now, profiles: args.profiles, versions };
    return yield* Effect.forEach(firstPerKey(args.rows), (row) => assignRow(context, row), { concurrency: ASSIGN_CONCURRENCY });
  });

/** Dismisses the pending logs among `logKeys`; returns how many were dismissed. */
export const dismissSyncedLogs = (
  logKeys: readonly string[],
): Effect.Effect<number, SyncedLogStoreError, SyncedLogStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const results = yield* Effect.forEach(new Set(logKeys), (logKey) => logs.dismiss(logKey));
    return results.filter((result) => result === "dismissed").length;
  });
