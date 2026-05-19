# Case Study: How NOT to Teach vs. Developer-Style Tutorials

## The Source Material
**Video:** [https://www.youtube.com/watch?v=YbrejTOUFNI](https://www.youtube.com/watch?v=YbrejTOUFNI)
**Content:** Pro player gameplay with live commentary (stream-of-thought).

## The Problem: "The Expert's Blind Spot"
Traditional Pokémon TCG content is often presented as a stream-of-thought. While valuable for high-level players, it creates a massive barrier for learners.

### Example 1: Slang & Unstated Assumptions
*   **Raw:** *"Candies are mid... but the Blaziken build has to play them."*
*   **The Learner's Gap:** What is a "Candy"? What does "mid" mean in this context? Why does Blaziken "have" to play them?

### Example 2: Invisible Failures
*   **Raw:** *"Oh, crispin does not work... my other psychic is prized."*
*   **The Learner's Gap:** Why did it stop working? How did he know it was prized? How should I have prevented this error?

---

## The Transformation: Our Structured Approach

We take the raw "Expert Data" and refactor it into "Developer Documentation."

### 1. Terminology Translation (The Glossary)
| Raw Slang | Structured Concept | Developer Definition |
| :--- | :--- | :--- |
| "Candy" | **Rare Candy** | Item: Skip Stage 1 evolution. |
| "Prized" | **Prize Card Penalty** | Resource is in the 6-card prize pool (inaccessible). |
| "Lose to Boss" | **Gust Checkmate** | Opponent can force a KO on a benched liability for the win. |

### 2. Functional Rules (The "If-Then" Logic)
Instead of "vibes," we provide actionable logic:
*   **The Information First Rule:** If you are performing your first search of the game, THEN you must identify which key cards are "Prized."
*   **The Sequencing Rule:** If you have multiple draw effects, THEN use the one that gather information first (e.g., Recon Directive) before using the one that requires a heavy discard (e.g., Professor's Research).

---

## Platform Implementation: The "Decision Trainer"

How we turn this video into a product:

1.  **Stop Point (4:03):** Video pauses exactly when the player realizes their error.
2.  **Interactive Prompt:** "The player just realized their 'Crispin' play failed. What was the prerequisite they missed?"
    *   A) Not enough energy in hand.
    *   B) Required Energy is in the Prize cards.
    *   C) Bench was full.
3.  **Feedback:** Correct answer (B) triggers a breakdown of "How to check prizes during your first deck search."
