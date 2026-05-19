# PokeDojo SDLC: The Engineering Bible

This document codifies the mandatory Software Development Life Cycle (SDLC) for PokeDojo. Adherence to this flow is required for all tasks to ensure consistency, quality, and AI-alignment.

## The Five-Phase Flow

### 1. Plan
**Goal:** Define the objective and explore the solution space.
*   **Input:** User request or strategic goal.
*   **Process:** Interactive chat to define scope and direction.
*   **Output:** Shared understanding of the "What" and "Why."

### 2. PRD (Product Requirements Document)
**Goal:** Document the high-level "Source of Truth" for the feature.
*   **Tool:** `activate_skill(name="to-prd")`
*   **Content:** Vision, user stories, functional/non-functional requirements, and success metrics.
*   **Exit Criteria:** PRD published to the issue tracker (GitHub) and approved by the user.

### 3. Issues
**Goal:** Decompose the PRD into "independently-grabbable" technical tasks.
*   **Tool:** `activate_skill(name="to-issues")`
*   **Process:** Create "Tracer Bullet" vertical slices.
*   **Exit Criteria:** A set of GitHub issues labeled and ready for triage.

### 4. Spec (Technical Specification)
**Goal:** Define the "Deep Module" interfaces and implementation details.
*   **Tool:** `activate_skill(name="grill-with-docs")`
*   **Process:** 
    1.  Select a `ready-for-agent` issue.
    2.  Draft the technical spec (interfaces, Zod schemas, state machines).
    3.  Grill the spec against existing ADRs and domain language.
*   **Exit Criteria:** A finalized technical specification approved by the user.

### 5. Implement
**Goal:** Execute the spec using high-fidelity engineering practices.
*   **Tool:** `activate_skill(name="tdd")`
*   **Process:**
    1.  **RED:** Write a behavioral test for the public interface.
    2.  **GREEN:** Write minimal code to pass the test.
    3.  **REFACTOR:** Optimize without changing behavior.
*   **Exit Criteria:** Code committed, tests passing, and issue closed.

---

## Strategic Mandates
*   **Schema-First:** Always define the Zod schema/DB table in the Spec phase before writing UI code.
*   **Behavior-First Testing:** Focus on testing "What" the system does, not "How" it works.
*   **Traceability:** Every commit must be traceable back to an Issue, which is traceable to a PRD.
