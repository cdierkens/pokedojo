# Deck Data Model — Structured Source of Truth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a deck's card list a validated, first-class `decklist` structure stored on `DeckVersion`, with the raw TCG Live text fully derivable via `serializeDecklist`, and legacy text-only versions migrated lazily on read.

**Architecture:** New Effect Schemas in `packages/types` (`CardReferenceSchema`, `DecklistEntrySchema`, `DecklistSectionSchema`, `DecklistSchema`) back the stored structure; `DeckVersionSchema.decklistText` becomes `decklist: DecklistSchema`. `packages/logic` gains pure `toDecklist` (parse result → stored structure, dropping diagnostics), `serializeDecklist` (structure → TCG Live text), and `migrateDeckVersion` (lazy: text → structure). The workshop Firestore store decodes versions through `migrateDeckVersion`; the workshop route/actions save `decklist` and feed the paste box from `serializeDecklist`. `packages/logic/src/decklist/types.ts` (parse types with `declaredCount`/`computedTotal`) is kept UNCHANGED — parse diagnostics live in logic, stored structure lives in types, and `toDecklist` bridges them. This deviates from spec §6 ("re-export canonical types") because `DecklistSection` carries `declaredCount` used by deck-audit/parser tests; keeping parse types local is zero-churn and cleaner.

**Tech Stack:** Effect 3.21.2, `@effect/schema` (Schema 3.x), TypeScript 5.9.3, vitest, Firebase web SDK (workshop store).

---

## File Structure

| File | Responsibility |
|---|---|
| `packages/types/src/decklist.ts` | NEW — `CardReferenceSchema`, `DecklistEntrySchema`, `DecklistSectionSchema`, `DecklistSchema` + derived types |
| `packages/types/src/decklist.test.ts` | NEW — schema decode tests |
| `packages/types/src/deck-version.ts` | Swap `decklistText: S.String` → `decklist: DecklistSchema` |
| `packages/types/src/workshop.test.ts` | Update `DeckVersionSchema` fixture; add rejection test |
| `packages/types/src/index.ts` | Export decklist schemas/types |
| `packages/logic/src/decklist/serialize.ts` | NEW — `serializeDecklist`, `toDecklist` (pure) |
| `packages/logic/src/decklist/serialize.test.ts` | NEW — serialize + toDecklist tests |
| `packages/logic/src/decklist/migration.ts` | NEW — `migrateDeckVersion`, `DeckVersionMigrationError` |
| `packages/logic/src/decklist/migration.test.ts` | NEW — migration tests |
| `packages/logic/src/decklist/index.ts` | NEW — barrel for the decklist module |
| `packages/logic/src/index.ts` | Add `export * from "./decklist/index.js"` |
| `apps/web/app/lib/firebase-workspace-store.ts` | Decode versions via `migrateDeckVersion` |
| `apps/web/app/features/workshop/actions.ts` | `createDeckAction` saves `decklist: { sections: [] }` |
| `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` | Save `decklist` (parse paste); paste box from `serializeDecklist` |
| `packages/logic/src/workshop/in-memory-workspace-store.test.ts` | Fixture `sampleVersion` uses `decklist` |
| `apps/web/tests/emulator/firebase-workspace-store.test.ts` | Fixtures use `decklist`; add legacy-read migration test (emulator only) |
| `docs/superpowers/specs/2026-09-08-deck-data-model-design.md` | Reconcile §6/§8 with final structure (types.ts unchanged, `toDecklist`) |

**Unchanged by design:** `packages/logic/src/decklist/types.ts`, `packages/logic/src/decklist/parser.ts`, `parser.test.ts`, deck-check, deck-audit. All existing consumers keep working.

---

## Task 1: `Decklist` schemas in `packages/types`

**Files:**
- Create: `packages/types/src/decklist.ts`
- Create: `packages/types/src/decklist.test.ts`
- Modify: `packages/types/src/deck-version.ts`
- Modify: `packages/types/src/workshop.test.ts`
- Modify: `packages/types/src/index.ts`

- [ ] **Step 1: Write the failing schema tests**

Create `packages/types/src/decklist.test.ts`:

