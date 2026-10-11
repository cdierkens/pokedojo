/**
 * npm-adapter.ts — bridges `@dierkens.dev/ptcgl-battle-log-parser` into
 * PokeDojo's Effect-based API. See ADR 0014.
 *
 * This is the only file that knows the npm package exists. It converts
 * `Result` → `Effect`/`Either` at the boundary and projects npm's
 * discriminated-union `Phase` onto PokeDojo's flat `Phase` struct:
 * `side: "self"` → `battlePhase: "Player"`, `side: "opponent"` →
 * `battlePhase: "Opponent"`, and Setup/Checkup map onto themselves.
 *
 * This is a **projection, not a lossless round-trip**: `mapPhase` drops
 * `TurnPhase.playerName` and `sideSource`, and the reverse `unmapPhase` has to
 * re-derive `playerName` by matching the title against all 7 locale bundles —
 * which is why the custom-matcher path degrades (see below). Nothing in
 * PokeDojo reads those two fields, so no information PokeDojo actually uses
 * is lost.
 *
 * `analyzeBattleLog` works entirely in npm-land — it calls npm's parse,
 * detectPlayers, and deriveGameSummary directly on the npm AST, avoiding
 * a lossy PokeDojo→npm→PokeDojo round-trip. The exported
 * `detectPlayers`/`deriveGameSummary` accept PokeDojo's `BattleLog` for
 * API compatibility and convert internally; when a custom `matcher` was
 * used at parse time, `extractPlayerNameFromTitle` may return `null` and
 * the npm `TurnPhase.playerName` becomes `""`. This is a known
 * degradation on the custom-matcher path only.
 */

import type {
  BattleLog,
  BattleLogAnalysis,
  GameSummary,
  MainEntry,
  Phase,
  SubEntry,
} from "@pokedojo/types";

import {
  type BlogLocale,
  blogTemplateMatchers,
  detectBattleLogLanguage,
  type BattleLog as NpmBattleLog,
  deriveGameSummary as npmDeriveGameSummary,
  detectPlayers as npmDetectPlayers,
  type MainEntry as NpmMainEntry,
  parseBattleLog as npmParseBattleLog,
  type Phase as NpmPhase,
  type SubEntry as NpmSubEntry,
  type PlayerDetectionError,
  type TemplateMatcher,
  type UnmatchedBattleLogLineError,
} from "@dierkens.dev/ptcgl-battle-log-parser";
import { Effect, Either } from "effect";

export interface DetectedPlayers {
  readonly localPlayerName: string;
  readonly opponentName: string;
}

// ── AST mapping: npm → PokeDojo ──────────────────────────────────────────────

export interface ParseBattleLogOptions {
  readonly locale?: BlogLocale;
  readonly localPlayerName?: string;
  readonly matcher?: TemplateMatcher;
}

/**
 * Extract the player name from a turn-phase title by trying every locale
 * matcher. The title is in the source language, so we don't know which locale
 * to use — but there are only 7, and the turn template is distinct enough that
 * only one will match.
 */
function extractPlayerNameFromTitle(title: string): null | string {
  for (const matcher of Object.values(blogTemplateMatchers)) {
    const match = matcher.match(title);
    if (match !== null && match.templateKey === "blog_loc_phase_turn") {
      return match.groups.playerName ?? null;
    }
  }
  return null;
}

function mapMainEntry(npmEntry: NpmMainEntry): MainEntry {
  return {
    event: npmEntry.event,
    subEntries: npmEntry.subEntries.map(mapSubEntry),
  };
}

// ── AST mapping: PokeDojo → npm ──────────────────────────────────────────────

