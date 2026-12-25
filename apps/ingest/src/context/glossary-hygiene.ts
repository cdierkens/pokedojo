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
] as const;

const RETIRED_GLOSSARY_ID_SET: ReadonlySet<string> = new Set(RETIRED_GLOSSARY_IDS);

export function isRetiredGlossaryId(id: string): boolean {
  return RETIRED_GLOSSARY_ID_SET.has(id);
}
