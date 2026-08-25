# Card Function Search — type + attack energy cost Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Teach card-function search to filter by the Pokémon's own type (normalized from colloquial names) and by an attack's energy cost (`attacks[].cost`), so `"dark pokemon with draw"` and `"pokemon with water energy attack with retreat lock"` both work.

**Architecture:** A pure `energy-type.ts` module in `@pokedojo/logic` owns the 11-type canonical vocabulary + alias map and four helpers (`normalizeEnergyType`, `extractExplicitAttackEnergy`, `stripAttackEnergyWords`, `renderTypeVocabularyPrompt`). The parser gains a deterministic "X energy attack" cue and a new `attackEnergy` schema field; `matchesAttributes` normalizes `type`/`attackEnergy` and filters attack cost against `attacks[].cost`.

**Tech Stack:** Effect-TS 3.21.2, `@effect/schema`, vitest, pnpm/turborepo. No new services or error types.

**Spec:** `docs/specs/2026-08-25-card-function-search-type-and-energy-cost.md`

---

## File Structure

| File | Responsibility |
|---|---|
| `packages/logic/src/card-function/energy-type.ts` (new) | canonical type vocabulary + alias map + 4 pure helpers |
| `packages/logic/src/card-function/energy-type.test.ts` (new) | unit tests for the helpers |
| `packages/logic/src/card-function/index.ts` | re-export helpers |
| `packages/logic/src/card-function/types.ts` | add `attackEnergy` to `CardFunctionQueryAttributes` |
| `packages/db/src/queries/card-function-parser-live.ts` | schema field + prompt + deterministic cue |
| `packages/db/src/queries/card-function-search-live.ts` | `matchesAttributes` type/attackEnergy clauses |
| `packages/db/src/queries/card-function-parser-live.test.ts` | parser tests |
| `packages/db/src/queries/card-function-search-live.test.ts` | search tests |
| `packages/db/src/queries/card-function-search.integration.test.ts` | end-to-end attack-cost test |

Reference for the extraction pattern: `packages/logic/src/card-function/explicit-category.ts`.

---

## Task 1: `normalizeEnergyType` + type vocabulary

**Files:**
- Create: `packages/logic/src/card-function/energy-type.ts`
- Test: `packages/logic/src/card-function/energy-type.test.ts`
- Modify: `packages/logic/src/card-function/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-function/energy-type.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { normalizeEnergyType } from "./energy-type.js";

describe("normalizeEnergyType", () => {
  it("maps colloquial alternates of the same TCG type to the canonical name", () => {
    expect(normalizeEnergyType("dark")).toBe("darkness");
    expect(normalizeEnergyType("electric")).toBe("lightning");
    expect(normalizeEnergyType("lightning")).toBe("lightning");
    expect(normalizeEnergyType("steel")).toBe("metal");
    expect(normalizeEnergyType("leaf")).toBe("grass");
    expect(normalizeEnergyType("plant")).toBe("grass");
    expect(normalizeEnergyType("normal")).toBe("colorless");
    expect(normalizeEnergyType("colourless")).toBe("colorless");
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(normalizeEnergyType("Darkness")).toBe("darkness");
    expect(normalizeEnergyType("  Water ")).toBe("water");
  });

  it("returns the canonical name for every canonical type (identity)", () => {
    const canonicals = ["grass", "fire", "water", "lightning", "psychic", "fighting", "darkness", "metal", "fairy", "dragon", "colorless"];
    for (const c of canonicals) expect(normalizeEnergyType(c)).toBe(c);
  });

  it("returns undefined for game-type words and unknown values", () => {
    expect(normalizeEnergyType("ice")).toBeUndefined();
    expect(normalizeEnergyType("rock")).toBeUndefined();
    expect(normalizeEnergyType("ghost")).toBeUndefined();
    expect(normalizeEnergyType("")).toBeUndefined();
    expect(normalizeEnergyType(null)).toBeUndefined();
    expect(normalizeEnergyType(undefined)).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: FAIL — `Cannot find module './energy-type.js'` (or `normalizeEnergyType` is not exported).

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-function/energy-type.ts`:

