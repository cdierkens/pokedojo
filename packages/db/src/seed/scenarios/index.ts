import type { DecisionScenario } from '@pokedojo/types';
import { openingHandAnalysis } from './opening-hand-analysis.js';

export const scenarios: Record<string, DecisionScenario> = {
  'opening-hand-analysis': openingHandAnalysis,
};
