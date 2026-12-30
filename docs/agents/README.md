# Agent Reference — load by task

Index of the agent-facing reference docs. **Start here when you need domain facts,
constraints, or operational knowledge.** Pick your task and read the listed files.
Code *patterns* live in `agent-patterns/`; these are the *facts* and *rules*.

## Load by task

| You are… | Read |
|---|---|
| Writing code that reasons about cards, rules, legality, or gameplay (search/classifier, deck audit, scenarios, katas) | `domain-grounding.md` — card facts are verified against `pnpm ops cards`, never training data |
| Ingesting data (sources, BigQuery writes, ad-hoc queries) | `data-sources.md` |
| Building or modifying UI | `ui-guidelines.md` — primitive-first controls, pending/empty/error states, semantic tokens |
| Checking or adding a dependency | `version-baseline.md` — exact pinned versions |
| Looking up domain language | `domain.md` (+ root `CONTEXT.md` for the full glossary) |
| Working with GitHub issues / labels | `issue-tracker.md`, `triage-labels.md`, `tracker-notes.md` |
| Managing the card image CDN (reorg, upload, adding a set) | `image-cdn.md` — object key scheme, reorg + coverage gate, gsutil upload |
| Releasing, deploying, or rolling back a change | `release.md` — merge, tag, deploy paths, rollback, follow-up window |

## File inventory

| File | Covers |
|---|---|
| `domain-grounding.md` | Card facts source of truth, game rules, legality/errata, gameplay taxonomy (gust/pivot/snipe/spread) |
| `data-sources.md` | Registered sources, BQ writes, analytical query conventions |
| `ui-guidelines.md` | Primitive-first UI, control contracts, semantic tokens |
| `version-baseline.md` | Exact versions (Effect 3.21.2, React Router 8.3.1, Tailwind 3.4.19, …) |
| `domain.md` | Domain-language contribution rules |
| `issue-tracker.md` | Where issues live + tracker contract |
| `triage-labels.md` | The five canonical triage labels |
| `tracker-notes.md` | Main project board, blocking edges, claiming, and wayfinding operations |
| `image-cdn.md` | Self-hosted card image CDN: key scheme, reorg, upload, adding sets |
| `release.md` | Release contract: merge/tag deploy paths, rollback, health signals, follow-up window |

> Do not run setup-repo `init-tracker --update` against `issue-tracker.md` without restoring the link to `tracker-notes.md`, the scoped implementation-ticket closing rule, and the `-R`-free Operations examples; update rewrites the generated body and drops custom sections.

## Sibling indexes

- `agent-patterns/README.md` — code patterns, load by task
- `docs/INDEX.md` — human-facing project map (vision, feature status, risks)
- `CONTEXT-MAP.md` — path → domain-context matrix
