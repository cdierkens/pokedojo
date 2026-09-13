import type { Game } from "@pokedojo/types";

import { Effect, Either, Option } from "effect";

import type { ArchetypeDetectionProfile } from "../game-log/detect-archetype.js";

import { collectOpponentCardNames, detectOpponentArchetype } from "../game-log/detect-archetype.js";
import { detectPlayers } from "../game-log/detect-players.js";
import { parseBattleLog } from "../game-log/parse-battle-log.js";
import { deriveGameSummary } from "../game-log/summary.js";

/**
 * Re-derive a stored game's players, summary and detected archetype from
 * its raw log, so parser improvements apply to previously-saved games
 * without a re-import. Pure: nothing is written back. A log that can no
 * longer be parsed yields the stored game unchanged. A user-confirmed
 * `opponentArchetype` and a previously detected archetype are kept.
 */
export const refreshGameSummary = (
  game: Game,
  profiles: readonly ArchetypeDetectionProfile[],
): Effect.Effect<Game> =>
  Effect.gen(function* () {
    const preparse = yield* Effect.option(parseBattleLog(game.rawLog));
    if (Option.isNone(preparse)) return game;
    const detected = detectPlayers(preparse.value);
    if (Either.isLeft(detected)) return game;
    const { localPlayerName, opponentName } = detected.right;

    const parsed = yield* Effect.option(parseBattleLog(game.rawLog, { localPlayerName }));
    if (Option.isNone(parsed)) return game;

    const opponentArchetypeDetected =
      game.opponentArchetypeDetected ??
      detectOpponentArchetype({
        opponentCardNames: collectOpponentCardNames(parsed.value, opponentName),
        profiles,
      })[0]?.archetype ??
      null;

    return {
      ...game,
      localPlayerName,
      opponentArchetypeDetected,
      opponentName,
      summary: deriveGameSummary(parsed.value, { localPlayerName }),
    };
  });
