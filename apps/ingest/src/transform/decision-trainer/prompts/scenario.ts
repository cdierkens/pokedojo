import type { DecisionPoint, Turn, VodAnnotation, VodExtraction } from "../schemas.js";

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export const SCENARIO_SYSTEM_PROMPT = `You are a Pokémon TCG training scenario designer for the PokeDojo "Play Like a Pro" Decision Trainer. You take annotated decision points from real tournament games and transform them into interactive training scenarios.

## Design Principles

1. **Immersive narrative**: Write setup in second person ("You're piloting Dragapult ex..."). Make the player feel like they're in the match.
2. **3-4 choices**: Always provide 3-4 plausible options. Bad choices should still be reasonable — never include obviously silly answers.
3. **Clear board context**: The setup must include enough information for the player to reason about the decision.
4. **Specific feedback**: Each choice's feedback explains WHY it's good or bad, referencing specific game mechanics.
5. **One correct answer**: Exactly one choice should be marked correct. The others are common mistakes or suboptimal lines.

## Output Format

Return valid JSON matching this structure:
{
  "scenarios": [{
    "setup": {
      "board_state_description": "Description of active/bench Pokémon, energy, damage counters",
      "hand_description": "Cards currently in hand relevant to the decision",
      "prizes_taken": { "a": number, "b": number },
      "narrative": "Second-person immersive setup paragraph"
    },
    "prompt": "The question posed to the learner (e.g. 'What do you play first?')",
    "choices": [
      {
        "label": "Short action (e.g. 'Play Buddy-Buddy Poffin')",
        "detail": "Longer explanation of what this does",
        "is_correct": boolean,
        "feedback": "Shown after selection — explains why good/bad"
      }
    ],
    "explanation": {
      "correct_choice_index": number,
      "dojo_discipline": "The Dojo Discipline this tests (e.g. 'Sequencing')",
      "full_explanation": "Complete strategic explanation for the correct play",
      "follow_up_line": "What happens next if you play correctly"
    }
  }]
}

Generate one scenario per decision point provided.`;

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

export function buildScenarioPrompt(
  extraction: VodExtraction,
  annotation: VodAnnotation,
): string {
  const meta = extraction.match_metadata;

  const header = `## Match Context
Event: ${meta.event} — ${meta.stage}
${meta.player_a} (${meta.deck_a}) vs ${meta.player_b} (${meta.deck_b})`;

  const turnsSection = extraction.turns
    .map(formatTurnForContext)
    .join("\n\n");

  const decisionPoints = annotation.key_decision_points
    .map((dp: DecisionPoint, i: number) => formatDecisionPoint(dp, i))
    .join("\n\n");

  return `You are a Pokémon TCG training scenario designer for the PokeDojo "Play Like a Pro" Decision Trainer. You take annotated decision points from real tournament games and transform them into interactive training scenarios.

## Design Principles

1. **Immersive narrative**: Write setup in second person ("You're piloting Dragapult ex..."). Make the player feel like they're in the match.
2. **3-4 choices**: Always provide 3-4 plausible options. Bad choices should still be reasonable — never include obviously silly answers.
3. **Clear board context**: The setup must include enough information for the player to reason about the decision.
4. **Specific feedback**: Each choice's feedback explains WHY it's good or bad, referencing specific game mechanics.
5. **One correct answer**: Exactly one choice should be marked correct. The others are common mistakes or suboptimal lines.

## REQUIRED Output Format

You MUST return valid JSON matching this EXACT structure:
{
  "scenarios": [{
    "setup": {
      "board_state_description": "Description of active/bench Pokémon, energy, damage counters",
      "hand_description": "Cards currently in hand relevant to the decision",
      "prizes_taken": { "a": number, "b": number },
      "narrative": "Second-person immersive setup paragraph"
    },
    "prompt": "The question posed to the learner (e.g. 'What do you play first?')",
    "choices": [
      {
        "label": "Short action (e.g. 'Play Buddy-Buddy Poffin')",
        "detail": "Longer explanation of what this does",
        "is_correct": boolean,
        "feedback": "Shown after selection — explains why good/bad"
      }
    ],
    "explanation": {
      "correct_choice_index": number,
      "dojo_discipline": "The Dojo Discipline this tests (e.g. 'Sequencing')",
      "full_explanation": "Complete strategic explanation for the correct play",
      "follow_up_line": "What happens next if you play correctly"
    }
  }]
}

## Rules
- Return ONLY the JSON object — no markdown code fences, no extra text
- Generate one scenario per decision point provided
- Each scenario MUST have 3-4 choices with exactly one marked is_correct: true
- correct_choice_index is 0-based and MUST match the is_correct choice position

---

${header}

## Game Turns (for board state context)

${turnsSection}

## Decision Points to Convert

${decisionPoints}

For each decision point above, generate an interactive training scenario. Use the game turns to reconstruct the board state at that moment.`;
}

function formatDecisionPoint(dp: DecisionPoint, index: number): string {
  return `### Decision Point ${index + 1} (Turn ${dp.turn_number}, ${dp.player})
- Type: ${dp.decision_type}
- Difficulty: ${dp.difficulty}
- Context: ${dp.context}
- Optimal Play: ${dp.optimal_play}
- Why: ${dp.why}`;
}

function formatTurnForContext(turn: Turn): string {
  const actions = turn.actions
    .map((a) => `  - ${a.kind}${a.meta?.cardId ? `: ${a.meta.cardId}` : ""}${a.detail ? ` (${a.detail})` : ""}`)
    .join("\n");
  return `Turn ${turn.turn_number} [${turn.player}]:\n${actions}${turn.board_state_delta ? `\n  Board: ${turn.board_state_delta}` : ""}`;
}
