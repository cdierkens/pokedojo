import type { GameIR } from "@pokedojo/types";

/**
 * Render an annotated view of the source log: one line per source
 * line, with the recognized Move/Effect kind suffixed. Unknown lines
 * are marked `<< UNKNOWN`. Useful for iterating on the grammar.
 *
 * Example line:
 *   47 | Kingofslowbros conceded. cdierkens wins.    << CONCEDE
 */
export function annotateGame(game: GameIR.Game): string {
  // Build a lineNumber → label map from the IR tree.
  const labels = new Map<number, string>();

  for (const turn of game.turns) {
    labels.set(turn.span.startLine, `TURN ${String(turn.turnNumber)}`);
    for (const move of turn.moves) {
      const label =
        move.type === "action" ? `ACTION ${move.kind}` : `EVENT ${move.kind}`;
      for (let ln = move.span.startLine; ln <= move.span.endLine; ln++) {
        if (!labels.has(ln)) labels.set(ln, label);
      }
      if (move.type === "action") {
        for (const eff of move.effects) {
          for (let ln = eff.span.startLine; ln <= eff.span.endLine; ln++) {
            if (!labels.has(ln)) labels.set(ln, `  EFFECT ${eff.kind}`);
          }
        }
      }
    }
  }

  const lines = game.source.split("\n");
  const width = String(lines.length).length;
  const rendered: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNumber = i + 1;
    const trimmed = raw.trim();
    const label = labels.get(lineNumber);
    const suffix =
      trimmed.length === 0
        ? ""
        : label !== undefined
          ? `    << ${label}`
          : "    << UNKNOWN";
    rendered.push(`${String(lineNumber).padStart(width)} | ${raw}${suffix}`);
  }
  return rendered.join("\n");
}

/**
 * List moves parsed as UNKNOWN — useful for surfacing "grammar gap"
 * lines to the user for iteration on the grammar.
 */
export function unparsedMoves(
  game: GameIR.Game,
): readonly { readonly lineNumber: number; readonly raw: string }[] {
  const out: { lineNumber: number; raw: string }[] = [];
  for (const turn of game.turns) {
    for (const move of turn.moves) {
      if (move.type === "action" && move.kind === "UNKNOWN") {
        out.push({ lineNumber: move.span.startLine, raw: move.raw });
      }
    }
  }
  return out;
}
