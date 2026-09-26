/**
 * parseBattleLog — the inverse of PTCG Live's `BattleLogExporter.ExportBattleLog`.
 *
 * The client renders battle-log exports from an in-memory tree:
 *
 *   BattleLog { Phase[] { MainEntry[] { SubEntry[] } } }
 *
 * Its exporter serialises that tree as:
 *
 *   foreach Phase:
 *     writeLine(phase.PlainTextPhaseTitle)             // blog_loc_phase_*
 *     foreach MainEntry:
 *       writeLine(mainEntry.PlainTextDisplayString)    // blog_loc_*
 *       foreach SubEntry:
 *         writeLine("- " + subEntry.PlainTextDisplayString)   // blog_loc_*
 *         if subEntry.PlainTextSubString:
 *           writeLine("   • " + subEntry.PlainTextSubString)  // free-form
 *     writeLine("")                                    // trailing blank
 *
 * This module reverses that process. Every non-blank line is either a phase
 * header, a main entry, a sub-entry ("- " prefix), or a sub-string
 * ("   • " prefix). Everything except the sub-string must template-match a
 * shipped `blog_loc_*` key — no regex fallbacks, no invented semantics.
 *
 * Blank lines are decorative: `DamageBreakdownEntryInfo.GetString` embeds
 * newlines inside a sub-entry's PlainTextDisplayString, so blank lines can
 * appear mid-phase. Phase transitions are detected purely by the phase-header
 * template appearing on a fresh line.
 *
 * If a content line does not template-match, we fail the Effect with
 * `UnmatchedBattleLogLineError` carrying the 1-based line number and raw
 * text so operators can either ship an updated template bundle or fix an
 * encoding edge case.
 */

import type {
  BattleLog,
  MainEntry,
  Phase,
  PhaseType,
  SubEntry,
  TemplateEvent,
} from "@pokedojo/types";

import { Data, Effect } from "effect";

import { type BlogLocale, blogTemplateMatchers, defaultTemplateMatcher, type TemplateMatcher } from "./template-matcher.js";

const SUB_ENTRY_PREFIX = "- ";
const SUB_STRING_PREFIX = "   • ";

/**
 * Options for {@link parseBattleLog}. `localPlayerName` disambiguates
 * `blog_loc_phase_turn` headers (which render for both Player and Opponent
 * turns) into `Player` vs `Opponent` phase kinds. If omitted, the first
 * `phase_turn` we see is tagged `Player` — a coarse heuristic that matches
 * the local player going first.
 *
 * `locale` selects the template bundle used for matching. Defaults to the
 * English bundle. Pass the detected locale to parse logs in other
 * languages; see {@link detectBattleLogLanguage}.
 */
export interface ParseBattleLogOptions {
  readonly locale?: BlogLocale;
  readonly localPlayerName?: string;
  readonly matcher?: TemplateMatcher;
}

interface MutableMainEntry {
  event: TemplateEvent;
  subEntries: MutableSubEntry[];
}

interface MutablePhase {
  battlePhase: PhaseType;
  displayTurnNumber: null | number;
  mainEntries: MutableMainEntry[];
  plainTextPhaseTitle: string;
}

interface MutableSubEntry {
  event: TemplateEvent;
  subString: null | string;
}

interface OpenPhaseCallbacks {
  readonly bumpTurnCounter: () => number;
  readonly getLocalPlayerName: () => null | string;
  readonly setLocalPlayerName: (name: string) => void;
}

type PhaseHeaderKind = "Checkup" | "Setup" | "Turn";

/**
 * Failure produced when a battle-log line does not resolve to any shipped
 * `blog_loc_*` template. Includes the 1-based line number and raw text.
 */
export class UnmatchedBattleLogLineError extends Data.TaggedError(
  "UnmatchedBattleLogLineError",
)<{
  readonly line: string;
  readonly lineNumber: number;
}> {}

/**
 * Parse a plain-text battle-log export into its structural AST. Fails with
 * {@link UnmatchedBattleLogLineError} on any content line that does not
 * template-match.
 */
