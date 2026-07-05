import type { Belt } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

// The Meta Awareness belt: 50 katas covering rules fundamentals and current-
// format literacy — which cards define the top decks, which tech pieces
// threaten them, and which interactions decide games.
//
// kataRefs is populated in task C8 once all 50 kata slugs exist (C3-C7).
// requiredGraduations is intentionally high (40 of 50) because there is no
// gym leader in the first slice; the number will be revisited when a gym
// leader is authored in a future spec.
export const metaAwarenessBelt: SeedEntry<Belt> = {
  collection: 'belts',
  data: {
    description:
      'Rules fundamentals and current-format literacy: which cards define the top decks, which tech pieces threaten them, and which interactions decide games.',
    kataRefs: [], // populated in task C8 after all katas exist
    name: 'Meta Awareness',
    order: 100,
    requiredGraduations: 40,
    slug: 'meta-awareness',
    // gymLeaderSlug omitted intentionally — no gym leader in the first slice
  },
  id: 'blt_27H1yQOH9L0Z_6IC86r5U', // filled by `pnpm --filter @pokedojo/db seed:apply-ids`
};
