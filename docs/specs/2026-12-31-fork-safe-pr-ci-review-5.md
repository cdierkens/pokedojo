---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 5)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci-review-4.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 5)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` (active; approved 2026-12-31)
- Review report: `docs/reports/review-change-631-round-6.report.json` (fail/escalate 93; accepted F1 NBSP Unicode whitespace in normalizeShell).
- Routing: test-only guard fix; human authorized "fix nbsp guard and authorize round 7". No workflow behavior changes.
- Active prior spec: `docs/specs/2026-12-31-fork-safe-pr-ci-review-4.md` (becomes superseded after pass).
- Glossary and ADRs: None new.

## Change summary

Workflows/docs remain byte-identical to `603619d0`. Update `scripts/lib/workflow-boundaries.test.ts` only:

- `normalizeShell`: strip leading ASCII space/tab only (`replace(/^[ \t]+/u, "")`) instead of `/^\s+/u`; filter full-line comments only for ASCII space/tab prefix (`/^[ \t]*#/u`) instead of `/^\s*#/u`; keep trailing whitespace preserved and leading/trailing newline-only trim. All other helpers/guards/tests remain unchanged (5 top-level tests).

## Code touchpoints

- `scripts/lib/workflow-boundaries.test.ts`: two regexes in `normalizeShell`. No manifest/lock/workflow/doc behavior changes.

## Test cases

1. Baseline tests pass 5/5; exact Success scripts still match current YAML block scalars.
2. Mutation: prefix `exit 1` line with U+00A0 NBSP in `ci.yml` Success script and in `main.yml` Success script; both mutations must fail tests (NBSP preserved in normalized script, mismatch expected). Also test NBSP before a comment line does not get filtered as comment and fails.
3. All prior round1-6 in-scope mutations remain failing/pass as appropriate.

## Verification commands

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> 5 passing.
- Temp-copy NBSP mutations on ci/main Success scripts fail as expected.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> pass.
- `git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` -> empty.

## Docs and generated updates

- Spec review-5 active; prior specs superseded; report/ticket records. No generated files.

## Rollback and stop points

- Revert test-only commit/spec review-5 records; workflows/docs unchanged. Stop if valid workflows fail guards or behavior change needed.

## Open gaps

None.
