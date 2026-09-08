import type { CardFace, CardReference } from "@pokedojo/logic";

const cache = new Map<string, CardFace>();

/** Module-level cache of resolved card faces keyed by a CardReference. */
export function cardCacheKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}

export function clearCache(): void {
  cache.clear();
}

export function getCachedCard(key: string): CardFace | null {
  return cache.get(key) ?? null;
}

export function setCachedCard(key: string, card: CardFace): void {
  cache.set(key, card);
}