export function parseBattleLog(
  raw: string,
  options: ParseBattleLogOptions = {},
): Effect.Effect<BattleLog, UnmatchedBattleLogLineError> {
  return Effect.gen(function* () {
    const matcher =
      options.matcher ??
      (options.locale === undefined
        ? defaultTemplateMatcher
        : blogTemplateMatchers[options.locale]);
    const lines = raw.split(/\r?\n/);
    const phases: MutablePhase[] = [];
    let currentPhase: MutablePhase | null = null;
    let phaseTurnCounter = 0;
    let localPlayerName: null | string = options.localPlayerName ?? null;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      if (rawLine === undefined) continue;
      const line = rawLine.replace(/\s+$/u, "");
      if (line === "") continue;
      const lineNumber = i + 1;

      const phaseHeader = tryPhaseHeader(line, matcher);
      if (phaseHeader !== null) {
        currentPhase = openPhase(line, phaseHeader, {
          bumpTurnCounter: () => {
            phaseTurnCounter++;
            return phaseTurnCounter;
          },
          getLocalPlayerName: () => localPlayerName,
          setLocalPlayerName: (name) => {
            localPlayerName = name;
          },
        });
        phases.push(currentPhase);
        continue;
      }

      if (currentPhase === null) {
        return yield* Effect.fail(new UnmatchedBattleLogLineError({ line, lineNumber }));
      }

      if (line.startsWith(SUB_STRING_PREFIX)) {
        const mainEntry = currentPhase.mainEntries.at(-1);
        const subEntry = mainEntry?.subEntries.at(-1);
        if (mainEntry === undefined || subEntry === undefined) {
          return yield* Effect.fail(new UnmatchedBattleLogLineError({ line, lineNumber }));
        }
        const chunk = line.slice(SUB_STRING_PREFIX.length);
        subEntry.subString = subEntry.subString === null ? chunk : `${subEntry.subString}\n${chunk}`;
        continue;
      }

      if (line.startsWith(SUB_ENTRY_PREFIX)) {
        const mainEntry = currentPhase.mainEntries.at(-1);
        if (mainEntry === undefined) {
          return yield* Effect.fail(new UnmatchedBattleLogLineError({ line, lineNumber }));
        }
        const inner = line.slice(SUB_ENTRY_PREFIX.length);
        const match = matcher.match(inner);
        if (match === null) {
          return yield* Effect.fail(new UnmatchedBattleLogLineError({ line, lineNumber }));
        }
        mainEntry.subEntries.push({
          event: { groups: match.groups, raw: inner, templateKey: match.templateKey },
          subString: null,
        });
        continue;
      }

      const match = matcher.match(line);
      if (match === null) {
        return yield* Effect.fail(new UnmatchedBattleLogLineError({ line, lineNumber }));
      }
      currentPhase.mainEntries.push({
        event: { groups: match.groups, raw: line, templateKey: match.templateKey },
        subEntries: [],
      });
    }

    return { phases: phases.map(freezePhase) };
  });
}

function freezeMainEntry(entry: MutableMainEntry): MainEntry {
  return { event: entry.event, subEntries: entry.subEntries.map(freezeSubEntry) };
}

function freezePhase(phase: MutablePhase): Phase {
  return {
    battlePhase: phase.battlePhase,
    displayTurnNumber: phase.displayTurnNumber,
    mainEntries: phase.mainEntries.map(freezeMainEntry),
    plainTextPhaseTitle: phase.plainTextPhaseTitle,
  };
}

function freezeSubEntry(entry: MutableSubEntry): SubEntry {
  return { event: entry.event, subString: entry.subString };
}

/**
 * Materialise a phase-header line as a MutablePhase. Player/Opponent
 * resolution is done here because it depends on the local-POV state
 * threaded through the outer loop.
 */
function openPhase(
  titleLine: string,
  header: { kind: PhaseHeaderKind; playerName: null | string },
  cb: OpenPhaseCallbacks,
): MutablePhase {
  if (header.kind === "Setup") {
    return { battlePhase: "Setup", displayTurnNumber: null, mainEntries: [], plainTextPhaseTitle: titleLine };
  }
  if (header.kind === "Checkup") {
    return { battlePhase: "Checkup", displayTurnNumber: null, mainEntries: [], plainTextPhaseTitle: titleLine };
  }
  // header.kind === "Turn"
  let localName = cb.getLocalPlayerName();
  if (localName === null && header.playerName !== null) {
    cb.setLocalPlayerName(header.playerName);
    localName = header.playerName;
  }
  const battlePhase: PhaseType = header.playerName === localName ? "Player" : "Opponent";
  const turnNumber = cb.bumpTurnCounter();
  const displayTurnNumber = Math.floor((turnNumber + 1) / 2);
  return { battlePhase, displayTurnNumber, mainEntries: [], plainTextPhaseTitle: titleLine };
}

/**
 * If `line` is a phase-header template, return the phase kind + player name
 * (when present). Otherwise return `null`.
 */
function tryPhaseHeader(
  line: string,
  matcher: TemplateMatcher,
): null | { kind: PhaseHeaderKind; playerName: null | string } {
  const match = matcher.match(line);
  if (match === null) return null;
  if (match.templateKey === "blog_loc_phase_setup") return { kind: "Setup", playerName: null };
  if (match.templateKey === "blog_loc_phase_checkup") return { kind: "Checkup", playerName: null };
  if (match.templateKey === "blog_loc_phase_turn") {
    return { kind: "Turn", playerName: match.groups.playerName ?? null };
  }
  return null;
}
