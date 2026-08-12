import type { BattleLog, MainEntry, SubEntry } from "@pokedojo/types";

export const CONFIDENCE_THRESHOLD = 0.3;

export interface ArchetypeDetection {
  readonly archetype: string;
  readonly confidence: number;
  readonly matchedSignatureCards: readonly string[];
}

export interface ArchetypeDetectionProfile {
  readonly archetype: string;
  readonly coreCards: readonly {
    readonly name: string;
    readonly weightedInclusion: number;
  }[];
  readonly signatureCards: readonly string[];
}

interface ScoredDetection extends ArchetypeDetection {
  readonly coreTiebreaker: number;
}

export const detectOpponentArchetype = (args: {
  readonly opponentCardNames: ReadonlySet<string>;
  readonly profiles: readonly ArchetypeDetectionProfile[];
}): readonly ArchetypeDetection[] => {
  const normalizedOpponentCards = normalizeSet(args.opponentCardNames);
  const scored: ScoredDetection[] = [];

  for (const profile of args.profiles) {
    if (profile.signatureCards.length === 0) continue;
    const matchedSignatureCards = profile.signatureCards.filter((card) =>
      normalizedOpponentCards.has(normalizeCardName(card)),
    );
    const confidence = matchedSignatureCards.length / profile.signatureCards.length;
    if (confidence < CONFIDENCE_THRESHOLD) continue;

    const coreTiebreaker = profile.coreCards.reduce(
      (sum, card) => sum + (normalizedOpponentCards.has(normalizeCardName(card.name)) ? card.weightedInclusion : 0),
      0,
    );

    scored.push({
      archetype: profile.archetype,
      confidence,
      coreTiebreaker,
      matchedSignatureCards,
    });
  }

  return scored
    .sort((a, b) => b.confidence - a.confidence || b.coreTiebreaker - a.coreTiebreaker || a.archetype.localeCompare(b.archetype))
    .map(({ archetype, confidence, matchedSignatureCards }) => ({
      archetype,
      confidence,
      matchedSignatureCards,
    }));
};

export const collectOpponentCardNames = (
  parsed: BattleLog,
  opponentName: string,
): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    for (const main of phase.mainEntries) {
      collectCardsFromNode(names, main, opponentName);
      for (const sub of main.subEntries) collectCardsFromNode(names, sub, opponentName);
    }
  }
  return names;
};

function add(names: Set<string>, value: string | undefined): void {
  const trimmed = value?.trim();
  if (trimmed !== undefined && trimmed.length > 0 && !isCardCount(trimmed)) names.add(trimmed);
}

function addBulletCards(names: Set<string>, value: null | string): void {
  if (value === null) return;
  for (const line of value.split("\n")) {
    for (const chunk of line.split(",")) add(names, chunk);
  }
}

function collectCardsFromNode(names: Set<string>, node: MainEntry | SubEntry, opponentName: string): void {
  const groups = node.event.groups;
  if (groups.playerName === opponentName) {
    add(names, groups.cardName);
    add(names, groups.sourceCardName);
    add(names, groups.targetCardName);
    add(names, groups.pokemonCardName);
    add(names, groups.attackingPokemonCardName);
    add(names, groups.targetPokemonCardName);
    addBulletCards(names, "subString" in node ? node.subString : null);
  }
  if (groups.attackingPlayerName === opponentName) {
    add(names, groups.attackingPokemonCardName);
  }
  if (groups.defendingPlayerName === opponentName) {
    add(names, groups.targetPokemonCardName);
  }
  if (groups.sourcePlayerName === opponentName) {
    add(names, groups.sourcePokemonCardName);
    add(names, groups.sourceCardName);
  }
  if (groups.targetPlayerName === opponentName) {
    add(names, groups.targetPokemonCardName);
    add(names, groups.targetCardName);
    add(names, groups.cardName);
  }
}

function isCardCount(value: string): boolean {
  return /^(?:a|\d+) cards?$/iu.test(value);
}

function normalizeCardName(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function normalizeSet(values: ReadonlySet<string>): Set<string> {
  const normalized = new Set<string>();
  for (const value of values) normalized.add(normalizeCardName(value));
  return normalized;
}