```ts
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { DecklistSchema } from "./decklist.js";

const DECKLIST = {
  sections: [
    {
      type: "Pokémon",
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: 97, setCode: "JTG" } },
      ],
    },
    {
      type: "Trainer",
      entries: [
        { count: 4, name: "Buddy-Buddy Poffin", ref: { collectorNumber: 144, setCode: "TEF" } },
      ],
    },
    {
      type: "Energy",
      entries: [
        { count: 8, name: "Darkness Energy", ref: { collectorNumber: 7, setCode: "MEE" } },
      ],
    },
  ],
};

const decode = (u: unknown) =>
  Schema.decodeUnknownSync(DecklistSchema, { onExcessProperty: "ignore" })(u);

describe("DecklistSchema", () => {
  it("decodes a full decklist", () => {
    expect(decode(DECKLIST)).toEqual(DECKLIST);
  });

  it("rejects an entry with a non-numeric count", () => {
    const bad = {
      sections: [
        {
          type: "Pokémon",
          entries: [{ count: "four", name: "X", ref: { collectorNumber: 1, setCode: "SSP" } }],
        },
      ],
    };
    expect(() => decode(bad)).toThrow();
  });

  it("rejects an unknown section type", () => {
    const bad = { sections: [{ type: "Pokemon", entries: [] }] };
    expect(() => decode(bad)).toThrow();
  });

  it("ignores excess fields from the wire format", () => {
    const withExcess = {
      computedTotal: 16,
      sections: DECKLIST.sections.map((s) => ({
        ...s,
        declaredCount: s.entries.length,
      })),
    };
    expect(decode(withExcess)).toEqual(DECKLIST);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter @pokedojo/types test src/decklist.test.ts`
Expected: FAIL with "Cannot find module './decklist.js'".

- [ ] **Step 3: Implement the schemas**

Create `packages/types/src/decklist.ts`:

```ts
import { Schema as S } from "effect";

/** A reference to a card using TCG Live format (e.g., "SSP 76"). */
export const CardReferenceSchema = S.Struct({
  collectorNumber: S.Number,
  setCode: S.String,
});

/** A single card line in a structured decklist. */
export const DecklistEntrySchema = S.Struct({
  count: S.Number,
  name: S.String,
  ref: CardReferenceSchema,
});

/** A decklist section (Pokémon, Trainer, or Energy). */
export const DecklistSectionSchema = S.Struct({
  entries: S.Array(DecklistEntrySchema),
  type: S.Literal("Pokémon", "Trainer", "Energy"),
});

/** A structured decklist — the stored source of truth for a deck's cards. */
export const DecklistSchema = S.Struct({
  sections: S.Array(DecklistSectionSchema),
});

export type CardReference = S.Schema.Type<typeof CardReferenceSchema>;
export type Decklist = S.Schema.Type<typeof DecklistSchema>;
export type DecklistEntry = S.Schema.Type<typeof DecklistEntrySchema>;
export type DecklistSection = S.Schema.Type<typeof DecklistSectionSchema>;
```

Update `packages/types/src/deck-version.ts` to the full file:

```ts
import { Schema as S } from "effect";

import { DecklistSchema } from "./decklist.js";

/**
 * Immutable full decklist snapshot for a Workshop deck. Saves are append-only;
 * diffs are computed from snapshots at read time. The structured `decklist` is
 * the source of truth; the raw TCG Live text is derived via
 * `serializeDecklist` (packages/logic).
 */
export const DeckVersionSchema = S.Struct({
  changeNote: S.NullOr(S.String),
  createdAt: S.Number,
  deckId: S.String,
  decklist: DecklistSchema,
  id: S.String,
});

export type DeckVersion = S.Schema.Type<typeof DeckVersionSchema>;
```

- [ ] **Step 4: Update the existing `workshop.test.ts` DeckVersion fixture**

In `packages/types/src/workshop.test.ts`, replace the `DeckVersionSchema decodes immutable decklist snapshots` test (lines 25–34) with:

