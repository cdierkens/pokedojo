# Lens — real-data

Fires when the diff changes the shape of data that already exists in Firestore or
BigQuery, or adds a new value to an enum/literal that has historical rows. A code
change that typechecks can still silently drop or corrupt existing rows.

## When to fire

- A Firestore/BigQuery doc shape change (`cards`, `card_functions`, `sets`,
  `scenarios`, `archetype_profiles`, …).
- A new enum/literal value with existing rows (e.g. a new `CardFunctionVerb`,
  `FunctionSource`, `classifiedBy`, or `content_type`).
- A collection/field rename or a schema migration.
- A `Schema.Struct` where a field became required, changed type, or was removed.

## Prompt

For each shape the diff touches, reason about the **existing** data:

- [ ] **Backward-decode** — will old docs still decode? Adding a `S.Literal` value is
      safe; adding a *required* field, narrowing a type, or renaming a field breaks
      `decodeUnknown` → existing docs silently return `Left`/`null` (a pokedojo silent-drop
      pattern, e.g. `decoded._tag === "Left" ? null`).
- [ ] **Reverse index** — the classifier writes a `functions` array used by
      `where("functions", "array-contains", fn)`. A new verb/source only flows through the
      reverse index after the docs are (re)written — flag a search change that reads a value
      the write path doesn't emit yet.
- [ ] **Migration plan** — if the shape changed, is there a re-classify / re-normalize /
      backfill step (`--reclassify-functions`, a normalizer re-run)? Or will old rows
      silently mismatch the new code?
- [ ] **Provenance** — `classifiedBy` (`llm`/`manual`/`seed`) must be respected; a
      reclassify/migration must not overwrite `manual`/`seed` ground truth.

Flag any case where old data will decode wrong, be dropped, or be treated as a different
state by the new code. Cite `file:line` for both the schema/site and the read site.
