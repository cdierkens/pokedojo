import type { CardReference } from "@pokedojo/logic";

import { parseDecklist } from "@pokedojo/logic";

const FENCE_RE = /```decklist\n?([\s\S]*?)```/g;
const MARKDOWN_CARD_RE = /<Card\b[^>]*\bref=["']([^"']+)["'][^>]*>/g;
const MARKDOWN_CARD_REF_RE = /^([A-Z][A-Z0-9]*)-([A-Z0-9][A-Z0-9-]*)$/;
const CARD_STRIP_RE = /<CardStrip\b[^>]*\brefs=["']([^"']+)["'][^>]*>/g;

/** Refs listed in `<CardStrip refs="SET-N SET-N" />` tags, so strip images prefetch with the rest. */
export function extractCardStripRefs(markdown: string): CardReference[] {
  const refs: CardReference[] = [];
  for (const match of markdown.matchAll(CARD_STRIP_RE)) {
    const rawRefs = match[1];
    if (rawRefs === undefined) continue;
    for (const ref of parseCardStripRefs(rawRefs)) {
      refs.push(ref);
    }
  }
  return refs;
}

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

export function extractMarkdownCardRefs(markdown: string): CardReference[] {
  const refs: CardReference[] = [];
  for (const match of markdown.matchAll(MARKDOWN_CARD_RE)) {
    const rawRef = match[1];
    if (rawRef === undefined) continue;

    const ref = parseMarkdownCardRef(rawRef);
    if (ref !== null) {
      refs.push(ref);
    }
  }
  return refs;
}

export function markdownCardRefKey(ref: CardReference): string {
  const collectorNumber = /^\d+$/.test(ref.collectorNumber)
    ? ref.collectorNumber.replace(/^0+/, "") || "0"
    : ref.collectorNumber;

  return `${ref.setCode}-${collectorNumber}`;
}

/** Split a whitespace-separated refs attribute into parsed refs, dropping invalid ones. */
export function parseCardStripRefs(rawRefs: string): CardReference[] {
  const refs: CardReference[] = [];
  for (const rawRef of rawRefs.split(/\s+/)) {
    if (rawRef.length === 0) continue;
    const ref = parseMarkdownCardRef(rawRef);
    if (ref !== null) refs.push(ref);
  }
  return refs;
}

export function parseMarkdownCardRef(rawRef: string): CardReference | null {
  const match = MARKDOWN_CARD_REF_RE.exec(rawRef.trim());
  if (match === null) return null;

  const setCode = match[1];
  const collectorNumber = match[2];
  if (setCode === undefined || collectorNumber === undefined) return null;

  return { collectorNumber, setCode };
}
