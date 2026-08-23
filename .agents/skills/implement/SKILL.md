---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

Before writing code, load the reference index for the task (`agent-patterns/README.md`
for code patterns, `docs/agents/README.md` for domain facts). If the work reasons
about cards, rules, legality, or gameplay, read `docs/agents/domain-grounding.md` and
verify card facts against `pnpm ops cards` — never from memory.

Use /tdd where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once done, use /code-review to review the work.

Commit your work to the current branch.
