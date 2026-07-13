import type { GameIR } from "@pokedojo/types";

import { Effect } from "effect";

import type { Cursor } from "./combinators.js";
import type { Ctx } from "./productions/helpers.js";
import type { Token } from "./tokens.js";

import { advance, currentToken, makeCursor, ParseError } from "./combinators.js";
import { lex } from "./lexer.js";
import { playerFor } from "./productions/helpers.js";
import { anyMove } from "./productions/index.js";

type Game = GameIR.Game;
type Move = GameIR.Move;
type Side = GameIR.Side;
type Turn = GameIR.Turn;

const TURN_HEADER_RE = /^(?<actor>.+)['\u2019]s Turn$/;
const TURN_ORDER_RE = /^(?<actor>\S+) decided to go (?<order>first|second)\.$/;
const COIN_FLIP_RE =
  /^(?<actor>\S+) chose (?<result>heads|tails) for the opening coin flip\.$/;
const COIN_WINNER_RE = /^(?<actor>\S+) won the coin toss\.$/;
const OPENING_HAND_RE =
  /^(?<actor>\S+) drew (?<count>\d+) cards for the opening hand\.$/;
const CONCEDE_RE = /^(?<loser>\S+) conceded\. (?<winner>\S+) wins\.$/;

const DEFAULT_SELF_HANDLE = "cdierkens";

interface SetupInfo {
  readonly coinFlip: Game["coinFlip"];
  readonly setup: GameIR.Setup;
  readonly setupSpan: GameIR.Span | null;
}

// ---------------------------------------------------------------------------
// Turn walker
// ---------------------------------------------------------------------------

/**
 * Top-level entry point. Lex → walk tokens, splitting on turn-headers,
 * dispatching each turn body to production parsers → return the Game IR.
 */
export function parseGame(source: string): Effect.Effect<Game, ParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new ParseError({ reason: "empty log" }));
    }
    const tokens = lex(source);
    const handles = detectHandles(tokens, DEFAULT_SELF_HANDLE);
    const selfHandle = handles.self;
    const setupInfo = extractSetupInfo(tokens, selfHandle);
    const { turnFirstActor, turns } = parseTurns(tokens, selfHandle);

    // Coverage: proportion of "meaningful" lines that landed under a move/effect.
    const meaningfulLines = tokens.filter(
      (t) => t.kind !== "blank" && t.kind !== "decoration",
    ).length;
    let recognized = 0;
    let unknownNodes = 0;
    for (const t of turns) {
      // Turn-header line itself is recognized.
      recognized += 1;
      for (const m of t.moves) {
        const width = m.span.endLine - m.span.startLine + 1;
        if (m.type === "action" && m.kind === "UNKNOWN") {
          unknownNodes += 1;
          continue;
        }
        recognized += width;
        if (m.type === "action") {
          for (const eff of m.effects) {
            recognized += eff.span.endLine - eff.span.startLine + 1;
          }
        }
      }
    }
    // Setup lines are recognized when we found a coin-flip.
    if (setupInfo.setupSpan !== null) {
      recognized +=
        setupInfo.setupSpan.endLine - setupInfo.setupSpan.startLine + 1;
    }
    const coverageTotal = meaningfulLines;
    const ratio =
      coverageTotal === 0
        ? 1
        : Math.min(1, recognized / coverageTotal);

    return {
      coinFlip: setupInfo.coinFlip,
      coverage: {
        ratio,
        recognizedLines: recognized,
        totalLines: coverageTotal,
        unknownNodes,
      },
      outcome: deriveOutcome(turns),
      perspective: "self",
      players: {
        opponent: { handle: handles.opponent },
        self: { handle: selfHandle },
      },
      setup: setupInfo.setup,
      source,
      turnOrder: { first: turnFirstActor },
      turns,
    };
  });
}

// ---------------------------------------------------------------------------
// Handle detection
// ---------------------------------------------------------------------------

