import type { CardReference } from "@pokedojo/logic";

import { parseDecklist } from "@pokedojo/logic";

const FENCE_RE = /```decklist\n?([\s\S]*?)```/g;

/**
 * Extract decklist fences from raw markdown and return all card references.
 * Used server-side to resolve faces before render.
 */
export function extractDecklistRefs(markdown: string): CardReference[] {
  const refs: CardReference[] = [];
  for (const match of markdown.matchAll(FENCE_RE)) {
    const text = match[1];
    if (text) {
      const decklist = parseDecklist(text);
      for (const section of decklist.sections) {
        for (const entry of section.entries) {
          refs.push(entry.ref);
        }
      }
    }
  }
  return refs;
}