```ts
  it("DeckVersionSchema decodes immutable decklist snapshots", () => {
    const version = {
      changeNote: "initial import",
      createdAt: 1_700_000_000_000,
      deckId: "deck-1",
      decklist: {
        sections: [
          {
            type: "Pokémon" as const,
            entries: [
              { count: 1, name: "Slowking", ref: { collectorNumber: 58, setCode: "SCR" } },
            ],
          },
        ],
      },
      id: "version-1",
    };
    expect(S.decodeUnknownSync(DeckVersionSchema)(version)).toEqual(version);
  });

  it("DeckVersionSchema rejects a version without decklist", () => {
    expect(() =>
      S.decodeUnknownSync(DeckVersionSchema)({
        changeNote: null,
        createdAt: 1,
        deckId: "deck-1",
        id: "version-1",
      }),
    ).toThrow();
  });
```

- [ ] **Step 5: Export from `packages/types/src/index.ts`**

Add after the `Deck` block (the `DeckFormatSchema, DeckSchema` export, around line 56):

```ts
export {
  CardReferenceSchema,
  DecklistEntrySchema,
  DecklistSchema,
  DecklistSectionSchema,
} from "./decklist.js";
export type {
  CardReference,
  Decklist,
  DecklistEntry,
  DecklistSection,
} from "./decklist.js";
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm --filter @pokedojo/types test src/decklist.test.ts src/workshop.test.ts`
Expected: PASS (4 decklist tests + updated workshop tests).

- [ ] **Step 7: Typecheck + commit**

Run: `pnpm --filter @pokedojo/types typecheck` — Expected: PASS.
Commit:

```bash
git add packages/types/src/decklist.ts packages/types/src/decklist.test.ts packages/types/src/deck-version.ts packages/types/src/workshop.test.ts packages/types/src/index.ts
git commit -m "feat(types): add Decklist schema and make it the DeckVersion source of truth"
```

---

## Task 2: `serializeDecklist` + `toDecklist`

**Files:**
- Create: `packages/logic/src/decklist/serialize.ts`
- Create: `packages/logic/src/decklist/serialize.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/logic/src/decklist/serialize.test.ts`:

```ts
import type { Decklist } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { parseDecklist } from "./parser.js";
import { serializeDecklist, toDecklist } from "./serialize.js";

const DECKLIST: Decklist = {
  sections: [
    {
      type: "Pokémon",
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: 97, setCode: "JTG" } },
      ],
    },
    {
      type: "Trainer",
      entries: [
        { count: 4, name: "Buddy-Buddy Poffin", ref: { collectorNumber: 144, setCode: "TEF" } },
      ],
    },
    {
      type: "Energy",
      entries: [
        { count: 8, name: "Darkness Energy", ref: { collectorNumber: 7, setCode: "MEE" } },
      ],
    },
  ],
};

const TEXT = [
  "Pokémon: 4",
  "4 N's Zorua JTG 97",
  "",
  "Trainer: 4",
  "4 Buddy-Buddy Poffin TEF 144",
  "",
  "Energy: 8",
  "8 Darkness Energy MEE 7",
  "",
  "Total Cards: 16",
].join("\n");

describe("serializeDecklist", () => {
  it("emits TCG Live export text with canonical section order", () => {
    expect(serializeDecklist(DECKLIST)).toBe(TEXT);
  });

  it("returns an empty string for an empty decklist", () => {
    expect(serializeDecklist({ sections: [] })).toBe("");
  });

  it("round-trips through parseDecklist", () => {
    expect(serializeDecklist(toDecklist(parseDecklist(TEXT)))).toBe(TEXT);
  });
});

describe("toDecklist", () => {
  it("drops parser diagnostics and preserves entries", () => {
    expect(toDecklist(parseDecklist(TEXT))).toEqual(DECKLIST);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter @pokedojo/logic test src/decklist/serialize.test.ts`
Expected: FAIL with "Cannot find module './serialize.js'".

- [ ] **Step 3: Implement `serializeDecklist` + `toDecklist`**

Create `packages/logic/src/decklist/serialize.ts`:

