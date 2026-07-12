/**
 * Result of the lexer: one Token per source line, with position for
 * source spans and a coarse kind for the parser to dispatch on.
 */

export interface Token {
  readonly indent: number;      // leading whitespace count, before text
  readonly kind: TokenKind;
  readonly lineNumber: number;  // 1-based
  readonly raw: string;         // verbatim source line (no trailing \n)
  readonly text: string;        // trimmed content, empty for blank
}

export type TokenKind =
  | "blank"
  | "bullet"
  | "decoration"
  | "primary"
  | "setup-header"
  | "sub"
  | "turn-header";
