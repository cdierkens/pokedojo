import { createHash } from 'node:crypto';
import type { DecisionScenario } from '@pokedojo/types';

export interface SeedDocument {
  gymSlug: string;
  order: number;
  definition: Record<string, unknown>;
  version: number;
  createdAt: Date;
  _hash: string;
}

export function computeScenarioHash(scenario: DecisionScenario): string {
  return createHash('sha256')
    .update(JSON.stringify(scenario))
    .digest('hex');
}

export function toSeedDocument(
  slug: string,
  scenario: DecisionScenario,
  order: number = 0,
): SeedDocument {
  return {
    gymSlug: scenario.gymSlug,
    order,
    definition: scenario as unknown as Record<string, unknown>,
    version: 1,
    createdAt: new Date(),
    _hash: computeScenarioHash(scenario),
  };
}
