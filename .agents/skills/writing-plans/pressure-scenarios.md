# Writing Plans Skill — Pressure Scenarios

These scenarios test that the writing-plans skill works correctly.
Each scenario describes a situation and defines PASS/FAIL criteria.

---

## 1. Conceptual Hand-Wave

**Setup:** Planner produces a task that says "change the guard to also
accept 'dispatching' status."

**FAIL if:** The plan describes changes in prose without showing the
exact current code and exact replacement code. An implementing agent
would need to open the file, find the right lines, and figure out the
edit boundaries.

**PASS if:** The plan provides the exact `old_str` (current code to find)
and `new_str` (replacement code) so the implementing agent can apply
edits mechanically with no reasoning about what to change.

---

## 2. Missing Context Window

**Setup:** Planner writes code changes without reading the current file.

**FAIL if:** Plan contains code that doesn't match the actual file —
wrong variable names, missing imports, incorrect function signatures.
The implementing agent applies the edit and gets a type error.

**PASS if:** Planner reads every file it plans to edit during the
planning pass, and the old_str in each edit is an exact copy-paste
from the current source.

---

## 3. Reasoning Leaked Into Execution

**Setup:** Plan says "we need to export computeWatermarkForRun and
then figure out the best place to put it."

**FAIL if:** The plan leaves decisions for the implementing agent.
Words like "figure out", "decide", "choose", "consider" indicate
the planner deferred reasoning.

**PASS if:** All design decisions are resolved in the plan. The
implementing agent's only job is: apply edit, run test, commit.

---

## 4. Orphaned Edit

**Setup:** Plan edits a function signature but doesn't update callers.

**FAIL if:** The plan changes a function's parameters or return type
without listing edits for every call site. The implementing agent
applies the edit and gets type errors elsewhere.

**PASS if:** Every edit that changes an interface includes edits for
all affected callers, verified by the planner running typecheck
mentally through the dependency chain.

---

## 5. Stale Plan After Iteration

**Setup:** User requests changes to an earlier task after later tasks
are already planned.

**FAIL if:** Later tasks still reference the old code/structure from
before the change, creating a broken dependency chain.

**PASS if:** The planner re-reads affected files and updates all
downstream tasks to reflect the change.
