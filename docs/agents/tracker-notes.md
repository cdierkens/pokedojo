# PokeDojo tracker notes

These notes supplement [docs/agents/issue-tracker.md](issue-tracker.md). The setup-repo `init-tracker --update` path preserves frontmatter and custom label keys but rewrites the generated issue-tracker body and drops custom sections, so keep PokeDojo-specific workflow here.

## Restore checklist after setup-repo update

If setup-repo `init-tracker --update` is ever run against `issue-tracker.md`, restore these local updates there afterwards:

1. Restore the `## PokeDojo tracker notes` section linking to this file.
2. Restore the full closing-rule bullet in `## Ticket rules` (implementation-ticket production-follow-up scope plus the wayfinder child closure clause), and remove the unscoped closing-keyword sentence that the template appends to the `## Operations` paragraph.
3. Restore the `-R`-free examples for `gh pr view`, `gh pr diff`, and `gh pr checks`, keeping the qualified-reference paragraph.
4. Restore custom label-bullet descriptions in `## Labels` if you want the repo-specific wording instead of generic template text.

## Agent workflow

When a skill needs to read or write issues, it will use the `gh` CLI, assuming it has been properly authenticated (`gh auth login`).

It will default to the remote repository associated with the current branch.

## Human workflow

When working with this repo, track all bugs, features, and chores in GitHub Issues.

## Project board

Open work is tracked on the **Pokedojo** project board (GitHub project 4, `gh project view 4 --owner cdierkens`).

Every ticket an agent publishes goes on this board. An issue that isn't on it is invisible to whoever is picking up work next. Its single-select fields are `Status` (Backlog, Ready, In progress, In review, Done), `Priority` (P0-P2), and `Size` (XS-XL).

Look field and option IDs up rather than hardcoding them; they differ per board and change when a field is edited:

```bash
gh project field-list 4 --owner cdierkens --format json \
  | jq -r '.fields[] | select(.type=="ProjectV2SingleSelectField") | "\(.name)|\(.id)|" + ([.options[] | "\(.name)=\(.id)"] | join(","))'
```

`Status` encodes the frontier: a ticket whose blockers are all closed is **Ready**; a ticket still waiting on a blocker stays in **Backlog**. Set `Priority` and `Size` at publish time; leaving them empty defers triage onto a human.

## Blocking edges and the frontier

These apply to every ticket on this tracker, not just wayfinder ones.

Prefer GitHub's native blocking relationships (`blockedBy`/`blocking`) so dependencies render in the tracker UI. Current `gh` (verified on 2.103.2) supports `gh issue edit --add-blocked-by` and `--add-blocking`, and `gh issue create --blocked-by` and `--blocking`. It also supports native parent/sub-issue links with `gh issue edit --parent` and `--add-sub-issue`, and `gh issue create --parent`. On older `gh` versions without these flags, fall back to body text.

A ticket that depends on another also lists `**Blocked by:** #<n>` in its body as the durable fallback and query convention. Body text plus the board's `Status` field remains the cross-version convention.

The **frontier** is the set of tickets that are open, unblocked, and unclaimed. Read it off the board's `Ready` column; the body text remains the durable fallback record.

### Claiming a ticket

`gh issue edit <n> --add-assignee @me` before any work. That assignment IS the claim. Move the item to `In progress` on the board at the same time.

## Wayfinding operations

Wayfinder produces a **map** (a root issue) plus **child tickets** on this tracker. Prefer GitHub's native parent/sub-issue and blocking relationships where `gh` supports them, as required by the wayfinder skill. Keep the body-text convention below as the durable fallback and query convention for older clients or tracker APIs that do not expose native links.

### Labels

The wayfinder skill assumes these labels exist:

- `wayfinder:map`: root map issue
- `wayfinder:research`: AFK research ticket, resolved by a `/research` subagent
- `wayfinder:prototype`: HITL prototype ticket, resolved via `/prototype`
- `wayfinder:grilling`: HITL grilling ticket, resolved via `/grilling` and `/domain-modeling`
- `wayfinder:task`: manual work that unblocks a decision

Every wayfinder ticket also carries `ready-for-agent` unless deliberately triaged elsewhere.

### Parent / child relationship

Prefer adding new child tickets with `gh issue create --parent <map-issue>` or linking an existing child with `gh issue edit <child-issue> --parent <map-issue>` (or `gh issue edit <map-issue> --add-sub-issue <child-issue>`) on `gh` 2.103.2 or newer. Keep `**Parent:** #<map-issue>` on the first line of the body as the durable fallback. To find a map's open children from the body convention:

```bash
for label in wayfinder:grilling wayfinder:research wayfinder:prototype wayfinder:task; do
  gh issue list --label "$label" --state open --limit 1000 --json number,title,body,labels,assignees
done | jq -s 'add | unique_by(.number) | map(select((.body | split("\n")[0]) == "**Parent:** #<map-number>"))'
```

### Blocking edges

Per the tracker-wide convention above. To find a **map's** frontier specifically, filter its child list for tickets whose Blocked-by references are all closed and whose `assignees` is empty.

### Resolving a ticket

1. Post the answer as a comment: `gh issue comment <n> --body "..."`
2. Close the child ticket on resolution: `gh issue close <n> --reason completed`. This is the wayfinder resolution path; the implementation-ticket closing rule in `issue-tracker.md` applies to pull request closing keywords and production follow-up.
3. Append a one-line context pointer to the map's `## Decisions so far` section: `gh issue edit <map> --body "$(gh issue view <map> --json body -q .body | sed ...)"`, or edit the map body in an editor if the edit is large.

Assets created while resolving a ticket (a research file, a prototype branch) are linked from the ticket comment, not pasted inline.
