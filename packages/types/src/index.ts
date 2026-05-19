export const PLATFORM_NAME = 'PokeDojo';

import { z } from 'zod';

/**
 * Core TCG Card Definition
 */
export const CardSchema = z.object({
  id: z.string().describe('Unique ID from TCGdex or internal DB'),
  name: z.string(),
  supertype: z.enum(['Pokémon', 'Trainer', 'Energy']),
  subtypes: z.array(z.string()).optional(),
  hp: z.string().optional(),
  types: z.array(z.string()).optional(),
  rules: z.array(z.string()).optional(),
});

export type Card = z.infer<typeof CardSchema>;

/**
 * Board State Snapshot
 */
export const BoardStateSchema = z.object({
  active: z.string().describe('Card ID of the active Pokémon'),
  bench: z.array(z.string()).describe('List of Card IDs on the bench'),
  hand: z.array(z.string()).describe('List of Card IDs in hand'),
  discard: z.array(z.string()).describe('List of Card IDs in discard'),
  prizes: z.number().describe('Number of prize cards remaining'),
  deckCount: z.number().describe('Number of cards remaining in deck'),
});

export type BoardState = z.infer<typeof BoardStateSchema>;

/**
 * Interactive Lesson Scenario (Jump Start)
 */
export const ScenarioOptionSchema = z.object({
  id: z.string(),
  text: z.string(),
  isCorrect: z.boolean(),
  feedback: z.string(),
  nextStepId: z.string().optional(),
});

export const JumpStartScenarioSchema = z.object({
  id: z.string(),
  gymNumber: z.number(),
  title: z.string(),
  description: z.string(),
  initialBoardState: BoardStateSchema,
  question: z.string(),
  options: z.array(ScenarioOptionSchema),
  logicConceptId: z.string().describe('Links to concepts.json (e.g., sequencing)'),
});

export type JumpStartScenario = z.infer<typeof JumpStartScenarioSchema>;

/**
 * Battle Log Audit Result
 */
export const SequencingAuditSchema = z.object({
  status: z.enum(['Optimal', 'Suboptimal']),
  issue: z.string().optional(),
  correction: z.string().optional(),
  logicId: z.string().optional(),
});

export type SequencingAudit = z.infer<typeof SequencingAuditSchema>;

/**
 * Glossary Concept Definition
 */
export const GlossaryConceptSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  slang: z.array(z.string()),
  definition: z.string(),
  developer_rule: z.string(),
});

export type GlossaryConcept = z.infer<typeof GlossaryConceptSchema>;
