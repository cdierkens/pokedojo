# Skill Routing

This repo uses a **hybrid skill layer**: Matt Pocock's user-invoked orchestrators
provide the SDLC flow (design → spec → tickets → implement), and PokeDojo's
own model-invoked disciplines carry the repo-specific discipline (Effect,
Firestore, BigQuery, Pulumi, monorepo conventions).

This document is the **delegation contract** — when an orchestrator says
"use /tdd" or "use /code-review", which local skill does it actually invoke?

## The canonical flow

```
                grill-with-docs      ← design a feature
                        ↓
                    prototype         ← spike open questions (optional)
                        ↓
                    to-spec           ← publish spec to GitHub Issues
                        ↓
                   to-tickets         ← break spec into tracer-bullet issues with blocking
                        ↓
                   implement          ← work the frontier one ticket at a time
                        ↓                 └─ delegates to: effect-preflight → test-driven-development → code-review
                 finishing-branch     ← integrate the work (PR / merge / discard)
```

For work too large for one session (5+ tickets, weeks of scope), start with
`wayfinder` — it produces a map of decision tickets on GitHub before any
implementation planning begins.

## Orchestrator → discipline map

When a Matt orchestrator references a slash command (`/tdd`, `/code-review`,
`/writing-plans`, etc.), route it to the PokeDojo local skill instead. Matt's
versions of these disciplines are **not installed** because ours are tuned to
Effect-TS + the version baseline.

| Matt says | Actually invoke | Why |
|-----------|-----------------|-----|
| `/tdd` | `test-driven-development` (local) | Ours enforces Effect-flavored RED-GREEN-REFACTOR |
| `/code-review` | `code-review` (local) | Ours includes the Effect Self-Check |
| `/writing-plans` | `to-tickets` (Matt) | We now plan on the tracker, not in files |
| `/brainstorming` | `grill-with-docs` (Matt) | Deprecated locally in favor of Matt's flow |
| `/improve-architecture` | `improve-architecture` (local) | Ours is Effect-tuned |

Everything else Matt references (`/setup-matt-pocock-skills`, `/prototype`,
`/research`, `/diagnosing-bugs`, `/domain-modeling`, `/handoff`, `/teach`,
`/wayfinder`, `/ask-matt`) invokes the Matt skill directly — we have no local
equivalent.

## Discipline gates that must not be skipped

Matt's `implement` skill says "use /tdd where possible" and "run typechecking
regularly". In this repo, those defer to non-negotiable gates:

1. **Before writing any `.ts` file:** load `effect-preflight`.
   - Enforces: Effect 3.21.2 patterns, `@effect/schema` (not Zod), Data.TaggedError
     for all failures, no `try/catch`, no `as` assertions.
2. **Before writing production code for a slice:** load `test-driven-development`.
   - Enforces: failing test first, minimum code to green, commit after green.
3. **Before opening a PR:** load `code-review`, then run the Effect Self-Check
   in `pokedojo-workflow`.
4. **Version lock:** all APIs come from `docs/agents/version-baseline.md`.
   Never use APIs from newer versions found in public docs.

Matt's `implement` is silent on these — the routing contract is what makes
them enforced.

## When to use which top-level skill

| Situation | Skill |
|-----------|-------|
| I have a rough idea for a feature | `grill-with-docs` |
| Multi-session scope; too fuzzy to spec yet | `wayfinder` |
| I need to sanity-check a state model or UI variant | `prototype` |
| Design is settled; write it down | `to-spec` |
| Spec is settled; break into work | `to-tickets` |
| A ticket is ready to build | `implement` |
| I'm mid-implementation and TS or a test is broken | `iterative-ci-fix` (local) |
| I need to learn or teach a topic over sessions | `teach` |
| I need to hand this session off | `handoff` |
| I hit a hard bug that resists the usual fixes | `diagnosing-bugs` |
| I need to ground a claim in primary sources | `research` |
| Domain terms in code and docs are drifting | `domain-modeling` |
| Codebase is turning into mud | `improve-architecture` (local) |
| I'm about to `git merge` and expect conflicts | `resolving-merge-conflicts` |

All PokeDojo ops (Firestore reads, BigQuery queries, ingest triage, Pulumi
changes, deploy status, log reading, worktree management) route to the local
`.agents/skills/*` skills exclusively — there are no Matt equivalents.

## Deprecations (soft)

These local skills are superseded by Matt's flow. They still exist for
back-compat and legacy sessions, but new work should use the replacement.

| Local skill | Superseded by | Notes |
|-------------|---------------|-------|
| `brainstorming` | `grill-with-docs` | Matt's produces CONTEXT + ADR outputs as first-class; ours embeds them |
| `writing-plans` | `to-tickets` | Ours writes to files; Matt's writes to the tracker with native blocking |

The disciplines each depended on (`test-driven-development`, `code-review`,
`effect-preflight`) are unchanged.

## CONTEXT.md format compatibility

Both `brainstorming/CONTEXT-FORMAT.md` (local) and
`domain-modeling/CONTEXT-FORMAT.md` (Matt) enforce the same discipline:
glossary-only, one-sentence definitions, `_Avoid:_` for competing synonyms.
Ours is stricter (bans implementation details, requires subheadings). When
`domain-modeling` runs, apply the stricter local rules.

## Installation state

Matt's skills are installed as **hand-managed copies** under `.agents/skills/`,
alongside our own project skills. They are not tracked by `skills.sh` runtime —
`skills-lock.json` records the current state so an accidental re-install
doesn't clobber them.

Running `npx skills@latest add mattpocock/skills` would overwrite these copies
with upstream versions. If Matt ships breaking changes, review this doc's
delegation map before syncing.

## Reference

- `docs/agents/issue-tracker.md` — GitHub Issues via `gh` CLI
- `docs/agents/triage-labels.md` — default label vocabulary
- `docs/agents/domain.md` — multi-context CONTEXT-MAP layout
- `.agents/skills/pokedojo-workflow/SKILL.md` — SDLC glue that references this map
