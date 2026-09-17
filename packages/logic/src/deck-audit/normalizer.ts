/**
 * Card ID & Energy Normalizer
 *
 * Provides two key abstractions:
 * 1. cardId() — audit-local key for a card: "{setCode}-{number}" (Live ref, NOT a
 *    Firestore doc id) for regular cards, "energy-{type}" for basic energy.
 * 2. buildCardIdMap() — builds card count/name/ref maps keyed by audit id from a parsed decklist.
 * 3. rekeyRoleMap() — maps role classifications fetched by canonical tcgdex doc id
 *    back onto audit ids so scoring stays keyed by Live refs.
 *
 * Also retains the legacy buildNormalizedCardMap (name-based) for backward compat during migration.
 */

const ENERGY_TYPE_MAP: ReadonlyMap<string, string> = new Map([
  ["{C}", "Colorless"],
  ["{D}", "Darkness"],
  ["{F}", "Fighting"],
  ["{G}", "Grass"],
  ["{L}", "Lightning"],
  ["{M}", "Metal"],
  ["{N}", "Dragon"],
  ["{P}", "Psychic"],
  ["{R}", "Fire"],
  ["{W}", "Water"],
]);

const TCGLIVE_PATTERN = /^Basic \{([A-Z])\} Energy$/;
const CANONICAL_PATTERN = /^(Colorless|Darkness|Fighting|Grass|Lightning|Metal|Dragon|Psychic|Fire|Water) Energy$/;

interface CardIdMapResult {
  /** Card ID → copy count */
  readonly cardCounts: Map<string, number>;
  /** Card ID → display name (normalized for energy) */
  readonly cardNames: Map<string, string>;
  /** Audit id → Live ref for non-energy cards; resolve to doc ids via CardSearch.getByRef. */
  readonly cardRefs: Map<string, { readonly collectorNumber: string; readonly setCode: string }>;
}

interface DecklistSection {
  readonly entries: readonly {
    readonly count: number;
    readonly name: string;
    readonly ref: { readonly collectorNumber: string; readonly setCode: string; };
  }[];
}

/**
 * Build card count and name maps keyed by card ID from a parsed decklist.
 */
export function buildCardIdMap(sections: readonly DecklistSection[]): CardIdMapResult {
  const cardCounts = new Map<string, number>();
  const cardNames = new Map<string, string>();
  const cardRefs = new Map<string, { readonly collectorNumber: string; readonly setCode: string }>();

  for (const section of sections) {
    for (const entry of section.entries) {
      const id = cardId(entry.name, entry.ref.setCode, entry.ref.collectorNumber);
      cardCounts.set(id, (cardCounts.get(id) ?? 0) + entry.count);
      if (!cardNames.has(id)) {
        cardNames.set(id, normalizeEnergyName(entry.name));
      }
      if (!id.startsWith("energy-") && !cardRefs.has(id)) {
        cardRefs.set(id, { collectorNumber: entry.ref.collectorNumber, setCode: entry.ref.setCode });
      }
    }
  }

  return { cardCounts, cardNames, cardRefs };
}

/**
 * Build a card count map from a decklist with normalized energy names.
 * @deprecated Use buildCardIdMap for card-ID-based keying.
 */
export function buildNormalizedCardMap(
  sections: readonly { entries: readonly { count: number; name: string }[] }[],
): Map<string, number> {
  const cards = new Map<string, number>();
  for (const section of sections) {
    for (const entry of section.entries) {
      const name = normalizeEnergyName(entry.name);
      cards.set(name, (cards.get(name) ?? 0) + entry.count);
    }
  }
  return cards;
}

/**
 * Produce a stable card ID. Energy cards get synthetic "energy-{type}" keys
 * (since all printings are functionally identical). All others get "{setCode}-{number}".
 */
export function cardId(name: string, setCode: string, collectorNumber: string): string {
  const normalized = normalizeEnergyName(name);
  if (CANONICAL_PATTERN.test(normalized)) {
    const typeName = normalized.replace(" Energy", "").toLowerCase();
    return `energy-${typeName}`;
  }
  return `${setCode}-${collectorNumber}`;
}

/**
 * Normalize an energy card name to canonical form (e.g., "Psychic Energy").
 * Returns the original name unchanged if it's not an energy card.
 */
export function normalizeEnergyName(name: string): string {
  if (CANONICAL_PATTERN.test(name)) {
    return name;
  }

  const match = TCGLIVE_PATTERN.exec(name);
  if (match) {
    const code = `{${match[1]}}`;
    const typeName = ENERGY_TYPE_MAP.get(code);
    if (typeName) {
      return `${typeName} Energy`;
    }
  }

  for (const [, typeName] of ENERGY_TYPE_MAP) {
    if (name.includes(typeName) && name.toLowerCase().includes("energy")) {
      return `${typeName} Energy`;
    }
  }

  return name;
}

/**
 * Re-key classifications fetched by canonical doc id onto audit ids.
 * Audit ids with no doc id, or whose doc id was not classified, plus any
 * `passthroughUnclassified` ids (e.g. energy) are reported as unclassified.
 */
export function rekeyRoleMap<Roles>(
  classifiedByDocId: ReadonlyMap<string, Roles>,
  auditIdToDocId: ReadonlyMap<string, null | string>,
  passthroughUnclassified: readonly string[] = [],
): { classified: Map<string, Roles>; unclassified: string[] } {
  const classified = new Map<string, Roles>();
  const unclassified: string[] = [];
  for (const [auditId, docId] of auditIdToDocId) {
    const roles = docId === null ? undefined : classifiedByDocId.get(docId);
    if (roles === undefined) {
      unclassified.push(auditId);
    } else {
      classified.set(auditId, roles);
    }
  }
  unclassified.push(...passthroughUnclassified);
  return { classified, unclassified };
}
