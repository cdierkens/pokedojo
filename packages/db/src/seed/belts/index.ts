import type { Belt } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

import { metaAwarenessBelt } from './meta-awareness.js';

// Belts are re-exported from per-belt files. When a new belt is authored,
// import it here and add it to the exported list (alphabetical by slug).
export const belts: SeedEntry<Belt>[] = [
  metaAwarenessBelt,
];
