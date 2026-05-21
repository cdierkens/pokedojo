import type { SeedEntry } from '../types.js';
import type { DecisionScenario } from '@pokedojo/types';
import { openingHandAnalysis } from './opening-hand.js';

export const scenarios: SeedEntry<DecisionScenario>[] = [
  openingHandAnalysis,
];
