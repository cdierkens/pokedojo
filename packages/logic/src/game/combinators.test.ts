import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { Token } from "./tokens.js";

import {
  choice,
  kind,
  makeCursor,
  many,
  optional,
  ParseError,
  runParser,
  satisfy,
  seq,
  withSpan,
} from "./combinators.js";

function tok(k: Token["kind"], text: string, lineNumber: number): Token {
  return { indent: 0, kind: k, lineNumber, raw: text, text };
}

const SAMPLE: readonly Token[] = [
  tok("setup-header", "Setup", 1),
  tok("primary", "line a", 2),
  tok("primary", "line b", 3),
  tok("turn-header", "cdierkens's Turn", 4),
];

describe("combinators", () => {
  it("satisfy consumes matching token and advances", () => {
    const p = satisfy((t) => t.kind === "setup-header", "setup");
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.text).toBe("Setup");
      expect(r.cursor.index).toBe(1);
    }
  });

  it("satisfy fails without advancing on mismatch", () => {
    const p = satisfy((t) => t.kind === "turn-header", "turn");
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.cursor.index).toBe(0);
  });

  it("seq runs parsers in order and collects results", () => {
    const p = seq(kind("setup-header"), kind("primary"), kind("primary"));
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toHaveLength(3);
      expect(r.cursor.index).toBe(3);
    }
  });

  it("choice returns first success", () => {
    const p = choice(kind("turn-header"), kind("setup-header"));
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.text).toBe("Setup");
  });

  it("optional returns null on no-match without advancing", () => {
    const p = optional(kind("turn-header"));
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBeNull();
      expect(r.cursor.index).toBe(0);
    }
  });

  it("many collects until first non-match", () => {
    const p = many(kind("primary"));
    // Start cursor at index 1 (skipping setup header)
    const r = p({ index: 1, tokens: SAMPLE });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toHaveLength(2);
      expect(r.cursor.index).toBe(3);
    }
  });

  it("withSpan attaches a source span covering all consumed tokens", () => {
    const inner = seq(kind("setup-header"), kind("primary"));
    const wrapped = withSpan(inner, (value, _span) => value);
    // Use a probe cursor to also assert what the cursor advanced to
    const cursor = makeCursor(SAMPLE);
    const r = wrapped(cursor);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.cursor.index).toBe(2);
  });

  it("withSpan builder receives correct start/end lines", () => {
    let captured: null | { endLine: number; startLine: number } = null;
    const p = withSpan(
      seq(kind("setup-header"), kind("primary"), kind("primary")),
      (value, span) => {
        captured = span;
        return value;
      },
    );
    const r = p(makeCursor(SAMPLE));
    expect(r.ok).toBe(true);
    expect(captured).toEqual({ endLine: 3, startLine: 1 });
  });

  it("runParser converts a success to Effect success", async () => {
    const p = kind("setup-header");
    const value = await Effect.runPromise(runParser(p, SAMPLE));
    expect(value.text).toBe("Setup");
  });

  it("runParser converts failure to a ParseError", async () => {
    const p = kind("turn-header");
    const result = await Effect.runPromise(
      runParser(p, SAMPLE).pipe(
        Effect.match({
          onFailure: (e) => ({ tag: e._tag }),
          onSuccess: () => ({ tag: "ok" }),
        }),
      ),
    );
    expect(result.tag).toBe("ParseError");
  });

  it("ParseError is a tagged error", () => {
    const e = new ParseError({ reason: "boom" });
    expect(e._tag).toBe("ParseError");
    expect(e.reason).toBe("boom");
  });
});
