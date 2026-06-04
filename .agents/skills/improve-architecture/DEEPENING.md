# Deepening

How to deepen a cluster of shallow modules safely, given its dependencies.

## Dependency Categories

When assessing a candidate, classify its dependencies. The category determines
how the deepened module is tested across its seam.

### 1. In-process

Pure computation, in-memory state, no I/O. Always deepenable — merge the modules
and test through the new interface directly. No adapter needed.

In PokeDojo: anything in `packages/logic`.

### 2. Local-substitutable

Dependencies with local test stand-ins (Firestore emulator, in-memory fake).
Deepenable if the stand-in exists. The seam is internal — not exposed at the
module's external interface.

In PokeDojo: Firestore (emulator available), BigQuery (can mock at Layer level).

### 3. Ports & Adapters (remote but owned)

Your own services across a boundary. Define a port (Effect Tag) at the seam.
The deep module owns the logic; the transport is injected as a Layer. Tests use
an in-memory Layer. Production uses the real Layer.

In PokeDojo: CardRepository Tag + CardRepositoryLive Layer is exactly this pattern.

### 4. True External (mock)

Third-party services you don't control. The deepened module takes the dependency
as an injected Tag; tests provide a mock Layer.

In PokeDojo: TCGdex API, Limitless API, YouTube API — all accessed through
ingest Sources with Effect services.

## Seam Discipline

- **One adapter = hypothetical seam. Two adapters = real seam.** Don't introduce
  a Tag unless at least two implementations are justified (production + test).
- **Internal seams vs external seams.** A deep module can have internal seams
  (used by its own tests) without exposing them through its interface.

## Testing Strategy

- Old unit tests on shallow modules become waste once tests exist at the
  deepened module's interface — delete them.
- Write new tests at the deepened module's interface.
- Tests assert on observable outcomes, not internal state.
- Tests should survive internal refactors.