```ts
import type { Decklist, DecklistSection } from "@pokedojo/types";
import type { ParsedDecklist } from "./types.js";

const SECTION_ORDER: readonly ("Energy" | "Pokémon" | "Trainer")[] = [
  "Pokémon",
  "Trainer",
  "Energy",
];

/**
 * Convert a parsed decklist into the minimal stored structure, dropping the
 * parser's diagnostics (declaredCount, computedTotal, declaredTotal).
 */
export function toDecklist(parsed: ParsedDecklist): Decklist {
  return {
    sections: parsed.sections.map((section) => ({
      type: section.type,
      entries: [...section.entries],
    })),
  };
}

/**
 * Serialize a structured decklist into TCG Live export text: section headers
 * with computed counts, one "count name SET NUM" line per entry, a blank line
 * between sections, and a "Total Cards: N" footer. Sections are emitted in
 * canonical order (Pokémon, Trainer, Energy). Returns "" for an empty decklist.
 */
export function serializeDecklist(decklist: Decklist): string {
  const ordered = SECTION_ORDER.map((type) =>
    decklist.sections.find((section) => section.type === type),
  ).filter((section): section is DecklistSection => section !== undefined);

  const lines: string[] = [];
  let total = 0;
  for (const section of ordered) {
    const sectionTotal = section.entries.reduce((sum, entry) => sum + entry.count, 0);
    if (sectionTotal === 0) continue;
    total += sectionTotal;
    lines.push(`${section.type}: ${sectionTotal}`);
    for (const entry of section.entries) {
      lines.push(`${entry.count} ${entry.name} ${entry.ref.setCode} ${entry.ref.collectorNumber}`);
    }
    lines.push("");
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  if (total === 0) return "";
  lines.push(`Total Cards: ${total}`);
  return lines.join("\n");
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter @pokedojo/logic test src/decklist/serialize.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter @pokedojo/logic typecheck` — Expected: PASS.
Commit:

```bash
git add packages/logic/src/decklist/serialize.ts packages/logic/src/decklist/serialize.test.ts
git commit -m "feat(logic): add serializeDecklist and toDecklist"
```

---

## Task 3: `migrateDeckVersion`

**Files:**
- Create: `packages/logic/src/decklist/migration.ts`
- Create: `packages/logic/src/decklist/migration.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/logic/src/decklist/migration.test.ts`:

```ts
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { DeckVersionMigrationError, migrateDeckVersion } from "./migration.js";

const MODERN = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        type: "Pokémon",
        entries: [
          { count: 1, name: "Slowking", ref: { collectorNumber: 58, setCode: "SCR" } },
        ],
      },
    ],
  },
  id: "version-1",
};

describe("migrateDeckVersion", () => {
  it("passes a modern version through unchanged", async () => {
    const result = await Effect.runPromise(migrateDeckVersion(MODERN));
    expect(result).toEqual(MODERN);
  });

  it("migrates a legacy text-only version to a structured decklist", async () => {
    const result = await Effect.runPromise(
      migrateDeckVersion({
        changeNote: "legacy",
        createdAt: 1_700_000_000_000,
        deckId: "deck-1",
        decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
        id: "version-1",
      }),
    );
    expect(result).toEqual(MODERN);
  });

  it("fails when neither decklist nor decklistText is present", async () => {
    const result = await Effect.runPromise(
      Effect.either(migrateDeckVersion({ createdAt: 1, id: "version-1" })),
    );
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(DeckVersionMigrationError);
    }
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter @pokedojo/logic test src/decklist/migration.test.ts`
Expected: FAIL with "Cannot find module './migration.js'".

- [ ] **Step 3: Implement `migrateDeckVersion`**

Create `packages/logic/src/decklist/migration.ts`:

