import type { VodExtraction } from "../schemas.js";

// ---------------------------------------------------------------------------
// Dojo Disciplines (from docs/knowledge-base/core-concepts.md)
// ---------------------------------------------------------------------------

const DOJO_DISCIPLINES = `## Dojo Disciplines — Pokémon TCG

### Sequencing
Always draw cards *before* playing cards that require discards, unless the discard is a prerequisite for the draw.

### Fail Search (Hand Compaction)
Use search cards to "Delete" dead cards from your hand without triggering a "Draw" effect. This keeps your hand lean and resilient against hand disruption like Unfair Stamp.

### Slot Conflict
Decouple dependencies. If a function (like Mobility) can be moved to a different slot (like the Stadium slot via N's Castle), do so to free up the primary slot for a different payload (like Damage or HP).

### Check-Step KO (Inter-turn Execution)
This bypasses the standard "one attack per turn" restriction. A Check-Step KO forces the opponent to promote a new target *before* your turn begins, effectively allowing you to take a "Double KO" in a single turn cycle.

### Uptrading (Efficiency Ratios)
If your attacker gives up 2 prizes but can take 4 prizes before being knocked out (e.g., via high HP from Hero's Cape), you have achieved a "Positive Exchange Ratio."

### Prize Mapping
Plan the path to collecting all 6 Prize cards by identifying which of the opponent's Pokémon to knock out and in what order.`;

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export const ANNOTATION_SYSTEM_PROMPT = `You are a Pokémon TCG strategic analyst. You receive structured game data from a tournament match (turns, actions, board states) and annotate each turn with strategic analysis.

${DOJO_DISCIPLINES}

## Your Task

For each turn:
1. Evaluate the sequencing of actions — were they optimal, suboptimal, or a critical error?
2. Identify which Dojo Disciplines were applied (or should have been applied)
3. Add strategic notes when a play demonstrates advanced concepts

Also identify the most important decision points in the game — moments where the player faced a meaningful choice that affected the outcome.

## Output Format

Return valid JSON matching this structure:
{
  "annotated_turns": [{
    "turn_number": number,
    "player": string,
    "actions": [same action array from input],
    "sequencing_audit": {
      "status": "optimal" | "suboptimal" | "critical_error",
      "rules_applied": [list of Developer Rule names that apply],
      "explanation": string or null
    },
    "strategic_notes": string or null
  }],
  "key_decision_points": [{
    "turn_number": number,
    "player": string,
    "decision_type": "sequencing" | "prize_mapping" | "energy_routing" | "bench_positioning" | "tempo" | "resource_management",
    "context": what is happening,
    "optimal_play": what the pro did or should have done,
    "why": Developer Rule explanation,
    "difficulty": "beginner" | "intermediate" | "advanced"
  }]
}

Rules:
- Every turn from the input must appear in annotated_turns (preserve the original actions array)
- At least 1 key_decision_point per game, typically 2-5
- Be specific — reference card names, energy counts, prize counts
- "rules_applied" should use the exact Developer Rule names: "Sequencing", "Fail Search", "Slot Conflict", "Check-Step KO", "Uptrading", "Prize Mapping"
- Mark a turn "optimal" unless there's a clear reason it wasn't`;

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

export function buildAnnotationPrompt(extraction: VodExtraction): string {
  const meta = extraction.match_metadata;
  const header = `## Match: ${meta.player_a} (${meta.deck_a}) vs ${meta.player_b} (${meta.deck_b})
Event: ${meta.event} — ${meta.stage}
Turns: ${extraction.turn_count}`;

  const turnsJson = JSON.stringify(extraction.turns, null, 2);

  return `You are a Pokémon TCG strategic analyst. You receive structured game data from a tournament match (turns, actions, board states) and annotate each turn with strategic analysis.

${DOJO_DISCIPLINES}

## Your Task

For each turn:
1. Evaluate the sequencing of actions — were they optimal, suboptimal, or a critical error?
2. Identify which Dojo Disciplines were applied (or should have been applied)
3. Add strategic notes when a play demonstrates advanced concepts

Also identify the most important decision points in the game — moments where the player faced a meaningful choice that affected the outcome.

## REQUIRED Output Format

You MUST return valid JSON matching this EXACT structure:
{
  "annotated_turns": [{
    "turn_number": number,
    "player": string,
    "actions": [same action array from input],
    "sequencing_audit": {
      "status": "optimal" | "suboptimal" | "critical_error",
      "rules_applied": [list of Dojo Discipline names],
      "explanation": string or null
    },
    "strategic_notes": string or null
  }],
  "key_decision_points": [{
    "turn_number": number,
    "player": string,
    "decision_type": "sequencing" | "prize_mapping" | "energy_routing" | "bench_positioning" | "tempo" | "resource_management",
    "context": string,
    "optimal_play": string,
    "why": string,
    "difficulty": "beginner" | "intermediate" | "advanced"
  }]
}

## Rules
- Return ONLY the JSON object — no markdown code fences, no extra text
- Every turn from the input MUST appear in annotated_turns (preserve the original actions array)
- At least 1 key_decision_point per game, typically 2-5
- Be specific — reference card names, energy counts, prize counts
- "rules_applied" must use exact Discipline names: "Sequencing", "Fail Search", "Slot Conflict", "Check-Step KO", "Uptrading", "Prize Mapping"
- Mark a turn "optimal" unless there's a clear reason it wasn't
- decision_type MUST be one of: "sequencing", "prize_mapping", "energy_routing", "bench_positioning", "tempo", "resource_management"
- difficulty MUST be one of: "beginner", "intermediate", "advanced"

---

${header}

## Structured Turn Data

${turnsJson}

Analyze this game. Annotate every turn with sequencing audit and identify key decision points.`;
}