```ts
/**
 * Energy-type vocabulary normalization for card-function search.
 *
 * A Pokémon's `types` and an attack's `cost` share one canonical vocabulary —
 * the 11 TCG energy names. Queries use colloquial alternates of the *same* TCG
 * type ("dark", "electric", "steel"), so this module maps them to canonical
 * lowercase names. It deliberately does NOT map Pokémon-game-type names onto
 * TCG types ("ice"→"water", "rock"→"fighting") — those are lossy and would
 * surface cards the user didn't mean.
 */

const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ["grass", "grass"],
  ["leaf", "grass"],
  ["plant", "grass"],
  ["fire", "fire"],
  ["water", "water"],
  ["lightning", "lightning"],
  ["electric", "lightning"],
  ["psychic", "psychic"],
  ["fighting", "fighting"],
  ["darkness", "darkness"],
  ["dark", "darkness"],
  ["metal", "metal"],
  ["steel", "metal"],
  ["fairy", "fairy"],
  ["dragon", "dragon"],
  ["colorless", "colorless"],
  ["colourless", "colorless"],
  ["normal", "colorless"],
]);

/**
 * Map a raw type/energy word to its canonical lowercase name, or `undefined`
 * when the word is not a recognized TCG type (including game-type names like
 * "ice" or "rock", which have no direct TCG equivalent).
 */
export function normalizeEnergyType(raw: string | null | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  return TYPE_ALIASES.get(raw.toLowerCase().trim());
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: PASS (4 tests).

- [ ] **Step 5: Export + commit**

In `packages/logic/src/card-function/index.ts`, add after the `explicit-category` export (line 2):

```ts
export { normalizeEnergyType } from "./energy-type.js";
```

(Tasks 2 and 3 extend this export as their helpers land.)

```bash
git add packages/logic/src/card-function/energy-type.ts packages/logic/src/card-function/energy-type.test.ts packages/logic/src/card-function/index.ts
git commit -m "feat(logic): add energy-type vocabulary normalization for card search"
```

---

## Task 2: `extractExplicitAttackEnergy` + `stripAttackEnergyWords`

**Files:**
- Modify: `packages/logic/src/card-function/energy-type.ts`
- Test: `packages/logic/src/card-function/energy-type.test.ts`

- [ ] **Step 1: Write the failing test** (append to `energy-type.test.ts`)

```ts
import { extractExplicitAttackEnergy, stripAttackEnergyWords } from "./energy-type.js";

describe("extractExplicitAttackEnergy", () => {
  it("detects the \"X energy attack\" phrase", () => {
    expect(extractExplicitAttackEnergy("water energy attack")).toBe("water");
    expect(extractExplicitAttackEnergy("electric energy attack")).toBe("lightning");
  });

  it("detects \"attack … X energy\" phrasing", () => {
    expect(extractExplicitAttackEnergy("attack that costs lightning energy")).toBe("lightning");
  });

  it("does not treat a bare type word or a bare energy mention as an attack cost", () => {
    expect(extractExplicitAttackEnergy("dark pokemon with draw")).toBeUndefined();
    expect(extractExplicitAttackEnergy("accelerate water energy")).toBeUndefined();
    expect(extractExplicitAttackEnergy("Dark Patch")).toBeUndefined();
  });
});

describe("stripAttackEnergyWords", () => {
  it("removes the attack-energy phrase from free text", () => {
    expect(stripAttackEnergyWords("water energy attack with retreat lock")).toBe("with retreat lock");
  });

  it("leaves text untouched when no attack-energy phrase is present", () => {
    expect(stripAttackEnergyWords("dark pokemon with draw")).toBe("dark pokemon with draw");
  });
});
```

(Update the import at the top to the full set: `import { extractExplicitAttackEnergy, normalizeEnergyType, stripAttackEnergyWords } from "./energy-type.js";`)

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: FAIL — `extractExplicitAttackEnergy` is not exported.

- [ ] **Step 3: Write minimal implementation** (append to `energy-type.ts`)

```ts
const ALIAS_ALTERNATION = [...TYPE_ALIASES.keys()].sort((a, b) => b.length - a.length).join("|");

