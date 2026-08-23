# Lens — ticket-trace

Fires when the diff is linked to a GitHub ticket or a spec/plan file. Verifies the
implementation actually delivers what was agreed — not a reasonable-but-different thing.

## When to fire

- A linked GitHub ticket (`#N` in the PR body or commit messages).
- Any `docs/specs` or `docs/superpowers/plans` file on the branch (or referenced in it).

## Prompt

1. Fetch the ticket/spec text (`gh issue view <N>` / read the spec file).
2. Map every **acceptance criterion** / **required behaviour** to code in the diff.
3. Report:
   - Criteria fully met, with `file:line`.
   - Criteria partially met or missing — flag **Important** unless it was explicitly
     descoped in the ticket.
   - Behaviour the diff *adds* that the ticket did not ask for — flag as scope creep
     (**Minor** unless it conflicts with a requirement).

## Output shape

| Criterion | Status (met / partial / missing) | Evidence (`file:line`) |
|---|---|---|
| … | … | … |
