# Issue tracker: GitHub

This project tracks issues in GitHub Issues.

## Agent workflow

When a skill needs to read or write issues, it will use the `gh` CLI, assuming it has been properly authenticated (`gh auth login`).

It will default to the remote repository associated with the current branch.

## Human workflow

When working with this repo, track all bugs, features, and chores in GitHub Issues.

## Wayfinding operations

Wayfinder produces a **map** (a root issue) plus **child tickets** on this tracker. GitHub's native sub-issue and blocking relationships are not fully exposed in `gh` CLI today, so we use a body-text convention that mirrors what wayfinder's local-tracker fallback expects.

### Labels

The wayfinder skill assumes these labels exist:

- `wayfinder:map` — the root map issue
- `wayfinder:research` — AFK research ticket (resolved by a `/research` subagent)
- `wayfinder:prototype` — HITL prototype ticket (resolved via `/prototype`)
- `wayfinder:grilling` — HITL grilling ticket (default; resolved via `/grilling` + `/domain-modeling`)
- `wayfinder:task` — manual work that unblocks a decision

Every wayfinder ticket also carries `ready-for-agent` unless deliberately triaged elsewhere.

### Parent / child relationship

Child tickets carry `**Parent:** #<map-issue>` on the first line of the body. To find a map's open children:

```bash
gh issue list --label "wayfinder:grilling,wayfinder:research,wayfinder:prototype,wayfinder:task" --state open --json number,title,body,labels,assignees | jq '[.[] | select(.body | contains("Parent: #<map-number>"))]'
```

### Blocking edges

A ticket that depends on another lists `**Blocked by:** #<n>` in its body. To find the **frontier** (open, unblocked, unclaimed tickets), filter the child list for tickets whose Blocked-by references are all closed and whose `assignees` is empty.

### Claiming a ticket

`gh issue edit <n> --add-assignee @me` before any work — that assignment IS the claim.

### Resolving a ticket

1. Post the answer as a comment: `gh issue comment <n> --body "..."`
2. Close the issue: `gh issue close <n> --reason completed`
3. Append a one-line context pointer to the map's `## Decisions so far` section: `gh issue edit <map> --body "$(gh issue view <map> --json body -q .body | sed ...)"` — or edit the map body in an editor if the edit is large.

Assets created while resolving a ticket (a research file, a prototype branch) are linked from the ticket comment, not pasted inline.

