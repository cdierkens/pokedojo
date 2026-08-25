# Card Function Search — Pokémon type + attack energy cost

**Status:** Draft (post-grilling)
**Date:** 2026-08-25
**Supersedes/extends:** `2026-08-18-card-function-search.md`, `2026-08-22-card-function-search-repair.md`

## Problem

The function search filters on `attributes.type` (the Pokémon's own type) but has
no dimension for **attack energy cost**, and the type vocabulary is not normalized
against real card data. Two queries fail today:

- `"dark pokemon with draw"` — the LLM may emit `type: "dark"`, but card data
  stores `types: ["Darkness"]`; the case-insensitive compare in `matchesAttributes`
  never maps `dark` → `Darkness`, so nothing matches.
- `"pokemon with water energy attack with retreat lock"` — "water energy attack"
  refers to an attack whose **cost** includes Water energy (`attacks[].cost`), not
  the Pokémon's `types`. There is no attribute for this, so it cannot be filtered.

## Verified facts (from `pnpm ops cards`, not training data)

- `card.types` and `attacks[].cost` use the **same 11 canonical TCG energy names**,
  capitalized: `Grass, Fire, Water, Lightning, Psychic, Fighting, Darkness, Metal,
  Fairy, Dragon, Colorless`.
  - Confirmed: Chien-Pao ex `types:["Water"]`, attack cost `["Water","Water"]`;
    Miraidon `["Lightning"]`; Charizard δ `["Darkness"]`; Latias ex
    `["Psychic"]` + cost `["Psychic","Psychic","Colorless"]`.
- `CardSearchResult` already carries `types` and `attacks[].cost` (`card-search.ts`).

## Decisions (locked)

1. **New attribute `attackEnergy?: string`** (single type, mirroring `type`).
   Multi-type attack-cost queries are out of scope for v1.
2. **Type normalization is "same-TCG-type alternate names only"** — colloquial
   names of the *same* TCG type map to canonical (`dark→Darkness`,
   `electric/lightning→Lightning`, `steel→Metal`, `leaf/plant→Grass`,
   `normal/colourless→Colorless`), plus canonical names as identity. **No**
   Pokémon-game-type→TCG-type mappings (`ice→Water`, `rock→Fighting`,
   `bug→Grass`, `ghost→Psychic/Darkness`) — those are lossy and would surface
   cards the user didn't mean. An unrecognized type word yields **no match**
   (honest empty result), not a pass-through.
3. **Normalization lives in `matchesAttributes`**, applied to both `type` and
   `attackEnergy`. This covers the LLM path *and* direct `query.attributes`
   callers (which bypass the parser). The parser stays a faithful transcription +
   schema decode, matching the existing convention where `type` is passed raw.
4. **Deterministic `attackEnergy` and `type` extraction.** The phrase "X energy
   attack" (a type word adjacent to both "energy" and "attack") is an unambiguous
   signal for attack *cost*, so `attackEnergy` is extracted deterministically and
   stripped from the vector text. The phrase "X pokemon" / "X-type" is an
   unambiguous signal for the Pokémon's *own* type, so `type` is also extracted
   deterministically (`extractExplicitType`). Only the bare type word ("dark",
   "water") with no "pokemon"/"type"/"energy" cue stays LLM-judged + normalized.
   When the attack-cost cue fires but no type claim is present, an LLM-emitted
   `type` naming that same energy is dropped (a confident-but-wrong `type` can't
   silently coexist with the cue).
5. **Explicit filters are the escape hatch.** `CardFunctionQuery.attributes`
   accepts `type`/`attackEnergy`/`functions` deterministically and **takes
   precedence over parser-derived attributes** when both are present. An
   attribute-only query (attributes, no function and no free text) enumerates the
   standard pool via `CardSearch.listStandard()` so the hard filter actually runs.
   Facet UI on `/toolbelt/card-search` remains out of scope for this change.
6. **No new Effect service or error type** — this is additive to the existing
   `CardFunctionQueryParser` and `CardFunctionSearch`. Existing
   `CardFunctionParseError` / `CardFunctionSearchError` suffice.

## Query model

`CardFunctionQueryAttributes` distinguishes two energy dimensions:

| Attribute | Meaning | Filters on | Example query |
|---|---|---|---|
| `type` | the Pokémon's **own** type | `card.types` | "dark pokemon" |
| `attackEnergy` (new) | the energy cost of an **attack** | `card.attacks[].cost` | "water energy attack" |

They are independent: a Water Pokémon whose attack costs Fire matches
`type:"water"` but NOT `attackEnergy:"water"`.

## Type vocabulary normalization

Pure helper in `@pokedojo/logic` (no side effects):

```ts
// packages/logic/src/card-function/energy-type.ts

/** Canonical (lowercase) → colloquial aliases of the SAME TCG type. */
const TYPE_ALIASES: Readonly<Record<string, string>> = {
  grass: "grass",      leaf: "grass",     plant: "grass",
  fire: "fire",
  water: "water",
  lightning: "lightning", electric: "lightning",
  psychic: "psychic",
  fighting: "fighting",
  darkness: "darkness",  dark: "darkness",
  metal: "metal",        steel: "metal",
  fairy: "fairy",
  dragon: "dragon",
  colorless: "colorless", colourless: "colorless", normal: "colorless",
};

/** Map a raw type/energy word to its canonical lowercase name, or undefined when unrecognized. */
export function normalizeEnergyType(raw: string | null | undefined): string | undefined;

/** Detect "X energy attack" / "attack … X energy" and return the canonical type, else undefined. */
export function extractExplicitAttackEnergy(text: string): string | undefined;

/** Strip the "X energy attack" phrase from free text so it doesn't pollute semantic search. */
export function stripAttackEnergyWords(text: string): string;

/** Render the canonical names + aliases for injection into the parser prompt. */
export function renderTypeVocabularyPrompt(): string;
```

`renderTypeVocabularyPrompt()` derives from `TYPE_ALIASES` (single source of
truth) so the prompt cannot drift from the map.

## Parser changes

`packages/db/src/queries/card-function-parser-live.ts`:

```ts
const ParserResponseSchema = Schema.Struct({
  attributes: Schema.Struct({
    category: Schema.optional(Schema.NullOr(Schema.String)),
    attackEnergy: Schema.optional(Schema.NullOr(Schema.String)),   // NEW
    hpMax: Schema.optional(Schema.NullOr(Schema.Number)),
    hpMin: Schema.optional(Schema.NullOr(Schema.Number)),
    retreatMax: Schema.optional(Schema.NullOr(Schema.Number)),
    stage: Schema.optional(Schema.NullOr(Schema.Literal("basic", "stage1", "stage2"))),
    type: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  freeTextForVector: Schema.String,
  functions: Schema.Array(Schema.Struct({
    function: Schema.String,
    target: Schema.optional(Schema.String),
  })),
  tilt: Schema.Literal("none", "dense", "sparse", "structured"),
});
```

The attribute-building block spreads `attackEnergy` the same way as `type`
(present only when non-null). Deterministic extraction runs alongside the LLM
parse (mirroring the existing category handling):

```ts
// after decoding `parsed`:
const explicitAttackEnergy = extractExplicitAttackEnergy(text);

const attributes: ParsedCardFunctionQuery["attributes"] = {
  ...(category !== undefined ? { category } : {}),
  ...(stage…), …,
  // deterministic cue wins; fall back to the LLM's value
  ...(explicitAttackEnergy !== undefined
      ? { attackEnergy: explicitAttackEnergy }
      : (parsed.attributes.attackEnergy !== null && parsed.attributes.attackEnergy !== undefined
          ? { attackEnergy: parsed.attributes.attackEnergy } : {})),
  // when the cue fired, drop any LLM `type` naming the same energy type so a
  // confident-but-wrong `type` filter can't silently coexist with the cue
  ...(type !== null && type !== undefined && normalizeEnergyType(type) !== explicitAttackEnergy
      ? { type } : {}),
};

const freeTextForVector = stripAttackEnergyWords(
  explicitCategory !== undefined ? stripCategoryWords(parsed.freeTextForVector, explicitCategory) : parsed.freeTextForVector,
);
```

The system prompt gains:

- The rendered type vocabulary (`renderTypeVocabularyPrompt()`).
- A `"attackEnergy"` attribute, set when the user names the energy cost of an
  attack ("water energy attack", "attack that costs lightning"), NOT the Pokémon
  type.
- Explicit disambiguation: `type` = "X pokemon" (the Pokémon is X); `attackEnergy`
  = "X energy attack" / "attack with X energy". Emit the type *name only* (e.g.
  `"water"`), never the phrase `"water energy"`.

> The deterministic cue only fires on the narrow "X energy … attack" pattern;
> a bare "X energy" ("accelerate water energy") is left to the LLM (which will
> emit an `accel`/`ramp` function, not `attackEnergy`), and a bare type word
> ("dark pokemon") stays `type`. This bounds the LLM's risk to exactly the split
> the cue doesn't already settle.

## `matchesAttributes` changes

`packages/db/src/queries/card-function-search-live.ts`:

```ts
if (attrs.type !== undefined) {
  const canonical = normalizeEnergyType(attrs.type);
  const matches = canonical !== undefined
    && (card.types?.some((t) => t.toLowerCase() === canonical) ?? false);
  if (!matches) return false;
}
if (attrs.attackEnergy !== undefined) {
  const canonical = normalizeEnergyType(attrs.attackEnergy);
  const matches = canonical !== undefined
    && (card.attacks?.some((a) => a.cost?.some((c) => c.toLowerCase() === canonical)) ?? false);
  if (!matches) return false;
}
```

Attack-cost matching is **any attack, any cost slot** (`attacks.some` +
`cost.some`) — "has an attack that costs Water" — not an exact-cost equality.

## Type changes

`packages/logic/src/card-function/types.ts`:

```ts
export interface CardFunctionQueryAttributes {
  readonly attackEnergy?: string;      // NEW — attack cost type, normalized at match time
  readonly category?: "energy" | "pokemon" | "trainer";
  readonly hpMax?: number;
  readonly hpMin?: number;
  readonly retreatMax?: number;
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
}
```

## Test cases

### `normalizeEnergyType` (unit, `@pokedojo/logic`)

- `"dark"` → `"darkness"`; `"Darkness"` → `"darkness"` (case-insensitive identity).
- `"electric"` / `"lightning"` → `"lightning"`.
- `"steel"` → `"metal"`; `"leaf"` / `"plant"` → `"grass"`;
  `"normal"` / `"colourless"` → `"colorless"`.
- Canonical identity for all 11 types (`"water"` → `"water"`, …).
- Unknown / game-type word (`"ice"`, `"rock"`, `"ghost"`, `""`, `null`) → `undefined`.

### `extractExplicitAttackEnergy` / `stripAttackEnergyWords` (unit, `@pokedojo/logic`)

- `"water energy attack"` → `"water"`; `"attack that costs lightning energy"` → `"lightning"`.
- `"electric energy attack"` → `"lightning"` (alias normalized).
- `"dark pokemon with draw"` → `undefined` (no energy/attack adjacency).
- `"accelerate water energy"` → `undefined` (energy without "attack" is not a cost).
- `"Dark Patch"` → `undefined`.
- `stripAttackEnergyWords("water energy attack with retreat lock")` removes the
  "water energy attack" phrase, leaving the rest for the vector.

### Parser (unit, `card-function-parser-live.test.ts`)

- LLM returns `attributes.attackEnergy: "water"` → parser passes it through.
- LLM returns `attributes.attackEnergy: null` → omitted from output attributes.
- Deterministic cue overrides the LLM: query `"water energy attack"` with an LLM
  that emitted `attackEnergy:"fire"` (or `type:"water"`) → output
  `attackEnergy:"water"`, and the conflicting `type:"water"` is dropped.
- Prompt string contains the type vocabulary and the `attackEnergy` distinction
  (assert on `systemPrompt` text via a documented seam, if exposed; otherwise
  covered by the search-level tests).

### Search (`card-function-search-live.test.ts`, via public `search`)

- `type:"dark"` matches a card with `types:["Darkness"]`.
- `type:"electric"` matches `types:["Lightning"]`.
- `attackEnergy:"water"` matches a card whose `attacks:[{cost:["Water"]}]`.
- `attackEnergy:"water"` does **not** match a Water-type card whose attack costs
  `["Fire"]` (and vice versa) — proves `type` and `attackEnergy` are independent.
- `attackEnergy:"electric"` matches cost `["Lightning"]`.

### End-to-end example queries (integration, over a small corpus)

- `"dark pokemon with draw"` surfaces a Darkness-type card with a `draw` entry.
- `"pokemon with water energy attack with retreat lock"` surfaces a card with a
  Water-costing attack and a `lock(retreat)` entry; does not surface a Water
  Pokémon whose attacks cost nothing/other types.

## File locations

| Change | File |
|---|---|
| `normalizeEnergyType` + `extractExplicitAttackEnergy` + `stripAttackEnergyWords` + `renderTypeVocabularyPrompt` | `packages/logic/src/card-function/energy-type.ts` (new) |
| export new helpers | `packages/logic/src/card-function/index.ts` |
| `attackEnergy` on `CardFunctionQueryAttributes` | `packages/logic/src/card-function/types.ts` |
| parser schema + prompt + attribute spread | `packages/db/src/queries/card-function-parser-live.ts` |
| `matchesAttributes` type + attack-cost clauses | `packages/db/src/queries/card-function-search-live.ts` |
| helper unit tests | `packages/logic/src/card-function/energy-type.test.ts` (new) |
| search tests | `packages/db/src/queries/card-function-search-live.test.ts` |
| parser tests | `packages/db/src/queries/card-function-parser-live.test.ts` |
| glossary term "Type vs attack energy cost" | `CONTEXT.md` (already added) |

## Out of scope

- Multi-type attack-cost queries (e.g. "water AND colorless attack").
- Pokémon-game-type→TCG-type mappings (`ice→Water`, etc.).
- Web UI facets (the UI only passes free `text` today; no facet surface exists).
- Deterministic type keyword extraction.
- Changes to the classifier or `card_functions` taxonomy.
