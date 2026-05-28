import type { SeedEntry } from './types.js';

import { proReplayScenarios, scenarios } from './scenarios/index.js';

export const registry: SeedEntry<unknown>[] = [
  ...scenarios,
  ...proReplayScenarios,
];
