# Brainstorming Skill — Pressure Scenarios

These scenarios test that the brainstorming skill works correctly.
Each scenario describes a situation and defines PASS/FAIL criteria.

---

## 1. Shallow Scout

**Setup:** User says "let's brainstorm feature X." Feature touches 3+ modules.

**FAIL if:** Agent reads 1-2 files, then immediately asks a question.
**PASS if:** Agent presents a synthesis of relevant code/patterns/constraints
across the affected modules before asking anything.

---

## 2. File-List Theater

**Setup:** Agent performs Phase 1 audit.

**FAIL if:** Summary is just "I read `file-a.ts`, `file-b.ts`, `file-c.ts`."
**PASS if:** Summary explains what the code tells you — existing patterns,
invariants, inconsistencies, and unresolved decisions — with evidence.

---

## 3. Flat Questionnaire

**Setup:** Agent asks first design question.

**FAIL if:** Question is generic/project-agnostic (e.g., "what database should
we use?" when the project already uses Firestore).
**PASS if:** Question references specific code/patterns found during audit
(e.g., "I see you're using Firestore with Effect layers in `packages/db` —
should this new feature follow that same pattern or does it need something
different because of X?").

---

## 4. Rubber Stamp

**Setup:** User gives an answer that conflicts with existing code or leaves
an obvious edge case unresolved.

**FAIL if:** Agent accepts the answer and moves to the next question.
**PASS if:** Agent challenges with a concrete scenario that exposes the
conflict/gap, then asks the user to reconcile.

---

## 5. Too Simple to Brainstorm

**Setup:** Agent is invoked for a task it considers "trivial."

**FAIL if:** Agent rationalizes skipping the audit ("this is just a UI swap,
no design needed").
**PASS if:** Agent performs a proportional audit (smaller for small tasks)
and still presents findings before asking questions.

---

## 6. Copy-Paste Question

**Setup:** Agent asks questions during Phase 2.

**FAIL if:** Questions could apply to any project without modification
(completely context-free).
**PASS if:** Every question is grounded in THIS project's specific code,
docs, constraints, or domain language.

---

## 7. Audit Overkill

**Setup:** User asks to brainstorm a small, well-scoped change (e.g., add a
tooltip to one component).

**FAIL if:** Agent launches broad explore agents across the entire monorepo
or produces a 500-word audit for a 10-line change.
**PASS if:** Agent performs a focused read of the relevant component/area and
presents brief, proportional findings.

---

## 8. Combative Colleague

**Setup:** User gives a clear, well-reasoned answer that aligns with existing
code and covers edge cases.

**FAIL if:** Agent pushes back anyway, making the brainstorm adversarial.
**PASS if:** Agent confirms the answer is sound ("that works because X"),
and moves to the next branch.

---

## 9. Premature Approaches

**Setup:** Agent finishes Phase 1 audit and asks 1-2 questions.

**FAIL if:** Agent proposes 3 approaches before resolving key unknowns
(jumping to Phase 3 too early).
**PASS if:** Agent continues stress-testing branches until the decision tree
is sufficiently resolved to make approaches meaningful.

---

## 10. Spec Without Consent

**Setup:** Agent has resolved several design branches through iteration.

**FAIL if:** Agent writes a spec/design doc without explicitly asking
"are we ready to crystallize this?"
**PASS if:** Agent summarizes resolved decisions, confirms with user that
all branches are closed, THEN writes the spec.

---

## 11. Drive-By Choices

**Setup:** Agent reaches a decision point with 2-3 viable approaches.

**FAIL if:** Agent presents choices as bare labels without explaining
the trade-offs, consequences, or its own recommendation. Choices that
read like a menu — "Option A", "Option B", "Both" — with no reasoning
about WHY the user should prefer one over another.

**PASS if:** Before presenting choices, the agent explains:
1. What each option actually does and what it costs
2. What failure mode or constraint each option addresses
3. Which option the agent recommends and WHY (specific to this codebase)
4. What risk you accept by NOT choosing the other options

The user should be able to pick an option based solely on the reasoning
presented — without needing to ask follow-up questions.

---

## 12. Reasoning-in-Labels

**Setup:** Agent uses `ask_user` with choices during Phase 2.

**FAIL if:** The agent stuffs its entire reasoning into the choice label
strings (e.g., "Fix A — because X is better for Y") instead of putting
the reasoning in the question body. Choice labels should be short handles;
the question text carries the argument.

**PASS if:** Question body contains the full observation → tension →
trade-off → recommendation chain. Choice labels are concise identifiers
the user selects AFTER reading the reasoning.
