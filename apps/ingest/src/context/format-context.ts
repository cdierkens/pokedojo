/**
 * Context Document Formatter — assembles all context layers into a single
 * structured document for Vertex AI context caching.
 *
 * The document is injected as cached content so the LLM can reference
 * authoritative card data, glossary terms, and nicknames during all passes.
 */

import type { CardNicknameEntry } from "./card-nicknames.js";
import type { GlossaryEntry } from "./tcg-glossary.js";

import { filterNicknamesForDecklists, formatNicknamesForContext } from "./card-nicknames.js";
import { formatGlossaryForContext } from "./tcg-glossary.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DecklistCard {
  readonly cardId: string;
  readonly count: number;
  readonly name: string;
  readonly set: string;
}

export interface DecklistContext {
  readonly cards: readonly HydratedDecklistCard[];
  readonly player: string;
}

export interface FormatContextOptions {
  readonly decklistA: DecklistContext;
  readonly decklistB: DecklistContext;
  readonly glossary: readonly GlossaryEntry[];
  readonly nicknames?: readonly CardNicknameEntry[];
}

export interface HydratedDecklistCard extends DecklistCard {
  readonly abilities?: readonly string[];
  readonly attacks?: readonly string[];
  readonly hp?: number;
  readonly retreatCost?: number;
  readonly types?: readonly string[];
  readonly weakness?: string;
}

// ---------------------------------------------------------------------------
// Formatter
// ---------------------------------------------------------------------------

/**
 * Assemble the full context document for caching.
 * This becomes the cached content sent to Vertex AI.
 */
export function formatContextDocument(options: FormatContextOptions): string {
  const sections: string[] = [];

  // Header
  sections.push("# Match Context — Authoritative Card Data\n");
  sections.push("You MUST only reference cards that appear in the decklists below.");
  sections.push("If a card is played, it MUST be one of these cards. Do NOT hallucinate card IDs or set codes.\n");

  // Decklists
  sections.push("## Decklists\n");
  sections.push(formatDecklist(options.decklistA));
  sections.push("");
  sections.push(formatDecklist(options.decklistB));

  // Nicknames (auto-filtered if not pre-filtered)
  const nicknames = options.nicknames ?? filterNicknamesForDecklists([
    ...options.decklistA.cards.map((c) => c.name),
    ...options.decklistB.cards.map((c) => c.name),
  ]);
  const nicknameSection = formatNicknamesForContext(nicknames);
  if (nicknameSection) {
    sections.push("");
    sections.push(nicknameSection);
  }

  // Glossary
  sections.push("");
  sections.push(formatGlossaryForContext(options.glossary));

  return sections.join("\n");
}

function formatDecklist(deck: DecklistContext): string {
  const lines = [`### ${deck.player}'s Decklist\n`];

  for (const card of deck.cards) {
    const parts = [`- ${card.count}x **${card.name}** (${card.set} ${card.cardId})`];
    const details: string[] = [];

    if (card.hp) details.push(`HP ${card.hp}`);
    if (card.types && card.types.length > 0) details.push(card.types.join("/"));
    if (card.weakness) details.push(`Weak: ${card.weakness}`);
    if (card.retreatCost !== undefined) details.push(`Retreat: ${card.retreatCost}`);

    if (details.length > 0) {
      parts.push(`  [${details.join(" | ")}]`);
    }

    if (card.attacks && card.attacks.length > 0) {
      parts.push(`  Attacks: ${card.attacks.join("; ")}`);
    }
    if (card.abilities && card.abilities.length > 0) {
      parts.push(`  Abilities: ${card.abilities.join("; ")}`);
    }

    lines.push(parts.join("\n"));
  }

  return lines.join("\n");
}
