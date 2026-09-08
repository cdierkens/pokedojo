import type { CardFace, CardReference } from "@pokedojo/logic";

/**
 * CLIENT-ONLY module-level cache of resolved card faces keyed by a
 * CardReference. Never call from a loader/action or any server code — this
 * per-process Map would bleed data across requests if written server-side.
 * Writes only happen in client fetch callbacks.
 */
const cache = new Map<string, CardFace>();

/** Key a card reference in the cache. */
export function cardCacheKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}

/** Test/teardown helper. */
export function clearCache(): void {
  cache.clear();
}

export function getCachedCard(key: string): CardFace | null {
  return cache.get(key) ?? null;
}

export function setCachedCard(key: string, card: CardFace): void {
  cache.set(key, card);
}
