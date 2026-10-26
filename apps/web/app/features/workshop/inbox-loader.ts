import type { ArchetypeDetectionProfile, SyncedLogStoreError, WorkspaceStoreError } from "@pokedojo/logic";
import type { SyncedLog, SyncedLogPreview } from "@pokedojo/types";

import { buildSyncedLogPreview, SyncedLogStore, TrackerTokenStore, WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

/** Inbox read program: pending Synced logs as rows, plus the decks they can go to. */

export interface InboxData {
  readonly decks: readonly InboxDeckOption[];
  readonly rows: readonly InboxRow[];
}

export interface InboxDeckHint {
  readonly archetype: null | string;
  readonly format: string;
  readonly hasDecklist: boolean;
  readonly opponentArchetype: null | string;
}

export type InboxDecklistResult =
  | { readonly decklist: string }
  | { readonly error: "invalid" | "not-found" | "unavailable" };

export interface InboxDeckOption {
  readonly id: string;
  readonly name: string;
}

export interface InboxRow {
  readonly archetype: null | string;
  readonly deckHint: InboxDeckHint | null;
  readonly deviceLabel: null | string;
  readonly logKey: string;
  readonly opponentName: null | string;
  readonly readable: boolean;
  readonly result: "loss" | "win" | null;
  readonly savedAt: number;
}

export const EMPTY_INBOX: InboxData = { decks: [], rows: [] };

const RESULT = { local: "win", opponent: "loss" } as const;

const toDeckHint = (hint: SyncedLog["deckHint"]): InboxDeckHint | null =>
  hint === null
    ? null
    : {
        archetype: hint.archetype?.label ?? null,
        format: hint.format,
        hasDecklist: hint.decklist.trim() !== "",
        opponentArchetype: hint.opponentArchetype?.label ?? null,
      };

// Heal-on-read: a log flagged unreadable is re-parsed so a parser fix clears it. Nothing is written back.
const currentPreview = (
  log: SyncedLog,
  profiles: readonly ArchetypeDetectionProfile[],
): Effect.Effect<null | SyncedLogPreview> =>
  log.parseError === null || log.rawLog === null
    ? Effect.succeed(log.preview)
    : buildSyncedLogPreview({ playerName: log.playerName, profiles, rawLog: log.rawLog }).pipe(
        Effect.map(({ preview }) => preview),
      );

const toRow = (log: SyncedLog, preview: null | SyncedLogPreview, labels: ReadonlyMap<string, string>): InboxRow => ({
  archetype: preview?.opponentArchetypeDetected ?? null,
  deckHint: toDeckHint(log.deckHint),
  deviceLabel: log.tokenId === null ? null : (labels.get(log.tokenId) ?? null),
  logKey: log.id,
  opponentName: preview?.opponentName ?? null,
  readable: preview !== null && log.rawLog !== null,
  result: preview?.winner == null ? null : RESULT[preview.winner],
  savedAt: log.savedAt,
});

export const loadInbox = (args: {
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly uid: string;
}): Effect.Effect<InboxData, SyncedLogStoreError | WorkspaceStoreError, SyncedLogStore | TrackerTokenStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const workspace = yield* WorkspaceStore;
    const tokens = yield* TrackerTokenStore;
    // Device labels are cosmetic; a token-store outage must not hide the Inbox.
    const labels = tokens.listForUid(args.uid).pipe(
      Effect.map((list) => new Map(list.map((token) => [token.id, token.label]))),
      Effect.catchTag("TrackerTokenStoreError", (error) =>
        Effect.as(Effect.logWarning(`inbox: device labels unavailable: ${error.message}`), new Map<string, string>()),
      ),
    );
    const [pending, decks, labelMap] = yield* Effect.all([logs.listPending, workspace.listDecks, labels], {
      concurrency: "unbounded",
    });
    const rows = yield* Effect.forEach(pending, (log) =>
      currentPreview(log, args.profiles).pipe(Effect.map((preview) => toRow(log, preview, labelMap))),
    );
    return { decks: decks.map(({ id, name }) => ({ id, name })), rows };
  });