```ts
import type { DeckVersion } from "@pokedojo/types";

import { DeckVersionSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

import { parseDecklist } from "./parser.js";
import { toDecklist } from "./serialize.js";

const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema, {
  onExcessProperty: "ignore",
});

export class DeckVersionMigrationError extends Data.TaggedError(
  "DeckVersionMigrationError",
)<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- boundary narrowing from unknown object
    return value as Record<string, unknown>;
  }
  return null;
}

/**
 * Lazy migration for deck versions. Accepts either the current shape
 * ({ decklist }) or the legacy text-only shape ({ decklistText }); parses the
 * text into a structured decklist when structure is absent. Fails explicitly
 * when neither is present or the data is malformed.
 */
export function migrateDeckVersion(
  raw: unknown,
): Effect.Effect<DeckVersion, DeckVersionMigrationError> {
  return Effect.gen(function* () {
    const record = toRecord(raw);
    if (record === null) {
      return yield* Effect.fail(
        new DeckVersionMigrationError({ message: "Deck version is not an object." }),
      );
    }

    if (typeof record.decklist === "object" && record.decklist !== null) {
      return yield* decodeDeckVersion(record).pipe(
        Effect.mapError((cause) =>
          new DeckVersionMigrationError({ cause, message: "Failed to decode deck version." }),
        ),
      );
    }

    const text = typeof record.decklistText === "string" ? record.decklistText : null;
    if (text === null) {
      return yield* Effect.fail(
        new DeckVersionMigrationError({
          message: "Deck version has neither decklist nor decklistText.",
        }),
      );
    }

    const decklist = toDecklist(parseDecklist(text));
    return yield* decodeDeckVersion({ ...record, decklist }).pipe(
      Effect.mapError((cause) =>
        new DeckVersionMigrationError({
          cause,
          message: "Failed to decode migrated deck version.",
        }),
      ),
    );
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter @pokedojo/logic test src/decklist/migration.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter @pokedojo/logic typecheck` — Expected: PASS.
Commit:

```bash
git add packages/logic/src/decklist/migration.ts packages/logic/src/decklist/migration.test.ts
git commit -m "feat(logic): add lazy deck version migration"
```

---

## Task 4: Export the `decklist` module from logic

**Files:**
- Create: `packages/logic/src/decklist/index.ts`
- Modify: `packages/logic/src/index.ts`

- [ ] **Step 1: Create the barrel**

Create `packages/logic/src/decklist/index.ts`:

```ts
export { DeckVersionMigrationError, migrateDeckVersion } from "./migration.js";
export { parseDecklist } from "./parser.js";
export { serializeDecklist, toDecklist } from "./serialize.js";
export type {
  DecklistEntry,
  DecklistParseError,
  DecklistSection,
  DecklistSectionType,
  ParsedDecklist,
} from "./types.js";
```

- [ ] **Step 2: Add it to the logic root index**

In `packages/logic/src/index.ts`, add the decklist export (alphabetical, after `deck-audit`):

```ts
export * from "./deck-audit/index.js";
export * from "./decklist/index.js";
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @pokedojo/logic typecheck` — Expected: PASS. This verifies the star export doesn't collide with `card-registry`'s `CardReference` or any other root export.

- [ ] **Step 4: Commit**

```bash
git add packages/logic/src/decklist/index.ts packages/logic/src/index.ts
git commit -m "feat(logic): export decklist module from root"
```

---

## Task 5: Decode workshop versions via `migrateDeckVersion`

**Files:**
- Modify: `apps/web/app/lib/firebase-workspace-store.ts`
- Modify: `apps/web/tests/emulator/firebase-workspace-store.test.ts`

- [ ] **Step 1: Write the failing store tests**

In `apps/web/tests/emulator/firebase-workspace-store.test.ts`:
- Replace the two `saveDeckVersion` calls (lines 83–100) so both versions carry `decklist` instead of `decklistText`:

```ts
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "first",
        createdAt: 100,
        deckId: "d2",
        decklist: {
          sections: [
            {
              type: "Pokémon",
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: 1, setCode: "SSP" } },
              ],
            },
          ],
        },
        id: "d2-v1",
      }),
    );
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "second",
        createdAt: 200,
        deckId: "d2",
        decklist: {
          sections: [
            {
              type: "Pokémon",
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: 1, setCode: "SSP" } },
                { count: 1, name: "Slowking", ref: { collectorNumber: 2, setCode: "SSP" } },
              ],
            },
          ],
        },
        id: "d2-v2",
      }),
    );
```

- Add a new test that writes a legacy text-only version directly through Firestore and asserts the store migrates it on read. (`setDoc` and `doc` are already imported from `firebase/firestore`.) Append:

