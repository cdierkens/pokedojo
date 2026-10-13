const SUB_STRING_PREFIX = "   • ";
const SUB_ENTRY_PREFIX = "- ";

/** Tag + content for one line, mirroring the parser's `contentLine` classification. */
const classify = (rawLine: string): string | null => {
  const line = rawLine.replace(/\s+$/u, "");
  if (line === "") return null;
  if (line.startsWith(SUB_STRING_PREFIX)) return `S\t${line.slice(SUB_STRING_PREFIX.length)}`;
  if (line.startsWith(SUB_ENTRY_PREFIX)) return `E\t${line.slice(SUB_ENTRY_PREFIX.length).trim()}`;
  return `H\t${line.trim()}`;
};

/**
 * Canonical form of a battle log for identity (the Synced log key). Mirrors the
 * parser's `contentLine` classification: logs whose lines classify to the same
 * (kind, content) sequence normalise identically; a kind difference never
 * collides. The output is an identity string, not a parseable log.
 */
export const normalizeBattleLog = (raw: string): string =>
  raw
    .split(/\r?\n/u)
    .map(classify)
    .filter((line): line is string => line !== null)
    // Fixed one-char tag before the first tab, and content can't hold "\n", so the encoding is unambiguous.
    .join("\n");