function mapPhase(npmPhase: NpmPhase): Phase {
  switch (npmPhase.kind) {
    case "Checkup":
      return {
        battlePhase: "Checkup",
        displayTurnNumber: null,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
    case "Setup":
      return {
        battlePhase: "Setup",
        displayTurnNumber: null,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
    case "Turn":
      return {
        battlePhase: npmPhase.side === "self" ? "Player" : "Opponent",
        displayTurnNumber: npmPhase.displayTurnNumber,
        mainEntries: npmPhase.mainEntries.map(mapMainEntry),
        plainTextPhaseTitle: npmPhase.plainTextPhaseTitle,
      };
  }
}

function mapSubEntry(npmEntry: NpmSubEntry): SubEntry {
  return {
    event: npmEntry.event,
    subString: npmEntry.subString,
  };
}

function unmapBattleLog(log: BattleLog): NpmBattleLog {
  return { phases: log.phases.map(unmapPhase) };
}

function unmapMainEntry(entry: MainEntry): NpmMainEntry {
  return {
    event: entry.event,
    subEntries: entry.subEntries.map(unmapSubEntry),
  };
}

function unmapPhase(phase: Phase): NpmPhase {
  switch (phase.battlePhase) {
    case "Checkup":
      return {
        kind: "Checkup",
        mainEntries: phase.mainEntries.map(unmapMainEntry),
        plainTextPhaseTitle: phase.plainTextPhaseTitle,
      };
    case "Opponent":
    case "Player": {
      const playerName = extractPlayerNameFromTitle(phase.plainTextPhaseTitle);
      return {
        displayTurnNumber: phase.displayTurnNumber ?? 0,
        kind: "Turn",
        mainEntries: phase.mainEntries.map(unmapMainEntry),
        plainTextPhaseTitle: phase.plainTextPhaseTitle,
        playerName: playerName ?? "",
        side: phase.battlePhase === "Player" ? "self" : "opponent",
        sideSource: "inferred",
      };
    }
    case "Setup":
      return {
        kind: "Setup",
        mainEntries: phase.mainEntries.map(unmapMainEntry),
        plainTextPhaseTitle: phase.plainTextPhaseTitle,
      };
  }
}

// ── Exported functions ───────────────────────────────────────────────────────

function unmapSubEntry(entry: SubEntry): NpmSubEntry {
  return {
    event: entry.event,
    subString: entry.subString,
  };
}

export const parseBattleLog = (
  raw: string,
  options: ParseBattleLogOptions = {},
): Effect.Effect<BattleLog, UnmatchedBattleLogLineError> => {
  const result = npmParseBattleLog(raw, {
    locale: options.locale,
    matcher: options.matcher,
    playerName: options.localPlayerName,
  });

  if (result.ok) {
    return Effect.succeed({ phases: result.value.phases.map(mapPhase) });
  }
  return Effect.fail(result.error);
};

export const detectPlayers = (
  parsed: BattleLog,
): Either.Either<DetectedPlayers, PlayerDetectionError> => {
  const result = npmDetectPlayers(unmapBattleLog(parsed));
  if (result.ok) {
    return Either.right({
      localPlayerName: result.value.playerName,
      opponentName: result.value.opponentName,
    });
  }
  return Either.left(result.error);
};

export interface DeriveGameSummaryOptions {
  readonly localPlayerName: string;
}

export const deriveGameSummary = (
  log: BattleLog,
  options: DeriveGameSummaryOptions,
): GameSummary => {
  const summary = npmDeriveGameSummary(unmapBattleLog(log), {
    playerName: options.localPlayerName,
  });
  return {
    firstKnockoutBy: summary.firstKnockoutBy,
    knockoutsByPlayer: summary.knockoutsByPlayer,
    prizesByPlayer: summary.prizesByPlayer,
    totalEntries: summary.totalEntries,
    turnCount: summary.turnCount,
    winner: summary.winner,
  };
};

export type AnalyzeBattleLogError = PlayerDetectionError | UnmatchedBattleLogLineError;

// Re-export the error classes so consumers importing from `@pokedojo/logic`
// can narrow on them (`instanceof` / `_tag`). These were previously exported
// by the internal `parse-battle-log.ts` / `detect-players.ts` modules.
export { PlayerDetectionError, UnmatchedBattleLogLineError } from "@dierkens.dev/ptcgl-battle-log-parser";

export interface AnalyzeBattleLogOptions {
  readonly locale?: BlogLocale;
  readonly playerName?: string;
}

export const analyzeBattleLog = (
  raw: string,
  options: AnalyzeBattleLogOptions = {},
): Effect.Effect<BattleLogAnalysis, AnalyzeBattleLogError> =>
  Effect.gen(function* () {
    const locale = options.locale ?? detectBattleLogLanguage(raw);

    const npmResult = npmParseBattleLog(raw, {
      locale,
      playerName: options.playerName,
    });
    if (!npmResult.ok) return yield* Effect.fail(npmResult.error);
    const npmParsed = npmResult.value;

    let playerName: string;
    let opponentName: null | string;

    if (options.playerName !== undefined) {
      playerName = options.playerName;
      opponentName = deriveOpponentNameFromNpm(npmParsed);
    } else {
      const players = npmDetectPlayers(npmParsed);
      if (!players.ok) return yield* Effect.fail(players.error);
      playerName = players.value.playerName;
      opponentName = players.value.opponentName;
    }

    const summary = npmDeriveGameSummary(npmParsed, { playerName });

    return { archetype: null, locale, opponentName, playerName, summary };
  });

// ── Tier-2 template API re-exports ───────────────────────────────────────────
// PokeDojo's own template-matcher module and its 7 locale bundles are gone
// (ADR 0014 Phase 4). These pass through so `@pokedojo/logic` consumers that
// reached them via the package root keep working. Tier-2 in the npm package's
// two-tier contract: public and stable, but outside the Tier-1 promise.
// See ptcgl-battle-log-parser docs/adr/0002-two-tier-api-contract.md.

export {
  ALL_BLOG_LOCALES,
  type BlogLocale,
  blogTemplateBundles,
  blogTemplateMatchers,
  compileTemplate,
  createTemplateMatcher,
  detectBattleLogLanguage,
  type TemplateBundle,
  type TemplateEntry,
  type TemplateMatch,
  type TemplateMatcher,
} from "@dierkens.dev/ptcgl-battle-log-parser";

/**
 * Duplicates npm's `opponentNameOf` (detect-players.ts:74–79), which is
 * deliberately not in the public API. Remove if npm ever exports it.
 */
function deriveOpponentNameFromNpm(parsed: NpmBattleLog): null | string {
  for (const phase of parsed.phases) {
    if (phase.kind === "Turn" && phase.side === "opponent") {
      return phase.playerName;
    }
  }
  return null;
}