```ts
  it("migrates a legacy text-only version on read", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d3", 100)));
    await setDoc(doc(db, "workspaces", uid, "versions", "d3-v1"), {
      changeNote: "legacy",
      createdAt: 100,
      deckId: "d3",
      decklistText: "4 Slowpoke SSP 1",
      id: "d3-v1",
    });

    const version = await Effect.runPromise(store.getDeckVersion("d3-v1"));
    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value).toMatchObject({
        decklist: {
          sections: [
            {
              type: "Pokémon",
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: 1, setCode: "SSP" } },
              ],
            },
          ],
        },
        id: "d3-v1",
      });
    }
  });
```

> Note: this test requires the Firestore + Auth emulators. It is excluded from the default web test run (see `apps/web/vite.config.ts` `exclude`). Run it only via the `local-e2e` skill. It exists to prove the migration wiring at the store boundary and must at minimum typecheck.

- [ ] **Step 2: Run the tests to verify they fail (typecheck level)**

The emulator tests are excluded from `vitest run`, so verify at typecheck level first:

Run: `pnpm --filter web typecheck`
Expected: FAIL — the two `saveDeckVersion` calls still pass `decklistText`, which no longer exists on `DeckVersion`.

- [ ] **Step 3: Implement the store change**

In `apps/web/app/lib/firebase-workspace-store.ts`:
- Change the imports: replace `DeckVersionSchema` in the `@pokedojo/types` import with nothing extra, and add `migrateDeckVersion` to the `@pokedojo/logic` import:

```ts
import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import type { Firestore } from "firebase/firestore";

import { migrateDeckVersion, WorkspaceStoreError } from "@pokedojo/logic";
import { DeckSchema, GameSchema } from "@pokedojo/types";
import { Effect, Option, Schema } from "effect";
```

- Remove the `decodeDeckVersion` line (line 20):

```ts
const decodeDeck = Schema.decodeUnknown(DeckSchema, { onExcessProperty: "ignore" });
const decodeGame = Schema.decodeUnknown(GameSchema, { onExcessProperty: "ignore" });
```

- Replace the decode in `getDeckVersion` (lines 84–88):

```ts
        const decoded = yield* migrateDeckVersion(snap.data()).pipe(
          Effect.mapError((cause) =>
            fail("getDeckVersion: migrate/decode failed", cause),
          ),
        );
        return Option.some(decoded);
```

- Replace the decode in `listVersionsForDeck` (lines 159–167):

```ts
        const decoded = yield* Effect.all(
          snaps.docs.map((d) =>
            migrateDeckVersion(d.data()).pipe(
              Effect.mapError((cause) =>
                fail("listVersionsForDeck: migrate/decode failed", cause),
              ),
            ),
          ),
        );
```

- [ ] **Step 4: Run the emulator tests (local-e2e skill)**

Run the emulator test (requires the `local-e2e` skill's emulator setup):

```bash
pnpm --filter web exec vitest run tests/emulator/firebase-workspace-store.test.ts
```

Expected: PASS (all store tests + the new legacy-read migration test).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck` — Expected: PASS.
Commit:

```bash
git add apps/web/app/lib/firebase-workspace-store.ts apps/web/tests/emulator/firebase-workspace-store.test.ts
git commit -m "feat(web): migrate legacy deck versions on workshop store read"
```

---

## Task 6: Workshop saves/reads `decklist`

**Files:**
- Modify: `apps/web/app/features/workshop/actions.ts`
- Modify: `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`
- Modify: `packages/logic/src/workshop/in-memory-workspace-store.test.ts`

- [ ] **Step 1: Update the failing fixtures**

In `packages/logic/src/workshop/in-memory-workspace-store.test.ts`, replace `sampleVersion` (lines 31–37):

```ts
const sampleVersion: DeckVersion = {
  changeNote: "initial import",
  createdAt: 1_700_000_000_000,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        type: "Pokémon",
        entries: [
          { count: 1, name: "Slowking", ref: { collectorNumber: 58, setCode: "SCR" } },
        ],
      },
    ],
  },
  id: "version-1",
};
```

- [ ] **Step 2: Run the tests to verify they fail (typecheck level)**

vitest (esbuild) strips types without checking them, and the in-memory store round-trips the object as-is, so the runtime test still passes. The failure surfaces at typecheck:

Run: `pnpm --filter @pokedojo/logic typecheck`
Expected: FAIL — `sampleVersion` is annotated `DeckVersion` but has `decklistText`, which no longer exists on `DeckVersion` (excess property on a typed literal).

- [ ] **Step 3: Update `createDeckAction`**

In `apps/web/app/features/workshop/actions.ts`, change the empty initial version (line 38):

```ts
      yield* store.saveDeckVersion({
        changeNote: "initial empty deck",
        createdAt: now,
        deckId: id,
        decklist: { sections: [] },
        id: versionId,
      });
