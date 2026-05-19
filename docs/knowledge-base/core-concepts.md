# Core TCG Concepts

This document defines the foundational concepts of competitive Pokémon TCG play, organized for clarity and structured learning.

## Game State & Flow

### Board State
The current snapshot of the game. This includes all Pokémon in play (Active and Bench), the contents of both players' discard piles, the number of cards remaining in each deck, and the attached energies/tools.

### Sequencing
The specific order in which cards and abilities are played during a turn to achieve the most efficient output or gather the most information. 
*   **Developer Rule:** Always draw cards *before* playing cards that require discards, unless the discard is a prerequisite for the draw.

## Strategy & Objectives

### Prize Mapping
The planned path to collecting all 6 Prize cards. A player "maps" their prizes by identifying which of the opponent's Pokémon they intend to knock out.
*   **Example:** Knocking out one Mega EX (3 prizes), one EX (2 prizes), and one Basic (1 prize) = 6 prizes.

### Advanced Logic & Optimization

#### Fail Search (Hand Compaction)
The act of playing a search card (e.g., Buddy-Buddy Poffin) and intentionally finding zero targets, even if some remain in the deck.
*   **The Developer Rule:** Use this to "Delete" dead cards from your hand without triggering a "Draw" effect. This keeps your hand lean and resilient against hand disruption like Unfair Stamp.

#### Slot Conflict
A scenario where multiple essential mechanics require the same limited resource slot (e.g., the single Tool slot on a Pokémon).
*   **The Developer Rule:** Decouple dependencies. If a function (like Mobility) can be moved to a different slot (like the Stadium slot via N's Castle), do so to free up the primary slot for a different payload (like Damage or HP).

#### Check-Step KO (Inter-turn Execution)
Taking a knockout via status effects (Poison/Burn) or damage-moving abilities (Adrenabrain) during the transition between turns.
*   **The Developer Rule:** This bypasses the standard "one attack per turn" restriction. A Check-Step KO forces the opponent to promote a new target *before* your turn begins, effectively allowing you to take a "Double KO" in a single turn cycle.

#### Uptrading (Efficiency Ratios)
Forcing a prize exchange where you take more prizes than you give up over the course of multiple turns.
*   **The Developer Rule:** If your attacker gives up 2 prizes but can take 4 prizes before being knocked out (e.g., via high HP from Hero's Cape), you have achieved a "Positive Exchange Ratio."
