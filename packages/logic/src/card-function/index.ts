export { cosineSimilarity } from "./cosine.js";
export { extractExplicitAttackEnergy, extractExplicitType, normalizeEnergyType, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";
export { extractExplicitCategory, normalizeCategory, stripCategoryWords } from "./explicit-category.js";
export type { ExplicitCategory } from "./explicit-category.js";
export { entryMatchesSelector, hasAnyFacet, matchesFacets, unionFacets } from "./facets.js";
export type { FacetCardInput } from "./facets.js";
export { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
export type { FusionWeights, ModalityScores } from "./fusion.js";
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
  FacetSpec,
  FunctionSelector,
  NumericRange,
  ParsedCardFunctionQuery,
  SearchTilt,
} from "./types.js";
