import type { BattleLog, BattleLogAnalysis } from "@pokedojo/types";

import { Effect, Either } from "effect";

import { detectPlayers, PlayerDetectionError } from "./detect-players.js";
import { parseBattleLog, UnmatchedBattleLogLineError } from "./parse-battle-log.js";
import { deriveGameSummary } from "./summary.js";
import { type BlogLocale, defaultTemplateMatcher, detectBattleLogLanguage } from "./template-matcher.js";

export type AnalyzeBattleLogError = PlayerDetectionError | UnmatchedBattleLogLineError;

export interface AnalyzeBattleLogOptions {
  readonly locale?: BlogLocale;
  readonly playerName?: string;
}

export function analyzeBattleLog(
  raw: string,
  options: AnalyzeBattleLogOptions = {},
): Effect.Effect<BattleLogAnalysis, AnalyzeBattleLogError> {
  return Effect.gen(function* () {
    const locale = options.locale ?? detectBattleLogLanguage(raw);
    const parsed = yield* parseBattleLog(raw, { locale, localPlayerName: options.playerName });

    let playerName: string;
    let opponentName: null | string;

    if (options.playerName !== undefined) {
      playerName = options.playerName;
      opponentName = deriveOpponentName(parsed);
    } else {
      const players = detectPlayers(parsed);
      if (Either.isLeft(players)) return yield* Effect.fail(players.left);
      playerName = players.right.localPlayerName;
      opponentName = players.right.opponentName;
    }

    const summary = deriveGameSummary(parsed, { localPlayerName: playerName });

    return { archetype: null, locale, opponentName, playerName, summary };
  });
}

function deriveOpponentName(parsed: BattleLog): null | string {
  for (const phase of parsed.phases) {
    if (phase.battlePhase !== "Opponent") continue;
    const name = defaultTemplateMatcher.match(phase.plainTextPhaseTitle)?.groups.playerName;
    if (name !== undefined) return name;
  }
  return null;
}