import type { SeedEntry } from './types.js';

import { scenarios } from './scenarios/index.js';

export const registry: SeedEntry<unknown>[] = [
  ...scenarios,
];