function deriveOutcome(turns: readonly Turn[]): GameIR.Outcome {
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    for (const move of turn.moves) {
      if (move.type === "action" && move.kind === "CONCEDE") {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "concede",
          span: move.span,
          winner: move.actor === "self" ? "opponent" : "self",
        };
      }
      if (
        move.type === "event" &&
        (move.kind === "WIN" || move.kind === "LOSE")
      ) {
        return {
          endedAtTurn: turn.turnNumber,
          reason: "prize-out",
          span: move.span,
          winner: move.kind === "WIN" ? "self" : "opponent",
        };
      }
    }
  }
  return { endedAtTurn: null, reason: null, span: null, winner: null };
}

// ---------------------------------------------------------------------------
// Setup extraction — coin flip + opening hand
// ---------------------------------------------------------------------------

function detectHandles(
  tokens: readonly Token[],
  selfHandleGuess: string,
): { opponent: string; self: string } {
  // Look for turn headers to enumerate participants.
  const handles = new Set<string>();
  for (const t of tokens) {
    if (t.kind === "turn-header") {
      const m = TURN_HEADER_RE.exec(t.text);
      if (m?.groups) handles.add(m.groups.actor);
    }
  }
  const list = Array.from(handles);
  if (list.length === 0) return { opponent: "opp", self: selfHandleGuess };
  // Prefer the exact self-guess if present; otherwise assume first is self.
  const selfMatch = list.find(
    (h) => h.toLowerCase() === selfHandleGuess.toLowerCase(),
  );
  if (selfMatch !== undefined) {
    const opp = list.find((h) => h !== selfMatch) ?? "opp";
    return { opponent: opp, self: selfMatch };
  }
  return {
    opponent: list.length >= 2 ? list[1] : "opp",
    self: list[0],
  };
}

function extractSetupInfo(
  tokens: readonly Token[],
  selfHandle: string,
): SetupInfo {
  let coinCaller: null | Side = null;
  let coinCall: "heads" | "tails" = "heads";
  let coinWinner: null | Side = null;
  const selfMulligans = 0;
  const oppMulligans = 0;
  let selfOpeningHand: GameIR.GameCardRef[] | null = null;
  let oppOpeningHand: GameIR.GameCardRef[] | null = null;
  let startLine: null | number = null;
  let endLine: null | number = null;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === "turn-header") break;
    if (t.kind === "blank") continue;
    if (t.kind === "setup-header") {
      startLine = t.lineNumber;
      endLine = t.lineNumber;
      continue;
    }
    if (t.kind === "primary") {
      const cf = COIN_FLIP_RE.exec(t.text);
      if (cf?.groups) {
        coinCaller = playerFor(cf.groups.actor, selfHandle);
        coinCall = cf.groups.result === "heads" ? "heads" : "tails";
        endLine = t.lineNumber;
        if (startLine === null) startLine = t.lineNumber;
        continue;
      }
      const cw = COIN_WINNER_RE.exec(t.text);
      if (cw?.groups) {
        coinWinner = playerFor(cw.groups.actor, selfHandle);
        endLine = t.lineNumber;
        continue;
      }
      const oh = OPENING_HAND_RE.exec(t.text);
      if (oh?.groups) {
        const actor = playerFor(oh.groups.actor, selfHandle);
        // Look ahead for the bullet line with the actual cards.
        const cards: GameIR.GameCardRef[] = [];
        for (let j = i + 1; j < tokens.length; j++) {
          const next = tokens[j];
          if (next.kind === "bullet") {
            for (const name of next.text.split(",")) {
              const trimmed = name.trim();
              if (trimmed.length > 0) cards.push({ name: trimmed });
            }
            endLine = next.lineNumber;
            break;
          }
          if (next.kind === "sub") {
            endLine = next.lineNumber;
            continue;
          }
          break;
        }
        if (cards.length > 0) {
          if (actor === "self") selfOpeningHand = cards;
          else oppOpeningHand = cards;
        }
        endLine = t.lineNumber;
      }
    }
  }

  return {
    coinFlip: {
      call: coinCall,
      caller: coinCaller ?? "self",
      winner: coinWinner ?? coinCaller ?? "self",
    },
    setup: {
      opponent: {
        initialActive: { name: "?" },
        initialBench: [],
        mulligans: oppMulligans,
        openingHand: oppOpeningHand,
      },
      self: {
        initialActive: { name: "?" },
        initialBench: [],
        mulligans: selfMulligans,
        openingHand: selfOpeningHand,
      },
      span: {
        endLine: endLine ?? 1,
        startLine: startLine ?? 1,
      },
    },
    setupSpan:
      startLine !== null && endLine !== null
        ? { endLine, startLine }
        : null,
  };
}

