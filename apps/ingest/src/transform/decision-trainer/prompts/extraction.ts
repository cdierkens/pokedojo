import { GAME_ACTION_KINDS, GAME_EVENT_KINDS } from "@pokedojo/types";

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export const EXTRACTION_SYSTEM_PROMPT = `You are an expert Pokémon TCG analyst. Your job is to extract structured game data from VOD transcripts using the PokeDojo game action taxonomy.

## Taxonomy

Every action in a turn MUST use one of these kinds:

### Player Actions (things a player decides to do)
${GAME_ACTION_KINDS.map((k) => `- ${k}`).join("\n")}

### Game Events (consequences that happen as a result of actions or game rules)
${GAME_EVENT_KINDS.map((k) => `- ${k}`).join("\n")}

### UNCLASSIFIED
Use kind "UNCLASSIFIED" with a "raw_description" field for anything that does not fit the above kinds.

## Action Shape

Each action is an object with:
- "kind": one of the taxonomy kinds above
- "meta": object with kind-specific fields (see below)
- "detail": optional string for additional context (search targets, discard choices, etc.)
- "raw_description": required string when kind is "UNCLASSIFIED"

### Meta Fields by Kind

| Kind | Required meta fields |
|------|---------------------|
| PLAY_ITEM | cardId |
| PLAY_SUPPORTER | cardId |
| PLAY_STADIUM | cardId |
| PLAY_TOOL | cardId, targetId (Pokémon it's attached to) |
| PLAY_POKEMON | cardId |
| EVOLVE | cardId (evolution), targetId (Pokémon being evolved) |
| ATTACH_ENERGY | cardId (energy card), targetId (Pokémon receiving) |
| RETREAT | costPaid (number of energy discarded) |
| ATTACK | attackName, damage (optional number) |
| USE_ABILITY | abilityName, cardId (Pokémon with the ability) |
| SWITCH_ACTIVE | targetId (new active Pokémon cardId) — voluntary swap |
| PROMOTE | targetId (new active Pokémon cardId) — forced after KO |
| TAKE_PRIZE | count (number of prizes taken) |
| PASS | {} (empty) |
| CONCEDE | {} (empty) |
| KNOCK_OUT | targetId, source (optional — what caused it) |
| DRAW_FOR_TURN | count |
| COIN_FLIP | reason, result ("heads" or "tails") |
| MULLIGAN | player ("p1" or "p2") |
| SET_UP | {} |
| DECK_OUT | player ("p1" or "p2") |
| BENCH_OUT | player ("p1" or "p2") |
| SPECIAL_CONDITION_CHECK | condition, result |
| DAMAGE | amount, targetId, source (optional) |

## Card ID Resolution

You have access to both players' decklists in the context. When referencing a card:
- Use the exact "cardId" from the decklist (e.g., "sv06-091", "sv04pt5-025")
- If a card cannot be matched to the decklists (e.g., generic energy), use the best cardId you can identify
- If truly unidentifiable, use an empty string "" for cardId and add context in "detail"

## Rules

- Include ALL actions within a turn, in correct sequence order
- ATTACK or PASS must be the last player action in a turn (followed only by game events like DAMAGE, KNOCK_OUT)
- Game events (KNOCK_OUT, DAMAGE, etc.) follow the action that caused them
- DRAW_FOR_TURN should be the first event of each turn (it's implicit but include it)
- If the transcript is unclear about a specific action, use UNCLASSIFIED with raw_description
- turn_number starts at 1 and increments each time a player takes their turn`;

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

export function buildExtractionPrompt(transcriptText: string): string {
  return `Below is a transcript of a competitive Pokémon TCG match. Extract the structured game data using the taxonomy from your system prompt.

The players' decklists with exact cardIds are available in your context — use them for all card references.

<transcript>
${transcriptText}
</transcript>

Return ONLY valid JSON matching this EXACT schema:
{
  "match_metadata": {
    "player_a": string (first player mentioned),
    "player_b": string (second player mentioned),
    "deck_a": string (archetype name, e.g. "Dragapult ex"),
    "deck_b": string (archetype name),
    "event": string (tournament name),
    "stage": string (e.g. "Top 4", "Swiss Round 5"),
    "winner": string | null (winner's name if determinable)
  },
  "turns": [
    {
      "turn_number": number (starts at 1, increments per player turn),
      "player": string (player name),
      "actions": [
        {
          "kind": string (from taxonomy),
          "meta": { ... kind-specific fields },
          "detail": string | null (optional context),
          "raw_description": string (required only for UNCLASSIFIED)
        }
      ],
      "board_state_delta": string | null (optional summary of board changes)
    }
  ]
}

RULES:
- Output MUST be a single JSON object with "match_metadata" and "turns" keys
- Every action MUST have a "kind" from the taxonomy and appropriate "meta"
- Use cardIds from the decklists in context for all card references
- Include ALL actions within a turn, in sequence order
- Do NOT split into multiple games — combine all game actions into one sequential turns array
- No markdown, no explanation — ONLY the JSON object`;
}

