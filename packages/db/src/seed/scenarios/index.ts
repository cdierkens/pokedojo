import type { DecisionScenario, ProReplayScenario } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

import { openingHandAnalysis } from './opening-hand.js';
import { proReplaySample } from './pro-replay-sample.js';

export const scenarios: SeedEntry<DecisionScenario>[] = [
  openingHandAnalysis,
];

export const proReplayScenarios: SeedEntry<ProReplayScenario>[] = [
  proReplaySample,
];