// ---------------------------------------------------------------------------
// Outcome derivation
// ---------------------------------------------------------------------------

function parseTurns(
  tokens: readonly Token[],
  selfHandle: string,
): { turnFirstActor: Side; turns: Turn[] } {
  const turns: Turn[] = [];
  let cursor: Cursor = makeCursor(tokens);
  let currentActor: null | Side = null;
  let turnNumber = 0;
  let firstActor: null | Side = null;
  let turnStartLine: null | number = null;
  let currentMoves: Move[] = [];

  const flushTurn = (endLine: null | number): void => {
    if (currentActor === null || turnStartLine === null) return;
    turns.push({
      actor: currentActor,
      end:
        currentMoves.length > 0 &&
        currentMoves[currentMoves.length - 1].type === "action" &&
        currentMoves[currentMoves.length - 1].kind === "PASS"
          ? {
              kind: "TURN_END",
              span: currentMoves[currentMoves.length - 1].span,
            }
          : null,
      moves: currentMoves,
      span: { endLine: endLine ?? turnStartLine, startLine: turnStartLine },
      turnNumber,
    });
    currentMoves = [];
  };

  while (cursor.index < cursor.tokens.length) {
    const t = currentToken(cursor);
    if (t === null) break;

    if (t.kind === "turn-header") {
      const m = TURN_HEADER_RE.exec(t.text);
      if (m?.groups) {
        // Close previous turn on the line before this header.
        flushTurn(t.lineNumber - 1);
        currentActor = playerFor(m.groups.actor, selfHandle);
        turnNumber += 1;
        turnStartLine = t.lineNumber;
        if (firstActor === null) firstActor = currentActor;
      }
      cursor = advance(cursor);
      continue;
    }

    // Setup lines and pre-turn tokens: skip until first turn header.
    if (currentActor === null) {
      cursor = advance(cursor);
      continue;
    }

    const ctx: Ctx = { chunkActor: currentActor, selfHandle };
    const r = anyMove(ctx)(cursor);
    if (!r.ok) {
      // Guard against infinite loops (shouldn't happen — anyMove always
      // advances at least one token on non-EOF)
      cursor = advance(cursor);
      continue;
    }
    // Skip UNKNOWN moves generated for blank/decoration tokens — they
    // pollute the turn body. Only keep them for primary tokens.
    if (
      r.value.type === "action" &&
      r.value.kind === "UNKNOWN" &&
      (t.kind === "blank" ||
        t.kind === "decoration" ||
        t.kind === "sub" ||
        t.kind === "bullet")
    ) {
      cursor = r.cursor;
      continue;
    }
    currentMoves.push(r.value);
    cursor = r.cursor;
  }

  // Close final turn.
  const lastLine = tokens[tokens.length - 1]?.lineNumber ?? turnStartLine ?? 0;
  flushTurn(lastLine);

  return {
    turnFirstActor: firstActor ?? "self",
    turns,
  };
}

// Suppress unused-import warning
void CONCEDE_RE;
void TURN_ORDER_RE;

// Re-export for consumers
export { ParseError } from "./combinators.js";
