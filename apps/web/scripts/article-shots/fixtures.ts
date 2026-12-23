/**
 * Fixed demo data for the Workshop tracker article screenshots. Logs are
 * real parser fixtures with the opponent handle renamed so every variant has
 * a distinct dedupe key.
 */

export const DECK_NAME = "Slowking";
export const DECK_ARCHETYPE = "Slowking";
export const DEVICE_LABEL = "Gaming PC";
export const LOCAL_PLAYER_NAME = "cdierkens";
export const TRACKER_EMAIL = "article-shots@example.com";

export const DECKLIST = `Pokémon: 12
4 Slowpoke SCR 57
3 Slowking SCR 58
2 Kyurem SFA 47
1 Lillie's Clefairy ex JTG 56
1 Mega Kangaskhan ex MEG 104
1 Fezandipiti ex SFA 38

Trainer: 34
4 Ultra Ball MEG 131
4 Poké Pad POR 81
4 Wondrous Patch POR 117
4 Buddy-Buddy Poffin TEF 144
4 Lillie's Determination MEG 119
4 Ciphermaniac's Codebreaking TEF 145
4 Boss's Orders PAL 172
3 Night Stretcher SFA 61
1 Academy at Night SFA 54
1 Risky Ruins MEG 127
1 Iris's Fighting Spirit JTG 149

Energy: 14
10 Basic Psychic Energy SVE 5
4 Telepathic Psychic Energy POR 88

Total Cards: 60
`;

export const DECK_HINT = {
  archetype: { cards: ["Slowpoke", "Slowking"], id: "local:slowking", label: "Slowking" },
  decklist: DECKLIST,
  format: "TEF-30C",
  identity: { deckId: "local:slowking", hashVersion: 1, listId: "local:slowking-tef-30c" },
  opponentArchetype: { cards: ["Weedle", "Kakuna", "Beedrill ex"], id: "local:beedrill", label: "Beedrill" },
};

export interface BaseLogs {
  readonly beedrill: string;
  readonly excadrill: string;
  readonly froslass: string;
  readonly greninja: string;
}

export interface GameLogFixture {
  readonly archetype: string;
  readonly log: string;
  readonly opponentName: string;
}

export interface InboxLogFixture {
  readonly log: string;
  readonly minutesAgo: number;
  readonly withDeckHint: boolean;
}

const renameOpponent = (log: string, from: string, to: string): string => log.replaceAll(from, to);

export const buildGameLogs = (base: BaseLogs): readonly GameLogFixture[] => [
  {
    archetype: "Beedrill",
    log: renameOpponent(base.beedrill, "Wonder_Squid", "MysticMoth"),
    opponentName: "MysticMoth",
  },
  {
    archetype: "Froslass",
    log: renameOpponent(base.froslass, "TSLAUJ", "MillyG"),
    opponentName: "MillyG",
  },
  {
    archetype: "Greninja",
    log: renameOpponent(base.greninja, "Kingofslowbros", "FrogFanDan"),
    opponentName: "FrogFanDan",
  },
  {
    archetype: "Mega Excadrill",
    log: renameOpponent(base.excadrill, "Flyfrod", "DrillbitMo"),
    opponentName: "DrillbitMo",
  },
  {
    archetype: "Beedrill",
    log: renameOpponent(base.beedrill, "Wonder_Squid", "BugCatcherJo"),
    opponentName: "BugCatcherJo",
  },
  {
    archetype: "Froslass",
    log: renameOpponent(base.froslass, "TSLAUJ", "SnowlineSam"),
    opponentName: "SnowlineSam",
  },
  {
    archetype: "Greninja",
    log: renameOpponent(base.greninja, "Kingofslowbros", "ShurikenJo"),
    opponentName: "ShurikenJo",
  },
  {
    archetype: "Beedrill",
    log: renameOpponent(base.beedrill, "Wonder_Squid", "CinderKite"),
    opponentName: "CinderKite",
  },
];

export const buildInboxLogs = (base: BaseLogs): readonly InboxLogFixture[] => [
  {
    log: renameOpponent(base.beedrill, "Wonder_Squid", "TideCaller"),
    minutesAgo: 9,
    withDeckHint: true,
  },
  {
    log: renameOpponent(base.froslass, "TSLAUJ", "MoonlitMira"),
    minutesAgo: 24,
    withDeckHint: false,
  },
  {
    log: renameOpponent(base.greninja, "Kingofslowbros", "ShadowFrog"),
    minutesAgo: 41,
    withDeckHint: false,
  },
  {
    log: renameOpponent(base.excadrill, "Flyfrod", "SteelDigger"),
    minutesAgo: 63,
    withDeckHint: false,
  },
];

