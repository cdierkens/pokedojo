# PokeDojo Architecture Lens

Repo-specific mapping of the [codebase-design](../codebase-design/SKILL.md) vocabulary.
Read this after the shared glossary, before applying it to actual PokeDojo code.

Before applying generic concepts, read:
- `agent-patterns/architecture.md` — package boundaries
- `agent-patterns/effect-layers.md` — Effect service patterns
- `CONTEXT.md` — domain vocabulary

## Seam Mapping

In PokeDojo, common seams include:
- **Effect Tags/Layers** — service injection boundaries
- **Package boundaries** — `logic` (pure) vs `db` (services) vs `web` (loaders)
- **Schema decode boundaries** — where unknown data becomes typed
- **React Router loaders/actions** — where server meets client
- **Component composition/state-ownership** — see Component Architecture below
- **Identity & representation** — see Identity & Representation Seam below
- **Pure function APIs** in `packages/logic`

## Adapter Mapping

"Adapter" means a boundary implementation. In this repo:
- Effect Layer implementation (e.g., `CardRepositoryLive`)
- Ingest Source (e.g., TCGdex source adapter)
- Firestore service (satisfies a Tag interface)
- Route-level translator (loader that adapts DB → UI shape)

## Dependency Categories, Mapped

Applying [DEEPENING.md](../codebase-design/DEEPENING.md)'s dependency categories to this repo:

- **In-process** — anything in `packages/logic`.
- **Local-substitutable** — Firestore (emulator available), BigQuery (mock at Layer level).
- **Ports & Adapters** — `CardRepository` Tag + `CardRepositoryLive` Layer is exactly this pattern. Port = Effect Tag, adapter = Layer.
- **True external** — TCGdex API, Limitless API, YouTube API — all accessed through ingest Sources with Effect services.

## Repo Constraints (override generic advice)

- No side effects outside Effect boundaries
- No type assertions (`as Type` banned by lint)
- No `Promise`/`try-catch` escape hatches — use Effect error types
- Services use Tags/Layers — not classes with constructor injection
- Schemas validate all external data — not runtime casts
- `packages/logic` remains zero-side-effect

## Identity & Representation Seam

A domain concept (Set, Card ref, regulation mark, archetype slug, tournament
ID, …) often shows up in more than one shape across sources — e.g. set IDs
whose collector-number padding is era-dependent (`CONTEXT.md`: 3-digit for
SV+, unpadded for early SWSH). When that variation isn't owned by one
canonical parser/formatter, every consumer that needs to compare, look up, or
display the concept re-derives its own normalization — and those
re-derivations drift from each other. That drift is what forces adapters and
backfill jobs later: not because a module is shallow, but because a *shape*
has no single source of truth.

**How this differs from a shallow-module finding:** the individual functions
involved can each look perfectly deep. The problem is duplication of the same
normalization logic across unrelated modules, not the depth of any one of
them.

**Detection heuristic:** grep for repeated normalization logic for the same
concept — padding/slug/regex logic for the same ID shape appearing in more
than one package, or a backfill/migration script whose job is reconciling two
representations of the same thing. Two or more independent normalizers for
one concept is the signal, the same way "two adapters" signals a real seam —
except here it signals a **missing** one.

**The fix pattern:** one canonical value type per concept — an Effect Schema
branded type (e.g. `SetId`, `CardReference`) living in `packages/types` or
`packages/logic`, with `parse`/`format`/`equals` as its only interface. Decode
into it once, at the true ingest boundary (`apps/ingest/src/transform/`);
every other module consumes the branded value, never the raw string. See
`packages/logic/src/card-registry/{types,resolver}.ts` for the pattern already
proven for cards — the gap is generalizing it to sets and other concepts, not
inventing a new mechanism.

**Deletion test, applied to representations:** delete a local
parsing/formatting helper. If equivalent logic reappears in an adapter or a
backfill job elsewhere, the concept needs one canonical module — the local
helper was never really "deep," it was an uncoordinated duplicate.

## Component Architecture

Components are modules too — the same vocabulary applies. When reviewing
`apps/web` or `packages/ui`, treat these as seam categories alongside the
backend ones above:

- **Composition seam** — `packages/ui` primitives vs. feature components
  (`ui-engineering` skill). Feature components compose primitives and add
  layout/wiring; they must not reimplement control styling. A feature
  component that hand-rolls tokens instead of composing a primitive is
  shallow indirection at this seam.
- **State-ownership seam** — where does a piece of state live: component
  local state, a route loader (server data), URL search params, or an XState
  machine (`xstate-scenarios.md`)? A god-component that owns training-scenario
  state that should live in a machine, or a machine that owns pure-UI state
  that should be local, is a seam placed in the wrong spot.
- **Data seam** — a route component should consume data from its
  `loader`/`clientLoader`, never reach into a data-access layer itself. See
  `reading-data.md` and `client-data-access.md` for where that seam belongs;
  a component importing `@pokedojo/db` or a Firestore client directly is a
  boundary violation, not just a style nit.
- **Prop-interface depth** — apply the deletion test to props, not just
  modules: a component with a dozen boolean flags controlling internal
  branches is shallow at its own interface even if its *module* boundary looks
  fine. Prefer composition (children, slots) over flag proliferation.

Deepening candidates to look for: components whose prop list keeps growing
because callers configure internal behavior rather than composing around it;
"container" components that mix data-fetching, business logic, and rendering
in one file with no seam between them; state duplicated between a machine and
local `useState` because no one decided which one owns it.

## Anti-Pattern: Layer Indirection Without Depth

A Layer is not automatically good architecture. A service that merely forwards
one method to Firestore with no policy, validation, batching, retries, error
shaping, or test seam may be **shallow indirection**. The deletion test catches
this: if removing the Layer just moves the Firestore call to the caller with
no loss of locality, the Layer isn't earning its keep.
