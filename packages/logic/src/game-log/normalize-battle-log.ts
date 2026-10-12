/**
 * Canonical form of a battle log for identity (the Synced log key). Mirrors
 * exactly what `parseBattleLog` ignores: line endings, trailing whitespace and
 * blank lines. Two logs with the same normal form parse to the same AST.
 */
export const normalizeBattleLog = (raw: string): string =>
  raw
    .split(/\r?\n/u)
    .map((line) => line.replace(/\s+$/u, ""))
    .filter((line) => line !== "")
    // No whole-string trim: leading whitespace marks sub-entries and is significant to the parser.
    .join("\n");
