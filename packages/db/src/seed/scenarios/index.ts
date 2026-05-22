import type { DecisionScenario } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

import { openingHandAnalysis } from './opening-hand.js';

export const scenarios: SeedEntry<DecisionScenario>[] = [
  openingHandAnalysis,
];
