# Lens — break-it

Static review stops at the diff; bugs live in unchanged files that only break under
the runtime states the diff creates. This lens builds the state matrix from the
discriminators the diff touches, then traces every predicate that now sees a new state.

## When to fire

- Touches a `S.Literal(...)` schema, or a validator over a literal union
  (`isSourceAllowedForVerb`, `VALID_VERBS`/`VALID_SOURCES`/`VALID_AXES` `Set.has`).
- Adds/removes a `Data.TaggedError` variant, or changes a `catchTags` / `mapError`.
- Adds a `Context.Tag` requirement to a service, or changes a `Layer.effect` /
  `Layer.provide` composition.
- Changes a `where(...)` Firestore filter, a switch/enum, or a string-comparison guard
  (`regulationMark >= "H"`, `classifiedBy !== "llm"`, `keepLatestPerName`).

Fail closed: if the diff plausibly changes the *set of states* reachable at runtime,
fire the lens.

## Prompt

Inspect the diff. Then:

1. **Enumerate the state matrix.** Axes come from the discriminators the diff touches:
   - card function `verb` (17) × `source` (8) × `classifiedBy` (`llm`/`manual`/`seed`)
   - regulation mark / legality (`H`-on, `null` marks, reprints)
   - error-tag discriminants (`Data.TaggedError` `_tag` values)
   - schema literals (`S.Literal(...)`, `CardFunctionsSchema`, `CardFunctionEntrySchema`)
   - layer requirements (`Context.Tag` → `Layer.provide`)

2. **Trace predicates for each cell** with repo-wide `rg`. Look for every predicate on
   the path, in particular:
   - `Set.has(...)` validators that *drop* entries (e.g. `normalizeEntries` dropping an
     entry whose `source` isn't `isSourceAllowedForVerb`)
   - `S.Literal(...)` decode sites — a new literal value decodes, but an old validator
     `Set` or a `switch` not updated silently drops/mishandles it
   - `catchTags` / `mapError` — a new `Data.TaggedError` variant that a downstream
     `catchTags` doesn't handle (falls through to a generic error or a crash)
   - `Layer.effect`/`Layer.provide` — a new `Context.Tag` requirement not provided at a
     call site → "Service not found" at runtime (this is a recurring pokedojo bug)
   - `where(...)` filters and string comparisons (`regulationMark >= "H"`,
     `classifiedBy !== "llm"`, `keepLatestPerName` reg-mark tiebreak)

3. **Flag any predicate that will not hold for the new state.** Cite `file:line` for the
   predicate site and the diff site that made the state reachable. A vague "may break
   under X" without a predicate site is not a finding.

## Output shape

Per finding:

- **State cell** — the (axis × axis × …) tuple where the predicate breaks.
- **Failing predicate** — `file:line` and the exact assertion / `Set.has` / `S.Literal` /
  `catchTags` / `.where()`.
- **How the diff makes it reachable** — the diff site and the new state.
- **Suggested fix** — extend the predicate/validator, add the value to the valid set,
  handle the error variant, or provide the missing layer.
