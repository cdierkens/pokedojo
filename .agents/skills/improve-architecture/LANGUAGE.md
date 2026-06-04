# Architecture Language

Shared vocabulary for architecture analysis. Use these terms consistently in
all output — don't substitute "component," "service," "API," or "boundary."

## Terms

**Module**:
Anything with an interface and an implementation. Scale-agnostic — a function,
class, package, or slice all qualify.
_Avoid_: unit, component, service.

**Interface**:
Everything a caller must know to use the module. Includes the type signature
plus invariants, ordering constraints, error modes, and configuration.
_Avoid_: API, signature (too narrow — those are just the type-level surface).

**Implementation**:
What's inside a module — its body of code.
_Avoid_: internals, guts.

**Depth**:
Leverage at the interface — behavior a caller can exercise per unit of interface
they learn. Deep = lots of behavior behind a small interface. Shallow = interface
nearly as complex as the implementation.

**Seam** _(Feathers)_:
A place where you can alter behavior without editing in that place. The location
at which a module's interface lives.
_Avoid_: boundary (overloaded with DDD bounded context).

**Adapter**:
A concrete thing that satisfies an interface at a seam. Describes role (what
slot it fills), not substance (what's inside).

**Leverage**:
What callers get from depth. More capability per unit of interface learned.

**Locality**:
What maintainers get from depth. Change, bugs, and knowledge concentrate at
one place rather than spreading across callers.

## Principles

- **Depth is a property of the interface, not the implementation.** A deep
  module can be internally composed of small parts — they just aren't exposed.
- **The deletion test.** Delete the module mentally. If complexity vanishes, it
  was a pass-through. If it reappears across N callers, it was earning its keep.
- **The interface is the test surface.** Callers and tests cross the same seam.
- **One adapter = hypothetical seam. Two adapters = real seam.** Don't introduce
  a seam unless something actually varies across it.

## PokeDojo Architecture Lens

Before applying generic concepts, read:
- `agent-patterns/architecture.md` — package boundaries
- `agent-patterns/effect-layers.md` — Effect service patterns
- `CONTEXT.md` — domain vocabulary

### Seam Mapping

In PokeDojo, common seams include:
- **Effect Tags/Layers** — service injection boundaries
- **Package boundaries** — `logic` (pure) vs `db` (services) vs `web` (loaders)
- **Schema decode boundaries** — where unknown data becomes typed
- **React Router loaders/actions** — where server meets client
- **Pure function APIs** in `packages/logic`

### Adapter Mapping

"Adapter" means a boundary implementation. In this repo:
- Effect Layer implementation (e.g., `CardRepositoryLive`)
- Ingest Source (e.g., TCGdex source adapter)
- Firestore service (satisfies a Tag interface)
- Route-level translator (loader that adapts DB → UI shape)

### Repo Constraints (override generic advice)

- No side effects outside Effect boundaries
- No type assertions (`as Type` banned by lint)
- No `Promise`/`try-catch` escape hatches — use Effect error types
- Services use Tags/Layers — not classes with constructor injection
- Schemas validate all external data — not runtime casts
- `packages/logic` remains zero-side-effect

### Anti-Pattern: Layer Indirection Without Depth

A Layer is not automatically good architecture. A service that merely forwards
one method to Firestore with no policy, validation, batching, retries, error
shaping, or test seam may be **shallow indirection**. The deletion test catches
this: if removing the Layer just moves the Firestore call to the caller with
no loss of locality, the Layer isn't earning its keep.
