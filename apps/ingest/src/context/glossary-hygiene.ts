/**
 * Glossary ids that were intentionally retired from the public glossary.
 *
 * The seed script prunes these ids from Firestore and the refiner refuses to
 * recreate them so card-specific verbs, duplicates, and low-value drafts do not
 * return after a future ingest run.
 */
export const RETIRED_GLOSSARY_IDS = [
  "ace-trainer",
  "arvin",
  "bossd",
  "bosss-orders",
  "check_step_ko",
  "checkmate",
  "deck",
  "dragapult-mirror",
  "high-agency-decks",
  "iono",
  "ionod",
  "judged",
  "lcs",
  "league-battle-deck",
  "lgls",
  "mirror-match",
  "nd",
  "pokemon-league",
  "pult",
  "regionals",
  "research",
  "roxanned",
  "skill-expressive-decks",
  "tcg-live",
  "upgrade",
] as const;

const RETIRED_GLOSSARY_ID_SET: ReadonlySet<string> = new Set(RETIRED_GLOSSARY_IDS);

const RETIRED_GLOSSARY_ALIASES = [
  "boss",
  "boss up",
  "bossed",
  "got iono'd",
  "got judged",
  "got n'd",
  "got roxanne'd",
  "judge",
  "n",
  "n to 1",
  "n'd to 1",
  "professor's research",
  "professors research",
  "researched",
  "roxanne",
] as const;

export function normalizeGlossaryKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const RETIRED_GLOSSARY_TERM_KEYS: ReadonlySet<string> = new Set([
  ...RETIRED_GLOSSARY_IDS.map(normalizeGlossaryKey),
  ...RETIRED_GLOSSARY_ALIASES.map(normalizeGlossaryKey),
]);

export function isRetiredGlossaryId(id: string): boolean {
  return RETIRED_GLOSSARY_ID_SET.has(id);
}

export function isRetiredGlossaryTerm(value: string): boolean {
  return RETIRED_GLOSSARY_TERM_KEYS.has(normalizeGlossaryKey(value));
}
