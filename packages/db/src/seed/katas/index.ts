import type { Kata } from '@pokedojo/types';

import type { SeedEntry } from '../types.js';

import { rulesDamageVsEffects01 } from './rules-damage-vs-effects-01.js';
import { rulesDamageVsEffects02 } from './rules-damage-vs-effects-02.js';
import { rulesDamageVsEffects03 } from './rules-damage-vs-effects-03.js';
import { rulesDamageVsEffects04 } from './rules-damage-vs-effects-04.js';
import { rulesDamageVsEffects05 } from './rules-damage-vs-effects-05.js';
import { rulesDamageVsEffects06 } from './rules-damage-vs-effects-06.js';
import { rulesDamageVsEffects07 } from './rules-damage-vs-effects-07.js';
import { rulesDamageVsEffects08 } from './rules-damage-vs-effects-08.js';
import { rulesDamageVsEffects09 } from './rules-damage-vs-effects-09.js';
import { rulesDamageVsEffects10 } from './rules-damage-vs-effects-10.js';

// Katas are re-exported from per-kata files. Keep this list sorted by
// (technique, order) to match the way they appear inside a Belt.
// Regenerate manually when adding a new kata.
export const katas: SeedEntry<Kata>[] = [
  rulesDamageVsEffects01,
  rulesDamageVsEffects02,
  rulesDamageVsEffects03,
  rulesDamageVsEffects04,
  rulesDamageVsEffects05,
  rulesDamageVsEffects06,
  rulesDamageVsEffects07,
  rulesDamageVsEffects08,
  rulesDamageVsEffects09,
  rulesDamageVsEffects10,
];
