import type { BattleLog, SyncedLogPreview } from "@pokedojo/types";

import { Effect, Either } from "effect";

import type { ArchetypeDetectionProfile } from "./detect-archetype.js";

import { collectPlayerNames } from "./collect-player-names.js";
import { collectOpponentCardNames, detectOpponentArchetype } from "./detect-archetype.js";
import { deriveGameSummary, detectPlayers, parseBattleLog, type UnmatchedBattleLogLineError } from "./npm-adapter.js";

export interface BuildSyncedLogPreviewArgs {
  /** Envelope hint from the tracker; trusted only when the log names this player. */
  readonly playerName: null | string;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly rawLog: string;
}

export interface SyncedLogPreviewResult {
  readonly parseError: null | string;
  readonly preview: null | SyncedLogPreview;
}

const WINNER = { opponent: "opponent", self: "local" } as const;

interface PreviewPlayers {
  readonly localPlayerName: null | string;
  readonly opponentName: null | string;
}

const resolvePreviewPlayers = (parsed: BattleLog, players: readonly string[], hint: null | string): PreviewPlayers => {
  if (hint !== null && players.includes(hint)) {
    return { localPlayerName: hint, opponentName: players.find((name) => name !== hint) ?? null };
  }
  return Either.match(detectPlayers(parsed), {
    onLeft: () => ({ localPlayerName: null, opponentName: null }),
    onRight: (detected) => ({ localPlayerName: detected.localPlayerName, opponentName: detected.opponentName }),
  });
};

const unreadable = (error: UnmatchedBattleLogLineError): SyncedLogPreviewResult => ({
  parseError: `line ${error.lineNumber}: ${error.line}`,
  preview: null,
});

/**
 * Read-time summary of a Synced log: players, side, winner and opponent
 * archetype. Never fails — a log that fails the side-less or side-fixed parse
 * yields `preview: null` plus the offending line, an unresolvable side yields
 * `localPlayerName: null`.
 */
export const buildSyncedLogPreview = (args: BuildSyncedLogPreviewArgs): Effect.Effect<SyncedLogPreviewResult> =>
  Effect.gen(function* () {
    const parsed = yield* Effect.either(parseBattleLog(args.rawLog));
    if (Either.isLeft(parsed)) return unreadable(parsed.left);

    const players = collectPlayerNames(parsed.right);
    const { localPlayerName, opponentName } = resolvePreviewPlayers(parsed.right, players, args.playerName);
    if (localPlayerName === null) {
      return {
        parseError: null,
        preview: { localPlayerName: null, opponentArchetypeDetected: null, opponentName: null, players, winner: null },
      };
    }

    // Re-parse with the side fixed, as assigning does, so a log reads here only if it can be assigned.
    const sided = yield* Effect.either(parseBattleLog(args.rawLog, { localPlayerName }));
    if (Either.isLeft(sided)) return unreadable(sided.left);
    const log = sided.right;
    const summary = deriveGameSummary(log, { localPlayerName });
    const opponentArchetypeDetected =
      opponentName === null
        ? null
        : (detectOpponentArchetype({
            opponentCardNames: collectOpponentCardNames(log, opponentName),
            profiles: args.profiles,
          })[0]?.archetype ?? null);

    return {
      parseError: null,
      preview: {
        localPlayerName,
        opponentArchetypeDetected,
        opponentName,
        players,
        winner: summary.winner === null ? null : WINNER[summary.winner],
      },
    };
  });
