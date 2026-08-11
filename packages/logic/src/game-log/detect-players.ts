import type { BattleLog, MainEntry, SubEntry } from "@pokedojo/types";

import { Either, Schema as S } from "effect";

import { defaultTemplateMatcher } from "./template-matcher.js";

export interface DetectedPlayers {
  readonly localPlayerName: string;
  readonly opponentName: string;
}

type PlayerDetectionReason = "ambiguous" | "no-players-found" | "single-player";

export class PlayerDetectionError extends S.TaggedError<PlayerDetectionError>()(
  "PlayerDetectionError",
  { reason: S.Literal("no-players-found", "ambiguous", "single-player") },
) {}

export const detectPlayers = (
  parsed: BattleLog,
): Either.Either<DetectedPlayers, PlayerDetectionError> => {
  const players = collectPlayerNames(parsed);
  if (players.size === 0) return playerDetectionFailure("no-players-found");
  if (players.size === 1) return playerDetectionFailure("single-player");

  const localCandidates = collectOpeningHandRevealOwners(parsed);
  if (localCandidates.size !== 1) return playerDetectionFailure("ambiguous");

  const localPlayerName = first(localCandidates);
  if (localPlayerName === null) return playerDetectionFailure("ambiguous");
  const opponentName = [...players].find((player) => player !== localPlayerName) ?? null;
  if (opponentName === null) return playerDetectionFailure("ambiguous");

  return Either.right({ localPlayerName, opponentName });
};

function addName(names: Set<string>, value: string | undefined): void {
  const trimmed = value?.trim();
  if (trimmed !== undefined && trimmed.length > 0) names.add(trimmed);
}

function collectNamesFromEvent(names: Set<string>, node: MainEntry | SubEntry): void {
  const groups = node.event.groups;
  addName(names, groups.playerName);
  addName(names, groups.opponentName);
  addName(names, groups.sourcePlayerName);
  addName(names, groups.targetPlayerName);
  addName(names, groups.attackingPlayerName);
  addName(names, groups.defendingPlayerName);
}

function collectOpeningHandRevealOwners(parsed: BattleLog): Set<string> {
  const candidates = new Set<string>();
  for (const phase of parsed.phases) {
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (main.event.templateKey === "blog_loc_draw_opening_hand" && playerName !== undefined) {
        const revealed = main.subEntries.some(
          (sub) => sub.event.templateKey === "blog_loc_drawn_cards_grid_header" && sub.subString !== null,
        );
        if (revealed) addName(candidates, playerName);
      }
    }
  }
  return candidates;
}

function collectPlayerNames(parsed: BattleLog): Set<string> {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const phaseMatch = defaultTemplateMatcher.match(phase.plainTextPhaseTitle);
    addName(names, phaseMatch?.groups.playerName);
    for (const main of phase.mainEntries) {
      collectNamesFromEvent(names, main);
      for (const sub of main.subEntries) collectNamesFromEvent(names, sub);
    }
  }
  return names;
}

function first(values: Set<string>): null | string {
  for (const value of values) return value;
  return null;
}

function playerDetectionFailure(reason: PlayerDetectionReason): Either.Either<DetectedPlayers, PlayerDetectionError> {
  return Either.left(new PlayerDetectionError({ reason }));
}