/**
 * The "X energy attack" patterns — a type word adjacent to both "energy" and
 * "attack". These are the only phrases deterministically treated as an attack
 * *cost*; a bare type word ("dark pokemon") or a bare "X energy" ("accelerate
 * water energy") is not.
 */
const ATTACK_ENERGY_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b(${ALIAS_ALTERNATION})\\s+energy\\s+attack\\b`, "i"),
  new RegExp(`\\battack\\b[^.!?]{0,40}?\\b(${ALIAS_ALTERNATION})\\s+energy\\b`, "i"),
];

/**
 * Detect an explicitly-named attack energy cost ("water energy attack",
 * "attack that costs lightning energy") and return the canonical type name.
 * Returns `undefined` when the query doesn't name an attack's energy cost.
 */
export function extractExplicitAttackEnergy(text: string): string | undefined {
  for (const pattern of ATTACK_ENERGY_PATTERNS) {
    const match = pattern.exec(text);
    if (match !== null) return normalizeEnergyType(match[1]);
  }
  return undefined;
}

/** Remove the "X energy attack" phrase from free text so it doesn't pollute semantic search. */
export function stripAttackEnergyWords(text: string): string {
  let result = text;
  for (const pattern of ATTACK_ENERGY_PATTERNS) {
    result = result.replace(new RegExp(pattern.source, "gi"), " ");
  }
  return result.replace(/\s+/g, " ").trim();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/card-function/energy-type.ts packages/logic/src/card-function/energy-type.test.ts
git commit -m "feat(logic): extract attack energy cost from free text deterministically"
```

---

## Task 3: `renderTypeVocabularyPrompt`

**Files:**
- Modify: `packages/logic/src/card-function/energy-type.ts`
- Modify: `packages/logic/src/card-function/index.ts`
- Test: `packages/logic/src/card-function/energy-type.test.ts`

- [ ] **Step 1: Write the failing test** (append to `energy-type.test.ts`)

```ts
import { renderTypeVocabularyPrompt } from "./energy-type.js";

describe("renderTypeVocabularyPrompt", () => {
  it("lists canonical names and their colloquial aliases", () => {
    const prompt = renderTypeVocabularyPrompt();
    expect(prompt).toContain("darkness");
    expect(prompt).toContain("dark");
    expect(prompt).toContain("lightning");
    expect(prompt).toContain("electric");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: FAIL — `renderTypeVocabularyPrompt` is not exported.

- [ ] **Step 3: Write minimal implementation** (append to `energy-type.ts`)

```ts
/**
 * Render the canonical energy names and their colloquial aliases for injection
 * into the parser prompt. Derived from `TYPE_ALIASES` so it cannot drift.
 */
