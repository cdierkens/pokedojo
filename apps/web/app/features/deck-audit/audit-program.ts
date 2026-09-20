import type { DeckIdentityResult, OrphanWarning, ParsedDecklist } from "@pokedojo/logic";

import {
  ArchetypeProfileQueries,
  CardFunctionQueries,
  CardSearch,
  type CardSearchQueryError,
  type FirestoreInfraError,
} from "@pokedojo/db";
import {
  buildCardIdMap,
  computeOverlay,
  deriveRoleMap,
  detectOrphans,
  generateCoaching,
  matchArchetype,
  rekeyRoleMap,
  scoreDeck,
} from "@pokedojo/logic";
import { Effect } from "effect";

type AuditDeckError = CardSearchQueryError | FirestoreInfraError;
type AuditDeckServices = ArchetypeProfileQueries | CardFunctionQueries | CardSearch;

const resolvedPair = (auditId: string, docId: null | string): readonly [string, null | string] => [auditId, docId];

export const auditDeck = (
  parsed: ParsedDecklist,
): Effect.Effect<DeckIdentityResult, AuditDeckError, AuditDeckServices> =>
  Effect.gen(function* () {
    const { cardCounts, cardNames, cardRefs } = buildCardIdMap(parsed.sections);
    const energyIds = [...cardCounts.keys()].filter((id) => !cardRefs.has(id));

    const cardSearch = yield* CardSearch;
    const resolvedPairs = yield* Effect.all(
      [...cardRefs].map(([auditId, ref]) =>
        cardSearch.getByRef(ref).pipe(Effect.map((card) => resolvedPair(auditId, card?.docId ?? null))),
      ),
      { concurrency: 10 },
    );
    const auditIdToDocId = new Map<string, null | string>(resolvedPairs);
    const docIds = resolvedPairs.flatMap(([, docId]) => (docId === null ? [] : [docId]));

    const functionQueries = yield* CardFunctionQueries;
    const classifiedByDocId = deriveRoleMap(yield* functionQueries.getForCards(docIds));
    const { classified, unclassified } = rekeyRoleMap(classifiedByDocId, auditIdToDocId, energyIds);

    const radar = scoreDeck(parsed, classified);
    const coaching = generateCoaching(radar);

    const profileQueries = yield* ArchetypeProfileQueries;
    const docs = yield* profileQueries.listAll();
    const profiles = docs.map((doc) => ({
      ...doc,
      coreCards: [...doc.coreCards],
      variableCards: [...doc.variableCards],
    }));

    const match = matchArchetype(parsed, profiles);

    let archetypeOverlay: DeckIdentityResult["archetypeOverlay"];
    let orphans: readonly OrphanWarning[] = [];

    if (match) {
      orphans = detectOrphans(parsed, match.profile);

      const overlayCoreCards = match.profile.coreCards.map((c) => ({
        avgCopies: c.avgCopies,
        category: c.category,
        name: c.name,
        weightedInclusion: c.weightedInclusion,
      }));
      const overlayRadar = computeOverlay(overlayCoreCards, classified);

      const CORE_OVERLAP_EXACT_THRESHOLD = 1;
      const confidence = match.matchScore >= CORE_OVERLAP_EXACT_THRESHOLD ? "exact" : "partial";

      archetypeOverlay = {
        archetype: match.profile.variantName,
        confidence,
        radar: overlayRadar,
        sampleSize: match.profile.sampleSize,
      };
    }

    const unclassifiedNames = unclassified.map((id) => cardNames.get(id) ?? id);

    return {
      archetypeOverlay,
      coaching,
      orphans,
      radar,
      unclassifiedCards: unclassifiedNames,
    };
  });
