# Project Roadmap: Pokémon TCG Hub (The IDE for TCG)

This roadmap outlines the three strategic pillars of our platform: **The Compiler**, **The Debugger**, and **The Package Manager.**

---

## Pillar 1: The Compiler (Foundational Knowledge)
*Goal: Build the structured data layer that powers all instructional content.*

### Phase 1.1: The Glossary & Logic Engine
*   [ ] **Actionable Glossary:** Convert `core-concepts.md` into a JSON-linked knowledge base.
*   [ ] **Archetype Logic Trees:** Map the engine dependencies and "Lose Conditions" for all Tier 1-3 archetypes.
*   [ ] **The "Expert Slang" Bridge:** Create a mapping file that translates slang (e.g., "Uptrade") into actionable board-state logic.

---

## Pillar 2: The Debugger (Instruction Layer)
*Goal: Create the interactive, "Atomic Lesson" learning product.*

### Phase 2.1: Match-to-Lesson Pipeline
*   [ ] **Transcript Schema:** Design the `.jsonl` schema for turn-by-turn match data.
*   [ ] **Decision Points:** Define the logic for "Automatic Question Generation" (e.g., Pause if `HandSize > 10` and `SupporterPlayed == false`).
*   [ ] **MVP Lesson Set:** 5 core interactive lessons on Prize Mapping, Sequencing, and Resource Management.

---

## Pillar 3: The Package Manager (Utility & E-Commerce)
*Goal: Build free tools for acquisition and establish the infrastructure for direct physical sales.*

### Phase 3.1: Battle Log Analysis
*   [ ] **TCG Live Log Parser:** A parser for exported game logs that identifies "Suboptimal Sequencing" errors.
*   [ ] **Data Ingestion Pipeline:** Route parsed community logs into our central database to track meta-trends.

### Phase 3.2: Direct-to-Consumer Fulfillment Strategy
*   [ ] **Inventory Risk Model:** Develop a model to predict meta shifts and identify 'safe' inventory vs. 'volatile' tech cards.
*   [ ] **E-Commerce Prototype:** A storefront offering 3-5 complete Tier 1 decks (e.g., Dragapult, Raging Bolt) in a single transaction.

---

## Strategic Milestones
1.  **M1: The Logic Baseline:** Completion of the Pillar 1 Glossary and Archetype Map.
2.  **M2: The MVP Debugger:** Launch of the first 5 interactive "Atomic Lessons."
3.  **M3: The E-Commerce Pivot:** Launch of direct-to-consumer deck sales, leveraging SaaS revenue to fund initial inventory.
