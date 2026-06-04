# Interface Design

When the user picks a candidate to deepen, explore radically different interface
designs before committing. Based on "Design It Twice" (Ousterhout) — your first
idea is unlikely to be the best.

Uses the vocabulary in [LANGUAGE.md](./LANGUAGE.md).

## Process

### 1. Frame the problem space

Write a brief explanation of:
- Constraints the new interface must satisfy
- Dependencies it relies on (categorized per [DEEPENING.md](./DEEPENING.md))
- A rough code sketch to ground the constraints — not a proposal

Show to user, then proceed immediately.

### 2. Spawn parallel agents

Spawn 3+ explore agents in parallel. Each produces a **radically different**
interface for the deepened module.

Give each agent a different design constraint:
- Agent 1: "Minimize the interface — 1-3 entry points max. Maximize leverage."
- Agent 2: "Maximize flexibility — support many use cases and extension."
- Agent 3: "Optimize for the common caller — make the default case trivial."
- Agent 4 (if applicable): "Design around Effect Tags for cross-seam deps."

Each agent outputs:
1. Interface (types, methods, error types, invariants)
2. Usage example showing how callers use it
3. What the implementation hides behind the seam
4. Dependency strategy and adapters
5. Trade-offs — where leverage is high, where it's thin

### 3. Present and compare

Show designs sequentially, then compare by **depth**, **locality**, and **seam
placement**. Give your recommendation. If elements from different designs combine
well, propose a hybrid. Be opinionated.
