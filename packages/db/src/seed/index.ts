import type { SeedEntry } from './types.js';

import { belts } from './belts/index.js';
import { katas } from './katas/index.js';
import { proReplayScenarios, scenarios } from './scenarios/index.js';

export const registry: SeedEntry<unknown>[] = [
  ...belts,
  ...katas,
  ...scenarios,
  ...proReplayScenarios,
];
