# ADR 002: Educational Logic & "Jump Start" Methodology

## Status
Proposed

## Context
We need a disciplined way to convert raw match data into instructional "Jump Start" lessons without manually writing every scenario. 

## Decision
We will adopt a **Scenario-First** educational model driven by **Sequencing Audits.**

1.  **The Oracle Input:** Raw PTCGL logs are parsed by an LLM.
2.  **The Trigger:** When the LLM identifies a "Suboptimal Sequence," it flags the turn as a **Candidate Scenario.**
3.  **The Transformation:** The system automatically generates a "Decision Point" at the start of that turn.
4.  **The Feedback:** Correct/Incorrect feedback is derived from the "Sequencing Audit" provided by the Oracle.

## Educational Standards
*   **Behavioral Feedback:** Feedback must explain *why* a move was suboptimal using "Developer Rules" (e.g., "Playing a Supporter before an Ability draw limits your future information").
*   **Gym Progression:** Lessons are grouped into "Gyms" representing fundamental skill categories.
*   **XState Integration:** Each scenario is modeled as an XState machine to allow users to "Play" the correct line after seeing the feedback.

## Verification
Educational efficacy will be verified by the "Oracle Test Suite"—passing raw logs through the parser and ensuring the generated JSON meets the `JumpStartScenarioSchema`.