export interface ArchetypeProfileFixture {
  readonly archetype: string;
  readonly coreCards: readonly CoreCardFixture[];
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly parentArchetype: string;
  readonly signatureCards: readonly string[];
  readonly totalWeightedLists: number;
  readonly variableCards: readonly VariableCardFixture[];
  readonly variantName: string;
}

export interface CoreCardFixture {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  readonly name: string;
  readonly weightedInclusion: number;
}

export interface VariableCardFixture {
  readonly avgCopies: number;
  readonly inclusion: number;
  readonly name: string;
}

const profile = (
  archetype: string,
  signatureCards: readonly string[],
  coreCards: readonly CoreCardFixture[],
  totalWeightedLists: number,
): ArchetypeProfileFixture => ({
  archetype,
  coreCards,
  formatWindow: "TEF-30C",
  lastUpdated: "2026-12-15",
  parentArchetype: "",
  signatureCards,
  totalWeightedLists,
  variableCards: [],
  variantName: archetype,
});

export const ARCHETYPE_PROFILES: readonly ArchetypeProfileFixture[] = [
  profile(
    "Slowking",
    ["Slowpoke", "Slowking"],
    [
      { avgCopies: 4, category: "pokemon", name: "Slowpoke", weightedInclusion: 0.98 },
      { avgCopies: 3.1, category: "pokemon", name: "Slowking", weightedInclusion: 0.95 },
      { avgCopies: 2.4, category: "pokemon", name: "Kyurem", weightedInclusion: 0.81 },
      { avgCopies: 3.2, category: "trainer", name: "Ciphermaniac's Codebreaking", weightedInclusion: 0.92 },
    ],
    184,
  ),
  profile(
    "Beedrill",
    ["Weedle", "Kakuna", "Beedrill ex"],
    [
      { avgCopies: 4, category: "pokemon", name: "Weedle", weightedInclusion: 0.99 },
      { avgCopies: 4, category: "pokemon", name: "Kakuna", weightedInclusion: 0.99 },
      { avgCopies: 3.2, category: "pokemon", name: "Beedrill ex", weightedInclusion: 0.97 },
    ],
    112,
  ),
  profile(
    "Froslass",
    ["Snorunt", "Froslass", "Phantump"],
    [
      { avgCopies: 3.4, category: "pokemon", name: "Snorunt", weightedInclusion: 0.93 },
      { avgCopies: 3.3, category: "pokemon", name: "Froslass", weightedInclusion: 0.96 },
      { avgCopies: 2.8, category: "pokemon", name: "Phantump", weightedInclusion: 0.88 },
    ],
    96,
  ),
  profile(
    "Greninja",
    ["Froakie", "Frogadier", "Greninja ex"],
    [
      { avgCopies: 4, category: "pokemon", name: "Froakie", weightedInclusion: 0.98 },
      { avgCopies: 4, category: "pokemon", name: "Frogadier", weightedInclusion: 0.97 },
      { avgCopies: 2.9, category: "pokemon", name: "Greninja ex", weightedInclusion: 0.94 },
    ],
    128,
  ),
  profile(
    "Mega Excadrill",
    ["Drilbur", "Metang", "Mega Excadrill ex"],
    [
      { avgCopies: 3.8, category: "pokemon", name: "Drilbur", weightedInclusion: 0.97 },
      { avgCopies: 3.3, category: "pokemon", name: "Metang", weightedInclusion: 0.94 },
      { avgCopies: 2.7, category: "pokemon", name: "Mega Excadrill ex", weightedInclusion: 0.95 },
    ],
    84,
  ),
];

export interface BaselineFixture {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}

const baseline = (opponentArchetype: string, winPct: number, matchCount: number): BaselineFixture => ({
  archetype: "Slowking",
  formatWindow: "TEF-30C",
  lastUpdated: "2026-12-15",
  matchCount,
  opponentArchetype,
  winPct,
});

export const BASELINES: readonly BaselineFixture[] = [
  baseline("Beedrill", 0.62, 182),
  baseline("Froslass", 0.55, 204),
  baseline("Greninja", 0.41, 167),
  baseline("Mega Excadrill", 0.58, 131),
];
