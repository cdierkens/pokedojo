# Lens — skill-authoring

Reviews agent-facing skill/config text as an agent would encounter it at runtime.
Skills are executable instructions, not documentation — a stale link, a misplaced rule,
or an over-long file breaks agent behaviour as surely as a bug breaks code.

## When to fire

The diff touches any of:

- `.agents/skills/**` (SKILL.md, lenses/, refs/, phases/)
- `agent-patterns/**`
- `docs/agents/**`
- `AGENTS.md`, `CONTEXT.md`, `CONTEXT-MAP.md`

## Prompt

For each skill/pattern/agent doc the diff touches:

- [ ] **References resolve.** Every linked file (`docs/agents/*.md`, `agent-patterns/*.md`,
      `packages/**`, a command like `pnpm ops cards`) exists at the named path. Flag dead
      links and renamed/moved files that other docs still point at.
- [ ] **Descriptions route correctly.** The YAML `description:` frontmatter is what the
      router (`ask-matt`, `pokedojo-workflow`, `skill-routing.md`) matches on. If the skill's
      behaviour changed, the description must still make it discoverable for the right task —
      flag a description that over- or under-claims.
- [ ] **Rules are in the right place.** A non-negotiable rule belongs in the skill that
      fires *before* the mistake happens, not only in a doc that's read later. Flag a rule
      stated in `docs/` but not enforced by the matching skill (e.g. an Effect rule missing
      from `effect-preflight`, a UI rule missing from `ui-engineering`).
- [ ] **Indexed.** A new doc under `docs/agents/` or `agent-patterns/` must be listed in
      `docs/agents/README.md`, `agent-patterns/README.md`, or `AGENTS.md` — otherwise it is
      invisible to agents. Flag orphaned docs.
- [ ] **Not stale.** Factual claims (versions, file paths, feature status, collection
      names) match the current codebase. Flag a claim that contradicts code or a renamed
      artifact.
- [ ] **Size budget.** A SKILL.md that runs long with no phase/lens split is hard to follow
      at runtime; suggest splitting (like `code-review` → `lenses/*.md`) rather than a wall
      of prose.

## Output shape

Per finding:

- **Artifact** — the file (skill/pattern/doc).
- **Problem** — dead link, misrouting description, misplaced rule, orphaned doc, stale fact,
  or size.
- **Why it matters to an agent at runtime** — the specific failure it causes.
- **Fix** — update the reference, move the rule, add to the index, or split the file.
