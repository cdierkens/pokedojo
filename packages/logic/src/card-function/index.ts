export { cosineSimilarity } from "./cosine.js";
export { normalizeEnergyType } from "./energy-type.js";
export { extractExplicitAttackEnergy, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";
export { extractExplicitCategory, normalizeCategory, stripCategoryWords } from "./explicit-category.js";
export type { ExplicitCategory } from "./explicit-category.js";
export { DEFAULT_WEIGHTS, fuseScore, weightsForTilt } from "./fusion.js";
export type { FusionWeights, ModalityScores } from "./fusion.js";
export { sparseTokenScore, tokenize } from "./sparse.js";
export { CARD_FUNCTION_DEFINITIONS, isSourceAllowedForVerb, isTargetAllowedForVerb, renderTaxonomyPrompt } from "./taxonomy.js";
export type { CardFunctionDefinition } from "./taxonomy.js";
export type {
  CardFace,
  CardFaceAbility,
  CardFaceAttack,
  CardFaceResistance,
  CardFaceWeakness,
  CardFunctionQuery,
  CardFunctionQueryAttributes,
  CardFunctionResult,
  ParsedCardFunctionQuery,
  SearchTilt,
} from "./types.js";
