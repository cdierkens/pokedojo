export { facetWords, rangeText, stripAbsorbedFacets, stripFacetWords } from "./absorbed-words.js";
export { cosineSimilarity } from "./cosine.js";
export { extractExplicitAttackEnergy, extractExplicitType, normalizeEnergyType, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";
export { energyTypeWords } from "./energy-type.js";
export { extractExplicitCategory, normalizeCategory, stripCategoryWords } from "./explicit-category.js";
export type { ExplicitCategory } from "./explicit-category.js";
export { entryMatchesSelector, hasAnyFacet, matchesFacets } from "./facets.js";
export type { FacetCardInput } from "./facets.js";
export { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
export type { FusionWeights, ModalityScores } from "./fusion.js";
export { FACET_KEYS, facetMemberText, facetValueText, isFacetAsserted, isFacetRange, resolveFacets, shadowedKeys } from "./precedence.js";
export type { FacetKey } from "./precedence.js";
export {
  canonicalizeCardSearchQuotaIp,
  CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR,
  CARD_SEARCH_QUOTA_RETENTION_MS,
  CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR,
  CardSearchQuotaExceededError,
  CardSearchQuotaStore,
  CardSearchQuotaStoreError,
} from "./quota.js";
export type { CardSearchQuotaBucket, CardSearchQuotaContext, CardSearchQuotaStoreService } from "./quota.js";
export { sparseTokenScore, tokenize } from "./sparse.js";
export { CARD_FUNCTION_DEFINITIONS, isSourceAllowedForVerb, isTargetAllowedForVerb, renderTaxonomyPrompt } from "./taxonomy.js";
export type { CardFunctionDefinition } from "./taxonomy.js";
export { SEARCH_TILTS } from "./types.js";
export type {
  CardFace,
  CardFaceAbility,
  CardFaceAttack,
  CardFaceResistance,
  CardFaceWeakness,
  CardFunctionQuery,
  CardFunctionResult,
  CardFunctionSearchResponse,
  CardPrintingInfo,
  FacetSpec,
  FunctionSelector,
  NumericRange,
  ParsedCardFunctionQuery,
  SearchTilt,
} from "./types.js";