```

- [ ] **Step 4: Update the workshop deck-detail route**

In `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`:

- Add the decklist functions to the `@pokedojo/logic` imports (alongside the existing `WorkspaceStore` import on line 5):

```ts
import { parseDecklist, serializeDecklist, toDecklist, WorkspaceStore } from "@pokedojo/logic";
```

- Change line 61 (paste-box value) from:

```ts
    setFormDecklist(next.currentVersion?.decklistText ?? "");
```

to:

```ts
    setFormDecklist(next.currentVersion ? serializeDecklist(next.currentVersion.decklist) : "");
```

- Change `saveDeck`'s version write (lines 535–541) from:

```ts
      yield* store.saveDeckVersion({
        changeNote: "browser workshop save",
        createdAt: now,
        deckId: deck.id,
        decklistText,
        id: versionId,
      });
```

to:

```ts
      yield* store.saveDeckVersion({
        changeNote: "browser workshop save",
        createdAt: now,
        deckId: deck.id,
        decklist: toDecklist(parseDecklist(decklistText)),
        id: versionId,
      });
```

(`saveDeck`'s `decklistText` parameter stays — it is the textarea value being parsed.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm --filter @pokedojo/logic test src/workshop/in-memory-workspace-store.test.ts` — Expected: PASS.
Run: `pnpm --filter web typecheck` — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/app/features/workshop/actions.ts apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx packages/logic/src/workshop/in-memory-workspace-store.test.ts
git commit -m "feat(web): store structured decklist in workshop saves"
```

---

## Task 7: Reconcile the design spec with the final structure

**Files:**
- Modify: `docs/superpowers/specs/2026-09-08-deck-data-model-design.md`

- [ ] **Step 1: Update §6 (Module Exports)**

Replace the `packages/logic/src/decklist/types.ts` bullet in §6 with:

```md
- `packages/logic/src/decklist/types.ts`: UNCHANGED — parse types keep their
  diagnostics (`declaredCount` per section, `computedTotal`, `declaredTotal`)
  used by `parseDecklist`, deck-check, and deck-audit. The stored structure is
  schema-owned in `packages/types`; `toDecklist` (in `serialize.ts`) maps a
  `ParsedDecklist` to the stored `Decklist`, dropping diagnostics.
- Add `packages/logic/src/decklist/serialize.ts` (`serializeDecklist`,
  `toDecklist`), `migration.ts` (`migrateDeckVersion`), `index.ts`, and export
  `./decklist` from `packages/logic/src/index.ts`.
```

- [ ] **Step 2: Add `toDecklist` to the §8 file table**

In the §8 table, change the `packages/logic/src/decklist/types.ts` row to:

```md
| `packages/logic/src/decklist/serialize.ts` (new) + `types.ts` (unchanged) | `serializeDecklist` + `toDecklist`; parse types stay local |
```

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-09-08-deck-data-model-design.md
git commit -m "docs: reconcile deck data model spec with implementation details"
```

---

## Final Verification

- [ ] Run `pnpm --filter @pokedojo/types test` — PASS.
- [ ] Run `pnpm --filter @pokedojo/logic test src/decklist src/workshop` — PASS.
- [ ] Run `pnpm --filter web typecheck` — PASS.
- [ ] Run `pnpm typecheck` (full monorepo) — PASS.
- [ ] Run `pnpm lint` — PASS (the `toRecord` eslint-disable is the sanctioned boundary-narrowing pattern).

**Spec coverage:** structured type + `DeckVersion` change (Task 1), import/export/serialization (Task 2), lazy migration (Task 3), module exports (Task 4), store decode boundary (Task 5), workshop wiring (Task 6), spec reconciliation (Task 7). Deferred items (renderer, inline editor, deck-rules validation, media denormalization, name canonicalization) are intentionally absent.