export function renderTypeVocabularyPrompt(): string {
  const aliasesByCanonical = new Map<string, string[]>();
  for (const [alias, canonical] of TYPE_ALIASES) {
    if (alias === canonical) continue;
    const list = aliasesByCanonical.get(canonical) ?? [];
    list.push(alias);
    aliasesByCanonical.set(canonical, list);
  }
  const canonicals = [...new Set(TYPE_ALIASES.values())];
  return canonicals
    .map((canonical) => {
      const aliases = aliasesByCanonical.get(canonical) ?? [];
      return aliases.length > 0 ? `${canonical} (aliases: ${aliases.join(", ")})` : canonical;
    })
    .join(", ");
}
```

- [ ] **Step 4: Finalize the index export**

In `packages/logic/src/card-function/index.ts`, replace the `normalizeEnergyType`-only export (from Task 1) with the full line:

```ts
export { extractExplicitAttackEnergy, normalizeEnergyType, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic test -- energy-type`
Expected: PASS (all tests).

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-function/energy-type.ts packages/logic/src/card-function/energy-type.test.ts packages/logic/src/card-function/index.ts
git commit -m "feat(logic): render type vocabulary for the search parser prompt"
```

---

## Task 4: `attackEnergy` on `CardFunctionQueryAttributes`

**Files:**
- Modify: `packages/logic/src/card-function/types.ts`

- [ ] **Step 1: Add the field**

In `CardFunctionQueryAttributes` (line 62), insert as the first member:

```ts
export interface CardFunctionQueryAttributes {
  /** Attack cost energy type — a card has an attack that costs this energy. Normalized at match time. */
  readonly attackEnergy?: string;
  readonly category?: "energy" | "pokemon" | "trainer";
  readonly hpMax?: number;
  readonly hpMin?: number;
  readonly retreatMax?: number;
  readonly stage?: "basic" | "stage1" | "stage2" | null;
  readonly type?: string;
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pokedojo/logic typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/logic/src/card-function/types.ts
git commit -m "feat(logic): add attackEnergy to card function query attributes"
```

---

## Task 5: Parser — schema, prompt, deterministic cue

**Files:**
- Modify: `packages/db/src/queries/card-function-parser-live.ts`
- Test: `packages/db/src/queries/card-function-parser-live.test.ts`

- [ ] **Step 1: Write the failing tests** (append to `card-function-parser-live.test.ts`)

```ts
it("passes through an LLM-provided attack energy cost", async () => {
  const vertex: VertexAiService = {
    ...VERTEX_FAKE,
    generateJson: () =>
      Effect.succeed({
        attributes: { attackEnergy: "water" },
        freeTextForVector: "water attack",
        functions: [{ function: "boost" }],
        tilt: "structured",
      }),
  };
  const parser = makeCardFunctionQueryParser(vertex);
  const result = await Effect.runPromise(parser.parse("water attack"));
  expect(result.attributes.attackEnergy).toBe("water");
});

it("strips a null attack energy cost", async () => {
  const vertex: VertexAiService = {
    ...VERTEX_FAKE,
    generateJson: () =>
      Effect.succeed({
        attributes: { attackEnergy: null },
        freeTextForVector: "big ex",
        functions: [],
        tilt: "none",
      }),
  };
  const parser = makeCardFunctionQueryParser(vertex);
  const result = await Effect.runPromise(parser.parse("big ex"));
  expect(result.attributes.attackEnergy).toBeUndefined();
});

it("extracts a deterministic attack energy cost and drops a conflicting type", async () => {
  const vertex: VertexAiService = {
    ...VERTEX_FAKE,
    generateJson: () =>
      Effect.succeed({
        attributes: { attackEnergy: "fire", type: "water" },
        freeTextForVector: "water energy attack with retreat lock",
        functions: [{ function: "lock", target: "retreat" }],
        tilt: "structured",
      }),
  };
  const parser = makeCardFunctionQueryParser(vertex);
  const result = await Effect.runPromise(parser.parse("water energy attack with retreat lock"));
  expect(result.attributes.attackEnergy).toBe("water");
  expect(result.attributes.type).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/db test -- card-function-parser-live`
Expected: FAIL — the `attackEnergy` property is stripped by strict schema decode, so `result.attributes.attackEnergy` is `undefined` for the first test.

- [ ] **Step 3: Wire the parser**

In `packages/db/src/queries/card-function-parser-live.ts`:

(a) Replace the import on line 3 with:

```ts
import {
  extractExplicitAttackEnergy,
  extractExplicitCategory,
  normalizeCategory,
  normalizeEnergyType,
  renderTaxonomyPrompt,
  renderTypeVocabularyPrompt,
  stripAttackEnergyWords,
  stripCategoryWords,
} from "@pokedojo/logic";
```

(b) In `ParserResponseSchema`, add `attackEnergy` as the first attribute member:

```ts
  attributes: Schema.Struct({
    attackEnergy: Schema.optional(Schema.NullOr(Schema.String)),
    category: Schema.optional(Schema.NullOr(Schema.String)),
    hpMax: Schema.optional(Schema.NullOr(Schema.Number)),
    hpMin: Schema.optional(Schema.NullOr(Schema.Number)),
    retreatMax: Schema.optional(Schema.NullOr(Schema.Number)),
    stage: Schema.optional(Schema.NullOr(Schema.Literal("basic", "stage1", "stage2"))),
    type: Schema.optional(Schema.NullOr(Schema.String)),
  }),
```

(c) Replace the block from `const explicitCategory = extractExplicitCategory(text);` through the `freeTextForVector` assignment (lines 67–81) with:

```ts
        const explicitCategory = extractExplicitCategory(text);
        const category = explicitCategory ?? normalizeCategory(parsed.attributes.category);

        // An explicitly-named attack energy cost ("water energy attack") is a
        // hard, deterministic signal — extract it rather than trust the LLM.
        const explicitAttackEnergy = extractExplicitAttackEnergy(text);

        const rawType = parsed.attributes.type;
        // When the attack-cost cue fired, drop an LLM `type` naming that same
        // energy (a Pokémon's own type is never an attack cost).
        const type = rawType !== null && rawType !== undefined
          && !(explicitAttackEnergy !== undefined && normalizeEnergyType(rawType) === explicitAttackEnergy)
          ? rawType
          : undefined;

        const rawAttackEnergy = parsed.attributes.attackEnergy;
        const attackEnergy = explicitAttackEnergy
          ?? (rawAttackEnergy !== null && rawAttackEnergy !== undefined ? rawAttackEnergy : undefined);

        const attributes: ParsedCardFunctionQuery["attributes"] = {
          ...(category !== undefined ? { category } : {}),
          ...(parsed.attributes.stage !== null && parsed.attributes.stage !== undefined ? { stage: parsed.attributes.stage } : {}),
          ...(type !== undefined ? { type } : {}),
          ...(attackEnergy !== undefined ? { attackEnergy } : {}),
          ...(parsed.attributes.hpMin !== null && parsed.attributes.hpMin !== undefined ? { hpMin: parsed.attributes.hpMin } : {}),
          ...(parsed.attributes.hpMax !== null && parsed.attributes.hpMax !== undefined ? { hpMax: parsed.attributes.hpMax } : {}),
          ...(parsed.attributes.retreatMax !== null && parsed.attributes.retreatMax !== undefined ? { retreatMax: parsed.attributes.retreatMax } : {}),
        };

        const freeTextForVector = stripAttackEnergyWords(
          explicitCategory !== undefined
            ? stripCategoryWords(parsed.freeTextForVector, explicitCategory)
            : parsed.freeTextForVector,
        );
```

(d) In `systemPrompt()`, insert after the `Function definitions:` line:

```ts
Energy types (use these canonical names; parenthesized words are alternate spellings the user may use):
${renderTypeVocabularyPrompt()}
```

Change the JSON example's `"attributes"` to include `"attackEnergy"`:

```ts
  "attributes": { "category": "trainer", "stage": "basic", "type": "water", "attackEnergy": "lightning", "hpMin": 300, "hpMax": null, "retreatMax": 2 },
```

Append a new bullet after the existing `- "attributes" are HARD FILTERS…` bullet:

```ts
- "type" is the Pokémon's OWN type ("water pokemon", "dark pokemon") — the kind of Pokémon the user wants. "attackEnergy" is the ENERGY COST of an attack ("water energy attack", "attack that costs lightning") — a card that has an attack using that energy. These are different: a Water Pokémon whose attack costs Fire is "type":"water", NOT "attackEnergy":"water". Emit the energy NAME ONLY (e.g. "water"), never the phrase "water energy".
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/db test -- card-function-parser-live`
Expected: PASS (all existing + 3 new tests).

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter @pokedojo/db typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/queries/card-function-parser-live.ts packages/db/src/queries/card-function-parser-live.test.ts
git commit -m "feat(db): parse attack energy cost and type vocabulary in card function parser"
```

---

## Task 6: `matchesAttributes` — normalized type + attack cost

**Files:**
- Modify: `packages/db/src/queries/card-function-search-live.ts`
- Test: `packages/db/src/queries/card-function-search-live.test.ts`

- [ ] **Step 1: Write the failing tests** (append to `card-function-search-live.test.ts`)

```ts
it("normalizes a colloquial type name against card.types", async () => {
  const card = { ...HEAL_CARD, category: "pokemon", types: ["Darkness"] };
  const cards: CardSearch = {
    getByDocId: () => Effect.succeed(card),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([card]),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed(["SSP-076"]),
    getForCard: () => Effect.succeed(null),
    getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
    listLowConfidence: () => Effect.succeed([]),
  };
  const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

  const results = await Effect.runPromise(
    search.search({ attributes: { type: "dark" }, functions: [{ function: "heal" }] }),
  );

  expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
});

it("normalizes a colloquial attack energy name against attack cost", async () => {
  const card = { ...HEAL_CARD, category: "pokemon", attacks: [{ name: "Thunder", cost: ["Lightning"], damage: "40" }] };
  const cards: CardSearch = {
    getByDocId: () => Effect.succeed(card),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([card]),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed(["SSP-076"]),
    getForCard: () => Effect.succeed(null),
    getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
    listLowConfidence: () => Effect.succeed([]),
  };
  const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

  const results = await Effect.runPromise(
    search.search({ attributes: { attackEnergy: "electric" }, functions: [{ function: "heal" }] }),
  );

  expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
});

it("filters attack energy cost independently from the Pokémon's own type", async () => {
  const waterFire = { ...HEAL_CARD, category: "pokemon", types: ["Water"], attacks: [{ name: "Flame", cost: ["Fire"], damage: "40" }] };
  const cards: CardSearch = {
    getByDocId: () => Effect.succeed(waterFire),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([waterFire]),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed(["SSP-076"]),
    getForCard: () => Effect.succeed(null),
    getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
    listLowConfidence: () => Effect.succeed([]),
  };
  const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

  const byType = await Effect.runPromise(search.search({ attributes: { type: "water" }, functions: [{ function: "heal" }] }));
  expect(byType.map((r) => r.cardId)).toEqual(["SSP-076"]);

  const byWaterCost = await Effect.runPromise(search.search({ attributes: { attackEnergy: "water" }, functions: [{ function: "heal" }] }));
  expect(byWaterCost).toHaveLength(0);

  const byFireCost = await Effect.runPromise(search.search({ attributes: { attackEnergy: "fire" }, functions: [{ function: "heal" }] }));
  expect(byFireCost.map((r) => r.cardId)).toEqual(["SSP-076"]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/db test -- card-function-search-live`
Expected: FAIL — the `attackEnergy` queries are unfiltered (both cards pass through), so the `byWaterCost` and `byFireCost`/`byType` assertions diverge.

- [ ] **Step 3: Write minimal implementation**

In `packages/db/src/queries/card-function-search-live.ts`:

(a) Add `normalizeEnergyType` to the `@pokedojo/logic` import block (the one that imports `fuseScore`, `keepLatestPerName`, etc.):

```ts
import {
  CardRepository as CardRepositoryTag,
  fuseScore,
  keepLatestPerName,
  normalizeEnergyType,
  RepositoryError,
  sparseTokenScore,
  tokenize,
  weightsForTilt,
} from "@pokedojo/logic";
```

(b) Replace `matchesAttributes` (lines 296–308) with:

```ts
function matchesAttributes(card: CardSearchResult, attrs: CardFunctionQueryAttributes): boolean {
  if (attrs.category !== undefined && !eqInsensitive(card.category, attrs.category)) return false;
  if (attrs.stage !== undefined && !eqInsensitive(card.stage, attrs.stage)) return false;
  if (attrs.type !== undefined) {
    const canonical = normalizeEnergyType(attrs.type);
    const matches = canonical !== undefined && (card.types?.some((t) => t.toLowerCase() === canonical) ?? false);
    if (!matches) return false;
  }
  if (attrs.attackEnergy !== undefined) {
    const canonical = normalizeEnergyType(attrs.attackEnergy);
    const matches = canonical !== undefined
      && (card.attacks?.some((a) => a.cost?.some((c) => c.toLowerCase() === canonical)) ?? false);
    if (!matches) return false;
  }
  if (attrs.hpMin !== undefined && (card.hp === null || card.hp < attrs.hpMin)) return false;
  if (attrs.hpMax !== undefined && (card.hp === null || card.hp > attrs.hpMax)) return false;
  if (attrs.retreatMax !== undefined && (card.retreat === null || card.retreat > attrs.retreatMax)) return false;
  return true;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/db test -- card-function-search-live`
Expected: PASS (all existing + 3 new tests).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/queries/card-function-search-live.ts packages/db/src/queries/card-function-search-live.test.ts
git commit -m "feat(db): filter card search by attack energy cost and normalized type"
```

---

## Task 7: End-to-end example query (integration)

**Files:**
- Modify: `packages/db/src/queries/card-function-search.integration.test.ts`

- [ ] **Step 1: Add a Water-attacking lock card to the corpus**

Append to the `CORPUS` array (after the `ACCEL-001` entry):

```ts
  {
    card: {
      abilities: null,
      attacks: [{ cost: ["Water"], damage: "30", effect: "Your opponent's Active Pokémon can't retreat during their next turn.", name: "Ice Block" }],
      category: "pokemon",
      dexId: null,
      docId: "LOCK-001",
      effect: null,
      energyType: null,
      evolveFrom: null,
      hp: 90,
      image: null,
      localId: null,
      name: "Water Locker",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: 2,
      searchTokens: ["retreat", "lock", "water"],
      setId: null,
      setName: "Surging Sparks",
      stage: "basic",
      subtypes: null,
      suffix: null,
      trainerType: null,
      types: ["Water"],
      weaknesses: null,
    },
    entries: [{ confidence: 1, function: "lock", primary: true, scope: null, source: "attack", strength: 0.9, target: "retreat" }],
    vector: [0, 0, 0, 0],
  },
```

Also update `REPOSITORY.getAllStandardCardNames` to include `"Water Locker"`:

```ts
  getAllStandardCardNames: () => Effect.succeed(["Jumbo Ice Cream", "Wally's", "Dudunsparce", "Crispin", "Water Locker"]),
```

- [ ] **Step 2: Write the failing test** (append to the integration `describe` block)

```ts
it("surfaces a water-energy attack card for \"water energy attack with retreat lock\"", async () => {
  const search = makeSearch();
  const results = await Effect.runPromise(
    search.search({ text: "water energy attack with retreat lock" }),
  );

  expect(results.map((r) => r.cardId)).toContain("LOCK-001");
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/db test -- card-function-search.integration`
Expected: FAIL — `LOCK-001` is not surfaced (no `attackEnergy` filtering yet; and/or the fixed `VERTEX` parse returns `heal`, not `lock`).

- [ ] **Step 4: Make the deterministic Vertex input-aware**

In the integration test's `VERTEX.generateJson`, return a `lock(retreat)` parse when the prompt names "retreat lock" (the deterministic cue supplies `attackEnergy` regardless of the LLM). Replace the `generateJson` on the `VERTEX` const with:

```ts
  generateJson: (options) =>
    Effect.succeed(
      options.prompt.includes("retreat lock")
        ? { attributes: {}, freeTextForVector: "retreat lock", functions: [{ function: "lock", target: "retreat" }], tilt: "structured" }
        : { attributes: {}, freeTextForVector: "heal", functions: [{ function: "heal" }], tilt: "structured" },
    ),
```

(`options.prompt` is already typed `string` — no assertion needed.)

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/db test -- card-function-search.integration`
Expected: PASS — `LOCK-001` surfaces (attack cost "Water" + `lock(retreat)`), while the trainer/energy heal cards are excluded.

- [ ] **Step 6: Commit**

```bash
git add packages/db/src/queries/card-function-search.integration.test.ts
git commit -m "test(db): cover attack energy cost end-to-end in card function search"
```

---

## Final Verification

- [ ] Run full affected-package checks:

```bash
pnpm --filter @pokedojo/logic test
pnpm --filter @pokedojo/logic typecheck
pnpm --filter @pokedojo/db test
pnpm --filter @pokedojo/db typecheck
```

- [ ] Run the repo-wide gates:

```bash
pnpm lint && pnpm typecheck && pnpm test
```

Expected: all green.
