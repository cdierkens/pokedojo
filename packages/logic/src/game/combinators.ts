import type { GameIR } from "@pokedojo/types";

import { Data, Effect } from "effect";

import type { Token, TokenKind } from "./tokens.js";

/**
 * Immutable cursor over a token stream. Parsers advance the cursor
 * by returning a new one; they never mutate.
 */
export interface Cursor {
  readonly index: number;
  readonly tokens: readonly Token[];
}

export type Parser<A> = (cursor: Cursor) => ParseResult<A>;

export type ParseResult<A> =
  | { readonly cursor: Cursor; readonly error: ParseError; readonly ok: false }
  | { readonly cursor: Cursor; readonly ok: true; readonly value: A };

type Span = GameIR.Span;

/**
 * Structural parse failure. Grammar gaps are NOT ParseErrors — they
 * become UnknownMove / UnknownEffect nodes at dispatch time.
 * ParseError is reserved for empty input, sub-line before any
 * primary, or malformed turn headers.
 */
export class ParseError extends Data.TaggedError("ParseError")<{
  readonly at?: Span;
  readonly reason: string;
}> {}

// ---------------------------------------------------------------------------
// Cursor helpers
// ---------------------------------------------------------------------------

export function advance(cursor: Cursor, n = 1): Cursor {
  return { index: cursor.index + n, tokens: cursor.tokens };
}

export function currentToken(cursor: Cursor): null | Token {
  return cursor.tokens[cursor.index] ?? null;
}

export function isAtEnd(cursor: Cursor): boolean {
  return cursor.index >= cursor.tokens.length;
}

export function makeCursor(tokens: readonly Token[]): Cursor {
  return { index: 0, tokens };
}

function fail<A>(cursor: Cursor, reason: string, at?: Span): ParseResult<A> {
  return { cursor, error: new ParseError({ at, reason }), ok: false };
}

function ok<A>(value: A, cursor: Cursor): ParseResult<A> {
  return { cursor, ok: true, value };
}

// ---------------------------------------------------------------------------
// Combinators
// ---------------------------------------------------------------------------

/** Never advances. Returns current token (or null at EOF). */
export const peek: Parser<null | Token> = (cursor) =>
  ok(currentToken(cursor), cursor);

/** Advance past all `blank` tokens (does not fail). */
export const skipBlanks: Parser<null> = (cursor) => {
  let c = cursor;
  while (!isAtEnd(c) && currentToken(c)?.kind === "blank") c = advance(c);
  return ok(null, c);
};

/**
 * Try each parser in order; first success wins. If all fail, returns
 * the deepest failure (the one that advanced the cursor furthest).
 */
export function choice<A>(...parsers: readonly Parser<A>[]): Parser<A> {
  return (cursor) => {
    let deepest: null | ParseResult<A> = null;
    for (const p of parsers) {
      const r = p(cursor);
      if (r.ok) return r;
      if (deepest === null || r.cursor.index > deepest.cursor.index) {
        deepest = r;
      }
    }
    return deepest ?? fail(cursor, "choice: no alternatives");
  };
}

/** Fail with a better error message when a structural landmark is expected. */
export function expect<A>(p: Parser<A>, reason: string): Parser<A> {
  return (cursor) => {
    const r = p(cursor);
    if (r.ok) return r;
    return fail(cursor, reason, r.error.at);
  };
}

/** Consume one token of a specific kind. */
export function kind(k: TokenKind): Parser<Token> {
  return satisfy((t) => t.kind === k, k);
}

/**
 * Zero-or-more. Stops when the parser fails without advancing the
 * cursor (guard against infinite loops on non-consuming successes).
 */
export function many<A>(p: Parser<A>): Parser<readonly A[]> {
  return (cursor) => {
    const values: A[] = [];
    let c = cursor;
    for (;;) {
      const r = p(c);
      if (!r.ok) break;
      if (r.cursor.index === c.index) break; // guard: no progress
      values.push(r.value);
      c = r.cursor;
    }
    return ok(values, c);
  };
}

/** Escape hatch: map the parsed value. */
export function map<A, B>(p: Parser<A>, f: (a: A) => B): Parser<B> {
  return (cursor) => {
    const r = p(cursor);
    if (!r.ok) return r;
    return ok(f(r.value), r.cursor);
  };
}

/**
 * Never fails; returns `null` (and doesn't advance) if the parser
 * doesn't match at the current position.
 */
export function optional<A>(p: Parser<A>): Parser<A | null> {
  return (cursor) => {
    const r = p(cursor);
    if (r.ok) return r;
    return ok(null, cursor);
  };
}

/**
 * Bridge into Effect. `runParser` runs a top-level parser and
 * converts a ParseResult into an Effect that either succeeds with
 * the value or fails with a ParseError.
 */
export function runParser<A>(
  p: Parser<A>,
  tokens: readonly Token[],
): Effect.Effect<A, ParseError> {
  return Effect.gen(function* () {
    const r = p(makeCursor(tokens));
    if (!r.ok) return yield* Effect.fail(r.error);
    return r.value;
  });
}

/** Consume one token if `pred` matches; otherwise fail without advancing. */
export function satisfy(
  pred: (t: Token) => boolean,
  label: string,
): Parser<Token> {
  return (cursor) => {
    const t = currentToken(cursor);
    if (t === null) return fail(cursor, `expected ${label}, got end of input`);
    if (!pred(t)) {
      return fail(cursor, `expected ${label}, got ${t.kind} "${t.text}"`, {
        endLine: t.lineNumber,
        startLine: t.lineNumber,
      });
    }
    return ok(t, advance(cursor));
  };
}

/**
 * Run parsers in sequence; return an array of their values.
 * Fails at the first parser that fails.
 */
export function seq<A>(...parsers: readonly Parser<A>[]): Parser<readonly A[]> {
  return (cursor) => {
    const values: A[] = [];
    let c = cursor;
    for (const p of parsers) {
      const r = p(c);
      if (!r.ok) return r;
      values.push(r.value);
      c = r.cursor;
    }
    return ok(values, c);
  };
}

/**
 * Wrap a parser so its result gets an attached `span` covering every
 * token consumed. The builder receives `(value, span)` and returns
 * the (usually mutated) value with span attached.
 */
export function withSpan<A>(
  p: Parser<A>,
  build: (value: A, span: Span) => A,
): Parser<A> {
  return (cursor) => {
    const start = currentToken(cursor);
    const r = p(cursor);
    if (!r.ok) return r;
    // Last consumed token = the token immediately before the new cursor
    const endIndex = r.cursor.index - 1;
    const end = r.cursor.tokens[endIndex] ?? start;
    if (start === null || end === null) return r;
    const span: Span = { endLine: end.lineNumber, startLine: start.lineNumber };
    return ok(build(r.value, span), r.cursor);
  };
}
