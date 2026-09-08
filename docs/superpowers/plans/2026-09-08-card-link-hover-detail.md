# Card Link, Hover Preview & Card Detail — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship inline `CardLink` components with a11y hover previews (`CardPreview` + `HoverCard`) and a new card detail page, backed by new `CardSearch.getByRef`/`getByRefs` reads.

**Architecture:** Card identity is `CardReference { setCode, collectorNumber }`. The detail page is a top-level SSR route `/cards/:setCode/:collectorNumber`; a loader-only resource route `/cards/:setCode/:collectorNumber.json` serves single-card JSON for lazy hover fetches. `CardLink` (in `apps/web`, route-aware) composes `packages/ui` primitives (`HoverCard`, `CardPreview`, `Image`, `CardFaceBody`). `CardFace` is refactored to compose `Image` + the extracted `CardFaceBody`. The hover preview renders the full card as real text with a decorative image; a module-level cache + lazy `useCardFace` hook prevent refetch.

**Tech Stack:** Effect 3.21.2 + `@effect/schema` (already catalog-pinned), `react-aria-components` 1.17 (Tooltip/TooltipTrigger/Focusable), React Router v8 (Link, loader, resource route, `createRoutesStub`), Tailwind 3.4 semantic tokens, vitest, Storybook.

---

## File Structure

| File | Responsibility |
|---|---|
| `packages/types/src/card-face.ts` | `CardFaceSchema` for decoding card JSON across the HTTP boundary |
| `packages/types/src/card-face.test.ts` | Schema decode tests |
| `packages/db/src/queries/card-search.ts` | `CardSearch` interface: add `getByRef`, `getByRefs` |
| `packages/db/src/queries/card-search-firestore.ts` | Firestore impl of `getByRef`/`getByRefs` (padding resolution → docId → `docToResult`) |
| `packages/db/src/queries/card-search-firestore.test.ts` | Extend `buildMockDb` to be collection-aware; add `getByRef`/`getByRefs` tests |
| `packages/ui/src/components/Image.tsx` | Image primitive: skeleton while loading, error fallback, decorative alt support |
| `packages/ui/src/components/CardFaceBody.tsx` | Text-only card body extracted from `CardFace` |
| `packages/ui/src/components/CardFace.tsx` | Refactor to compose `Image` + `CardFaceBody` |
| `packages/ui/src/components/CardPreview.tsx` | Hover content: compact image on top + `CardFaceBody`; skeleton/error/retry states |
| `packages/ui/src/components/HoverCard.tsx` | RAC compound (`Trigger`/`Content`) hover/focus popover |
| `packages/ui/src/__tests__/image.test.tsx`, `card-preview.test.tsx`, `hover-card.test.tsx`, `card-face.test.tsx` (updated) | UI component tests |
| `packages/ui/src/components/*.stories.tsx` | Storybook stories for `Image`, `CardPreview`, `HoverCard` |
| `packages/ui/src/index.ts` | Export new primitives |
| `apps/web/app/features/card-detail/card-cache.ts` | Module-level card face cache keyed by ref |
| `apps/web/app/features/card-detail/useCardFace.ts` | Hook: cache hit → instant; miss → fetch resource route |
| `apps/web/app/features/card-detail/CardLink.tsx` | Route-aware `<Link>` with hover preview |
| `apps/web/app/features/card-detail/index.ts` | Barrel export |
| `apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts` | Resource route → `CardFace` JSON |
| `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx` | Detail page (loader + meta + error boundary + page) |
| co-located `*.test.ts(x)` in `apps/web/app/features/card-detail/` and `apps/web/app/routes/` | Feature tests |

---

## Task 1: `CardFaceSchema` in `packages/types`

**Files:**
- Create: `packages/types/src/card-face.ts`
- Create: `packages/types/src/card-face.test.ts`
- Modify: `packages/types/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/types/src/card-face.test.ts`:

```ts
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { CardFaceSchema } from "./card-face.js";

const decode = (u: unknown) =>
  Schema.decodeUnknownSync(CardFaceSchema, { onExcessProperty: "ignore" })(u);

const FIXTURE = {
  abilities: [{ effect: "Once during your turn", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

describe("CardFaceSchema", () => {
  it("decodes a full card face", () => {
    const card = decode(FIXTURE);
    expect(card.name).toBe("Charizard ex");
    expect(card.hp).toBe(330);
    expect(card.abilities?.[0]?.name).toBe("Infernal Reign");
    expect(card.types).toEqual(["Fire"]);
    expect(card.weaknesses?.[0]).toMatchObject({ type: "Lightning", value: "×2" });
  });

  it("decodes null collections and scalar fields", () => {
    const card = decode({ ...FIXTURE, abilities: null, attacks: null, types: null, hp: null });
    expect(card.abilities).toBeNull();
    expect(card.types).toBeNull();
    expect(card.hp).toBeNull();
  });

  it("ignores excess fields from the wire format", () => {
    const card = decode({ ...FIXTURE, category: "Pokemon", docId: "SSP-076", searchTokens: ["charizard"] });
    expect(card.name).toBe("Charizard ex");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/types test src/card-face.test.ts`
Expected: FAIL with "Cannot find module './card-face.js'".

- [ ] **Step 3: Implement the schema**

Create `packages/types/src/card-face.ts`:

```ts
import { Schema } from "effect";

/**
 * The display-oriented card face, identical to the CardSearchResult shape minus
 * query-only fields. Used to decode card JSON across the HTTP boundary (e.g.
 * the card detail resource route) into a typed value.
 */
const CardFaceAbilitySchema = Schema.Struct({
  effect: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
});

const CardFaceAttackSchema = Schema.Struct({
  cost: Schema.optional(Schema.Array(Schema.String)),
  damage: Schema.optional(Schema.String),
  effect: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
});

const CardFaceStatSchema = Schema.Struct({
  type: Schema.optional(Schema.String),
  value: Schema.optional(Schema.String),
});

export const CardFaceSchema = Schema.Struct({
  abilities: Schema.NullOr(Schema.Array(CardFaceAbilitySchema)),
  attacks: Schema.NullOr(Schema.Array(CardFaceAttackSchema)),
  effect: Schema.NullOr(Schema.String),
  energyType: Schema.NullOr(Schema.String),
  evolveFrom: Schema.NullOr(Schema.String),
  hp: Schema.NullOr(Schema.Number),
  image: Schema.NullOr(Schema.String),
  localId: Schema.NullOr(Schema.String),
  name: Schema.String,
  rarity: Schema.NullOr(Schema.String),
  regulationMark: Schema.NullOr(Schema.String),
  resistances: Schema.NullOr(Schema.Array(CardFaceStatSchema)),
  retreat: Schema.NullOr(Schema.Number),
  setId: Schema.NullOr(Schema.String),
  setName: Schema.String,
  stage: Schema.NullOr(Schema.String),
  subtypes: Schema.NullOr(Schema.Array(Schema.String)),
  suffix: Schema.NullOr(Schema.String),
  trainerType: Schema.NullOr(Schema.String),
  types: Schema.NullOr(Schema.Array(Schema.String)),
  weaknesses: Schema.NullOr(Schema.Array(CardFaceStatSchema)),
});

export type CardFace = Schema.Schema.Type<typeof CardFaceSchema>;
```

Export from `packages/types/src/index.ts` — add after the `Card` block (line 106):

```ts
export { CardFaceSchema } from "./card-face.js";
export type { CardFace } from "./card-face.js";
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter @pokedojo/types test src/card-face.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter @pokedojo/types typecheck` — Expected: PASS.
Commit:

```bash
git add packages/types/src/card-face.ts packages/types/src/card-face.test.ts packages/types/src/index.ts
git commit -m "feat(types): add CardFace schema for card wire decoding"
```

---

## Task 2: `CardSearch.getByRef` + `getByRefs`

**Files:**
- Modify: `packages/db/src/queries/card-search.ts`
- Modify: `packages/db/src/queries/card-search-firestore.test.ts` (failing tests first)
- Modify: `packages/db/src/queries/card-search-firestore.ts`

- [ ] **Step 1: Add the interface methods**

In `packages/db/src/queries/card-search.ts`, add to the imports:

```ts
import type { CardReference } from "@pokedojo/logic";
```

Add to the `CardSearch` interface, after `getByDocId`:

```ts
  /**
   * Look up a single card by its structured reference (set code + collector
   * number). Resolves the set's padding width to build the doc ID. Returns
   * null when no card matches.
   */
  readonly getByRef: (
    ref: CardReference,
  ) => Effect.Effect<CardSearchResult | null, CardSearchQueryError>;

  /**
   * Batch lookup of cards by reference. Resolves each set's padding width and
   * reads docs in parallel, skipping refs whose card does not exist. Used for
   * bulk prefetch (e.g. decklist pages).
   */
  readonly getByRefs: (
    refs: readonly CardReference[],
  ) => Effect.Effect<CardSearchResult[], CardSearchQueryError>;
```

- [ ] **Step 2: Write the failing tests**

In `packages/db/src/queries/card-search-firestore.test.ts`, replace the `buildMockDb` helper (lines 11–48) with a collection-aware version (backwards compatible — existing call sites pass 2 args):

```ts
function buildMockDb(
  queryResults: Record<string, unknown>[],
  docLookup?: Record<string, null | Record<string, unknown>>,
  setsDocLookup?: Record<string, null | Record<string, unknown>>,
) {
  const mockLimit = vi.fn().mockReturnThis();
  const mockGet = vi.fn().mockResolvedValue({
    docs: queryResults.map((data, i) => ({
      data: () => data,
      id: (data as any).docId ?? `doc-${i}`,
    })),
  });

  const mockDoc = vi.fn().mockImplementation((docId: string) => {
    const data = docLookup?.[docId] ?? null;
    return {
      get: vi.fn().mockResolvedValue({
        data: () => data ?? undefined,
        exists: data !== null,
        id: docId,
      }),
    };
  });

  const mockSetDoc = vi.fn().mockImplementation((setCode: string) => {
    const data = setsDocLookup?.[setCode] ?? null;
    return {
      get: vi.fn().mockResolvedValue({
        data: () => data ?? undefined,
        exists: data !== null,
        id: setCode,
      }),
    };
  });

  const mockCollection = vi.fn().mockImplementation((name: string) => {
    if (name === "sets") {
      return { doc: mockSetDoc };
    }
    return {
      doc: mockDoc,
      get: mockGet,
      limit: mockLimit,
      where: vi.fn().mockReturnValue({
        get: mockGet,
        limit: vi.fn().mockReturnValue({ get: mockGet }),
        where: vi.fn().mockReturnValue({
          get: mockGet,
          limit: vi.fn().mockReturnValue({ get: mockGet }),
        }),
      }),
    };
  });

  return {
    collection: mockCollection,
  } as unknown as FirebaseFirestore.Firestore;
}
```

Add two new `describe` blocks at the end of the top-level `describe("card-search-firestore", ...)`:

```ts
  describe("getByRef", () => {
    it("resolves padding width from the set doc and returns the card face", async () => {
      const db = buildMockDb(
        [],
        { "SSP-076": CHARIZARD_EX },
        { SSP: { liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3 } },
      );
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: 76, setCode: "SSP" }));

      expect(result).not.toBeNull();
      expect(result?.docId).toBe("SSP-076");
      expect(result).toMatchObject({ name: "Charizard ex", regulationMark: "H" });
    });

    it("returns null when the card does not exist", async () => {
      const db = buildMockDb([], {}, { SSP: { liveCode: "SSP", paddingWidth: 3 } });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: 76, setCode: "SSP" }));

      expect(result).toBeNull();
    });

    it("defaults padding width to 3 when the set doc is missing", async () => {
      const db = buildMockDb([], { "SSP-123": CHARIZARD_EX });
      const search = makeCardSearch(db);

      const result = await Effect.runPromise(search.getByRef({ collectorNumber: 123, setCode: "SSP" }));

      expect(result?.docId).toBe("SSP-123");
    });
  });

  describe("getByRefs", () => {
    it("resolves multiple refs and returns found faces", async () => {
      const db = buildMockDb(
        [],
        { "SSP-076": CHARIZARD_EX, "TWM-167": LEGACY_ENERGY },
        { SSP: { paddingWidth: 3 }, TWM: { paddingWidth: 3 } },
      );
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(
        search.getByRefs([
          { collectorNumber: 76, setCode: "SSP" },
          { collectorNumber: 167, setCode: "TWM" },
        ]),
      );

      expect(results).toHaveLength(2);
      expect(results.map((r) => r.docId).sort()).toEqual(["SSP-076", "TWM-167"]);
    });

    it("skips refs whose cards are missing", async () => {
      const db = buildMockDb([], { "SSP-076": CHARIZARD_EX }, { SSP: { paddingWidth: 3 } });
      const search = makeCardSearch(db);

      const results = await Effect.runPromise(
        search.getByRefs([
          { collectorNumber: 76, setCode: "SSP" },
          { collectorNumber: 999, setCode: "SSP" },
        ]),
      );

      expect(results).toHaveLength(1);
      expect(results[0]?.docId).toBe("SSP-076");
    });
  });
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm --filter @pokedojo/db test src/queries/card-search-firestore.test.ts`
Expected: FAIL — the new tests throw "search.getByRef is not a function".

- [ ] **Step 4: Implement `getByRef`/`getByRefs`**

In `packages/db/src/queries/card-search-firestore.ts`:

Update the logic import to include `DEFAULT_PADDING_WIDTH` and `padLocalId`:

```ts
import { DEFAULT_PADDING_WIDTH, normalizeRegMark, padLocalId, regMarkFloor } from "@pokedojo/logic";
```

Add a sets collection constant next to `CARDS_COLLECTION`:

```ts
const SETS_COLLECTION = "sets";
```

Add a doc-id helper at the bottom of the file (near `docToResult`):

```ts
function cardDocId(setCode: string, collectorNumber: number, paddingWidth: number): string {
  return `${setCode}-${padLocalId(String(collectorNumber), paddingWidth)}`;
}
```

Add both methods to the object returned by `makeCardSearch` (place after `getByDocId`):

```ts
    getByRef: (ref) =>
      Effect.gen(function* () {
        const setDoc = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardSearch.getByRef.setLookup", err),
          try: () => db.collection(SETS_COLLECTION).doc(ref.setCode).get(),
        });
        const setData = setDoc.exists ? setDoc.data() : undefined;
        const paddingWidth =
          setData !== undefined && typeof setData.paddingWidth === "number"
            ? setData.paddingWidth
            : DEFAULT_PADDING_WIDTH;

        const docId = cardDocId(ref.setCode, ref.collectorNumber, paddingWidth);
        const cardSnap = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardSearch.getByRef.cardLookup", err),
          try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
        });

        if (!cardSnap.exists) return null;
        return docToResult(cardSnap.id, cardSnap.data() ?? {});
      }).pipe(
        Effect.withSpan("db.cardSearch.getByRef", {
          attributes: {
            "db.cardSearch.collectorNumber": ref.collectorNumber,
            "db.cardSearch.setCode": ref.setCode,
          },
        }),
      ),

    getByRefs: (refs) =>
      Effect.gen(function* () {
        const uniqueSetCodes = Array.from(new Set(refs.map((r) => r.setCode)));
        const setSnaps = yield* Effect.all(
          uniqueSetCodes.map((setCode) =>
            Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.setLookup", err),
              try: () => db.collection(SETS_COLLECTION).doc(setCode).get(),
            }).pipe(Effect.map((snap) => ({ setCode, snap }))),
          ),
        );

        const paddingBySet = new Map<string, number>();
        for (const { setCode, snap } of setSnaps) {
          const data = snap.exists ? snap.data() : undefined;
          paddingBySet.set(
            setCode,
            data !== undefined && typeof data.paddingWidth === "number"
              ? data.paddingWidth
              : DEFAULT_PADDING_WIDTH,
          );
        }

        const cardSnaps = yield* Effect.all(
          refs.map((ref) => {
            const docId = cardDocId(
              ref.setCode,
              ref.collectorNumber,
              paddingBySet.get(ref.setCode) ?? DEFAULT_PADDING_WIDTH,
            );
            return Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.cardLookup", err),
              try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
            });
          }),
        );

        const results: CardSearchResult[] = [];
        for (const snap of cardSnaps) {
          if (snap.exists) {
            results.push(docToResult(snap.id, snap.data() ?? {}));
          }
        }
        return results;
      }).pipe(Effect.withSpan("db.cardSearch.getByRefs")),
```

Note: `makeCardSearch` is annotated `: CardSearch`, so the object literal is contextually typed — the new methods' params/returns must match the interface, which TS verifies.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm --filter @pokedojo/db test src/queries/card-search-firestore.test.ts`
Expected: PASS (existing + 5 new tests).

- [ ] **Step 6: Typecheck + commit**

Run: `pnpm --filter @pokedojo/db typecheck` — Expected: PASS.
Commit:

```bash
git add packages/db/src/queries/card-search.ts packages/db/src/queries/card-search-firestore.ts packages/db/src/queries/card-search-firestore.test.ts
git commit -m "feat(db): add getByRef and getByRefs to CardSearch"
```

---

## Task 3: `Image` primitive

**Files:**
- Create: `packages/ui/src/__tests__/image.test.tsx`
- Create: `packages/ui/src/components/Image.tsx`
- Create: `packages/ui/src/components/Image.stories.tsx`
- Modify: `packages/ui/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/ui/src/__tests__/image.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Image } from "../components/Image";

describe("Image", () => {
  it("shows a skeleton and keeps the image invisible while loading", () => {
    render(<Image alt="Charizard ex" className="h-56 w-40" src="/card.png" />);

    expect(screen.getByTestId("image-skeleton")).toBeInTheDocument();
    expect(screen.getByAltText("Charizard ex")).toHaveClass("invisible");
  });

  it("reveals the image once it loads", () => {
    render(<Image alt="Charizard ex" src="/card.png" />);

    fireEvent.load(screen.getByAltText("Charizard ex"));

    expect(screen.queryByTestId("image-skeleton")).not.toBeInTheDocument();
    expect(screen.getByAltText("Charizard ex")).not.toHaveClass("invisible");
  });

  it("shows the error fallback when the image fails to load", () => {
    render(<Image alt="Charizard ex" src="/broken.png" />);

    fireEvent.error(screen.getByAltText("Charizard ex"));

    expect(screen.getByAltText("Charizard ex")).toHaveClass("invisible");
    expect(screen.getByTestId("image-fallback")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/ui test src/__tests__/image.test.tsx`
Expected: FAIL with "Cannot find module '../components/Image'".

- [ ] **Step 3: Implement `Image`**

Create `packages/ui/src/components/Image.tsx`:

```tsx
import { ImageIcon } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";
import { Skeleton } from "./Skeleton";

export interface ImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "onError" | "onLoad"> {}

type ImageStatus = "error" | "loaded" | "loading";

/**
 * Card image with a loading skeleton and a broken-image fallback. The wrapping
 * span owns layout dimensions (pass a fixed size via className); the img fills
 * it and stays invisible until loaded. Callers pass `alt` — use `""` for
 * decorative images where adjacent text already carries the semantics.
 */
export function Image({ alt, className, src, ...props }: ImageProps) {
  const [status, setStatus] = React.useState<ImageStatus>(src ? "loading" : "error");

  React.useEffect(() => {
    setStatus(src ? "loading" : "error");
  }, [src]);

  return (
    <span className={cn("relative block", className)}>
      {status === "loading" ? (
        <Skeleton aria-hidden="true" className="absolute inset-0" data-testid="image-skeleton" />
      ) : null}
      {status === "error" ? (
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-surface-sunken text-content-subtle"
          data-testid="image-fallback"
        >
          <ImageIcon className="h-6 w-6" />
        </span>
      ) : null}
      <img
        alt={alt}
        className={cn("h-full w-full object-contain", status === "loaded" ? "visible" : "invisible")}
        onError={() => setStatus("error")}
        onLoad={() => setStatus("loaded")}
        src={src}
        {...props}
      />
    </span>
  );
}
```

- [ ] **Step 4: Add the Storybook story**

Create `packages/ui/src/components/Image.stories.tsx`:

```tsx
import type { Meta, StoryObj } from "@storybook/react";

import { Image } from "./Image";

const meta: Meta<typeof Image> = {
  component: Image,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Image",
};

export default meta;
type Story = StoryObj<typeof Image>;

export const CardImage: Story = {
  args: {
    alt: "Charizard ex",
    className: "h-56 w-40 rounded-lg border border-border",
    src: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  },
};

export const Decorative: Story = {
  args: { alt: "", className: "h-56 w-40", src: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp" },
};
```

- [ ] **Step 5: Export + run tests + typecheck + commit**

Add to `packages/ui/src/index.ts` (alphabetical, between `HoverCard` and `Input`):

```ts
export * from "./components/Image";
```

Run: `pnpm --filter @pokedojo/ui test src/__tests__/image.test.tsx` — Expected: PASS (3 tests).
Run: `pnpm --filter @pokedojo/ui typecheck` — Expected: PASS.
Commit:

```bash
git add packages/ui/src/components/Image.tsx packages/ui/src/components/Image.stories.tsx packages/ui/src/__tests__/image.test.tsx packages/ui/src/index.ts
git commit -m "feat(ui): add Image primitive with loading skeleton and error fallback"
```

---

## Task 4: Extract `CardFaceBody` + refactor `CardFace`

**Files:**
- Create: `packages/ui/src/components/CardFaceBody.tsx`
- Modify: `packages/ui/src/components/CardFace.tsx`
- Modify: `packages/ui/src/__tests__/card-face.test.tsx`
- Modify: `packages/ui/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/ui/src/__tests__/card-face-body.test.tsx`:

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CardFaceBody } from "../components/CardFaceBody";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: null,
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

describe("CardFaceBody", () => {
  it("renders the full card text without an image", () => {
    render(<CardFaceBody card={CHARIZARD} />);

    expect(screen.getByText("Charizard ex")).toBeInTheDocument();
    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByText("Burning Dark")).toBeInTheDocument();
    expect(screen.getByText(/Retreat 2/)).toBeInTheDocument();
    expect(screen.getByText(/Surging Sparks/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/ui test src/__tests__/card-face-body.test.tsx`
Expected: FAIL with "Cannot find module '../components/CardFaceBody'".

- [ ] **Step 3: Extract `CardFaceBody` and refactor `CardFace`**

Create `packages/ui/src/components/CardFaceBody.tsx` (the text-only column lifted verbatim from `CardFace`):

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { Badge } from "./Badge";
import { H3, Subtle } from "./Typography";

export interface CardFaceBodyProps extends React.HTMLAttributes<HTMLDivElement> {
  card: CardFaceData;
}

/**
 * The text-only portion of a card face (name, HP, types, abilities, attacks,
 * effects, weakness/resistance/retreat, set footer). Shared by CardFace and
 * CardPreview so both stay in sync. Pair with a decorative card image.
 */
export function CardFaceBody({ card, className, ...props }: CardFaceBodyProps) {
  return (
    <div className={cn("min-w-0 flex-1 space-y-2", className)} {...props}>
      <div className="flex flex-wrap items-center gap-2">
        <H3 className="border-0 pb-0 text-xl">{card.name}</H3>
        {card.suffix ? <Badge variant="brand">{card.suffix}</Badge> : null}
      </div>

      {card.hp !== null || (card.types?.length ?? 0) > 0 || card.stage !== null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-content-secondary">
          {card.hp !== null ? <span>HP {card.hp}</span> : null}
          {card.types?.map((t) => (
            <Badge key={t} variant="secondary">{t}</Badge>
          ))}
          {card.stage ? <span>{card.stage}</span> : null}
        </div>
      ) : null}

      {card.abilities?.map((a, i) => (
        <div className="text-sm" key={`${a.name}-${i}`}>
          <span className="font-semibold text-content-primary">{a.name}</span>
          {a.effect ? <span className="text-content-secondary"> — {a.effect}</span> : null}
        </div>
      ))}

      {card.attacks?.map((a, i) => (
        <div className="text-sm" key={`${a.name}-${i}`}>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-content-primary">{a.name}</span>
            {a.damage ? <Badge variant="outline">{a.damage}</Badge> : null}
          </div>
          {a.cost && a.cost.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {a.cost.map((c, j) => (
                <Badge key={`${c}-${j}`} variant="secondary">{c}</Badge>
              ))}
            </div>
          ) : null}
          {a.effect ? <p className="mt-1 text-content-secondary">{a.effect}</p> : null}
        </div>
      ))}

      {card.effect ? <p className="text-sm text-content-secondary">{card.effect}</p> : null}
      <div className="flex flex-wrap gap-2">
        {card.trainerType ? <Badge variant="secondary">{card.trainerType}</Badge> : null}
        {card.energyType ? <Badge variant="secondary">{card.energyType}</Badge> : null}
      </div>

      {card.weaknesses?.length || card.resistances?.length || card.retreat !== null ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-content-secondary">
          {card.weaknesses?.map((w, i) => (
            <span key={`weakness-${i}`}>Weakness {w.type} {w.value}</span>
          ))}
          {card.resistances?.map((r, i) => (
            <span key={`resistance-${i}`}>Resistance {r.type} {r.value}</span>
          ))}
          {card.retreat !== null ? <span>Retreat {card.retreat}</span> : null}
        </div>
      ) : null}

      <Subtle className="pt-1">
        {card.setName}
        {card.localId ? ` · ${card.localId}` : ""}
        {card.rarity ? ` · ${card.rarity}` : ""}
        {card.regulationMark ? ` · ${card.regulationMark}` : ""}
      </Subtle>
    </div>
  );
}
```

Replace `packages/ui/src/components/CardFace.tsx` entirely:

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { CardFaceBody } from "./CardFaceBody";
import { Image } from "./Image";
import { Skeleton } from "./Skeleton";

export interface CardFaceProps extends React.HTMLAttributes<HTMLElement> {
  card: CardFaceData;
}

/**
 * A card rendered like a physical card: scanned image first, then the full
 * structured face (name, HP, types, stage, rule box, abilities, attacks,
 * weakness/resistance, retreat, and set/collector/rarity/regulation info).
 * The image is decorative (`alt=""`) because the text duplicates its content.
 */
export function CardFace({ card, className, ...props }: CardFaceProps) {
  return (
    <article className={cn("flex gap-4", className)} {...props}>
      <div className="shrink-0">
        {card.image ? (
          <Image
            alt=""
            className="h-56 w-40 rounded-lg border border-border"
            loading="lazy"
            src={card.image}
          />
        ) : (
          <Skeleton className="h-56 w-40 rounded-lg" data-testid="card-face-placeholder" />
        )}
      </div>

      <CardFaceBody card={card} />
    </article>
  );
}
```

- [ ] **Step 4: Update the existing `card-face.test.tsx` image assertions**

The image is now decorative (`alt=""`). Update the first test in `packages/ui/src/__tests__/card-face.test.tsx`:

```tsx
  it("renders the scanned image as decorative alongside the text", () => {
    render(<CardFace card={CHARIZARD} />);

    const img = screen.getByAltText("");
    expect(img).toHaveAttribute("src", "https://assets.tcgdex.net/en/sv/sv08/076");
  });
```

The "renders a placeholder when there is no scanned image" test stays unchanged (CardFace still renders `data-testid="card-face-placeholder"` when `card.image` is null).

- [ ] **Step 5: Export + run tests + typecheck + commit**

Add to `packages/ui/src/index.ts` (after `CardFace`, before `CardPreview`):

```ts
export * from "./components/CardFaceBody";
```

Run: `pnpm --filter @pokedojo/ui test src/__tests__/card-face-body.test.tsx src/__tests__/card-face.test.tsx` — Expected: PASS.
Run: `pnpm --filter @pokedojo/ui typecheck` — Expected: PASS.
Commit:

```bash
git add packages/ui/src/components/CardFaceBody.tsx packages/ui/src/components/CardFace.tsx packages/ui/src/__tests__/card-face-body.test.tsx packages/ui/src/__tests__/card-face.test.tsx packages/ui/src/index.ts
git commit -m "refactor(ui): extract CardFaceBody shared by CardFace and CardPreview"
```

---

## Task 5: `CardPreview`

**Files:**
- Create: `packages/ui/src/__tests__/card-preview.test.tsx`
- Create: `packages/ui/src/components/CardPreview.tsx`
- Create: `packages/ui/src/components/CardPreview.stories.tsx`
- Modify: `packages/ui/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/ui/src/__tests__/card-preview.test.tsx`:

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CardPreview } from "../components/CardPreview";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

describe("CardPreview", () => {
  it("renders the full card text with a decorative image", () => {
    render(<CardPreview card={CHARIZARD} status="success" />);

    expect(screen.getByText("Charizard ex")).toBeInTheDocument();
    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByText("Burning Dark")).toBeInTheDocument();
    expect(screen.getByAltText("")).toBeInTheDocument();
  });

  it("renders a skeleton while loading", () => {
    render(<CardPreview card={null} status="loading" />);

    expect(screen.getByTestId("card-preview-skeleton")).toBeInTheDocument();
  });

  it("renders an error with a retry action", () => {
    const onRetry = vi.fn();
    render(<CardPreview card={null} onRetry={onRetry} status="error" />);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(onRetry).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/ui test src/__tests__/card-preview.test.tsx`
Expected: FAIL with "Cannot find module '../components/CardPreview'".

- [ ] **Step 3: Implement `CardPreview`**

Create `packages/ui/src/components/CardPreview.tsx`:

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { Button } from "./Button";
import { CardFaceBody } from "./CardFaceBody";
import { Image } from "./Image";
import { Skeleton } from "./Skeleton";

export type CardPreviewStatus = "error" | "idle" | "loading" | "success";

export interface CardPreviewProps extends React.HTMLAttributes<HTMLDivElement> {
  card: CardFaceData | null;
  onRetry?: () => void;
  status: CardPreviewStatus;
}

/**
 * Compact card preview for hover popovers: a small decorative image on top and
 * the full card text below (reuses CardFaceBody). Renders a skeleton while
 * loading and an inline error with a retry action on failure.
 */
export function CardPreview({ card, className, onRetry, status, ...props }: CardPreviewProps) {
  if (card !== null) {
    return (
      <div className={cn("flex flex-col gap-3", className)} {...props}>
        {card.image ? (
          <Image
            alt=""
            className="h-40 w-28 self-start rounded-lg border border-border"
            loading="lazy"
            src={card.image}
          />
        ) : null}
        <CardFaceBody card={card} />
      </div>
    );
  }

  if (status === "idle" || status === "loading") {
    return (
      <div className={cn("space-y-3", className)} {...props}>
        <Skeleton className="h-40 w-28 rounded-lg" data-testid="card-preview-skeleton" />
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-4 w-full rounded" />
        <Skeleton className="h-4 w-full rounded" />
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)} {...props}>
      <p className="text-sm text-content-secondary">Couldn&apos;t load this card.</p>
      {onRetry ? (
        <Button onClick={onRetry} size="sm" variant="outline">
          Retry
        </Button>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: Add the Storybook story**

Create `packages/ui/src/components/CardPreview.stories.tsx`:

```tsx
import type { CardFace as CardFaceData } from "@pokedojo/logic";

import type { Meta, StoryObj } from "@storybook/react";

import { CardPreview } from "./CardPreview";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

const meta: Meta<typeof CardPreview> = {
  component: CardPreview,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Molecules/CardPreview",
};

export default meta;
type Story = StoryObj<typeof CardPreview>;

export const Resolved: Story = { args: { card: CHARIZARD, status: "success" } };
export const Loading: Story = { args: { card: null, status: "loading" } };
export const Error: Story = { args: { card: null, status: "error" } };
```

- [ ] **Step 5: Export + run tests + typecheck + commit**

Add to `packages/ui/src/index.ts` (after `CardFaceBody`, before `Checkbox`):

```ts
export * from "./components/CardPreview";
```

Run: `pnpm --filter @pokedojo/ui test src/__tests__/card-preview.test.tsx` — Expected: PASS (3 tests).
Run: `pnpm --filter @pokedojo/ui typecheck` — Expected: PASS.
Commit:

```bash
git add packages/ui/src/components/CardPreview.tsx packages/ui/src/components/CardPreview.stories.tsx packages/ui/src/__tests__/card-preview.test.tsx packages/ui/src/index.ts
git commit -m "feat(ui): add CardPreview hover content with pending and error states"
```

---

## Task 6: `HoverCard`

**Files:**
- Create: `packages/ui/src/__tests__/hover-card.test.tsx`
- Create: `packages/ui/src/components/HoverCard.tsx`
- Create: `packages/ui/src/components/HoverCard.stories.tsx`
- Modify: `packages/ui/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/ui/src/__tests__/hover-card.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { HoverCard } from "../components/HoverCard";

function renderHoverCard() {
  render(
    <HoverCard closeDelay={0} delay={0}>
      <HoverCard.Trigger>
        <button type="button">Trigger</button>
      </HoverCard.Trigger>
      <HoverCard.Content>Card preview content</HoverCard.Content>
    </HoverCard>,
  );
}

describe("HoverCard", () => {
  it("opens on hover and closes on mouse leave", async () => {
    const user = userEvent.setup();
    renderHoverCard();

    const trigger = screen.getByRole("button", { name: "Trigger" });
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();

    await user.hover(trigger);
    expect(await screen.findByText("Card preview content")).toBeInTheDocument();

    await user.unhover(trigger);
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();
  });

  it("opens on keyboard focus", async () => {
    renderHoverCard();

    fireEvent.focus(screen.getByRole("button", { name: "Trigger" }));
    expect(await screen.findByText("Card preview content")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter @pokedojo/ui test src/__tests__/hover-card.test.tsx`
Expected: FAIL with "Cannot find module '../components/HoverCard'".

- [ ] **Step 3: Implement `HoverCard`**

Create `packages/ui/src/components/HoverCard.tsx`:

```tsx
import React from "react";
import { Focusable, Tooltip, TooltipTrigger } from "react-aria-components";

import { cn } from "../lib/utils";

export interface HoverCardProps {
  children: React.ReactNode;
  closeDelay?: number;
  delay?: number;
}

/**
 * Accessible hover/focus popover built on react-aria-components Tooltip.
 * Opens on mouse hover AND keyboard focus; dismisses on Esc / mouse leave.
 * Compound usage:
 *   <HoverCard>
 *     <HoverCard.Trigger><a href="...">…</a></HoverCard.Trigger>
 *     <HoverCard.Content>…</HoverCard.Content>
 *   </HoverCard>
 * The trigger child must be a single focusable element that forwards its ref.
 */
export function HoverCard({ children, closeDelay = 150, delay = 200 }: HoverCardProps) {
  return (
    <TooltipTrigger closeDelay={closeDelay} delay={delay}>
      {children}
    </TooltipTrigger>
  );
}

export interface HoverCardTriggerProps {
  children: React.ReactElement;
}

export function HoverCardTrigger({ children }: HoverCardTriggerProps) {
  return <Focusable>{children}</Focusable>;
}

export interface HoverCardContentProps {
  children: React.ReactNode;
  className?: string;
  containerPadding?: number;
  offset?: number;
  placement?: "bottom" | "left" | "right" | "top";
}

export function HoverCardContent({
  children,
  className,
  containerPadding = 16,
  offset = 8,
  placement = "bottom",
}: HoverCardContentProps) {
  return (
    <Tooltip
      className={cn(
        "max-h-[70vh] max-w-xs overflow-y-auto rounded-xl border border-border bg-surface-raised p-3 shadow-lg outline-none",
        className,
      )}
      containerPadding={containerPadding}
      offset={offset}
      placement={placement}
    >
      {children}
    </Tooltip>
  );
}

/** Declaration merge so `<HoverCard.Trigger>` / `<HoverCard.Content>` typecheck. */
export interface HoverCard {
  Content: typeof HoverCardContent;
  Trigger: typeof HoverCardTrigger;
}

HoverCard.Trigger = HoverCardTrigger;
HoverCard.Content = HoverCardContent;
```

- [ ] **Step 4: Add the Storybook story**

Create `packages/ui/src/components/HoverCard.stories.tsx`:

```tsx
import type { Meta, StoryObj } from "@storybook/react";

import { HoverCard } from "./HoverCard";

const meta: Meta<typeof HoverCard> = {
  component: HoverCard,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Molecules/HoverCard",
};

export default meta;
type Story = StoryObj<typeof HoverCard>;

export const Default: Story = {
  render: () => (
    <HoverCard>
      <HoverCard.Trigger>
        <button className="rounded-md border border-border bg-surface-raised px-3 py-1.5 text-sm text-content-primary" type="button">
          Hover me
        </button>
      </HoverCard.Trigger>
      <HoverCard.Content>
        <p className="text-sm text-content-secondary">A compact preview appears here.</p>
      </HoverCard.Content>
    </HoverCard>
  ),
};
```

- [ ] **Step 5: Export + run tests + typecheck + commit**

Add to `packages/ui/src/index.ts` (between `Field` and `Image`):

```ts
export * from "./components/HoverCard";
```

Run: `pnpm --filter @pokedojo/ui test src/__tests__/hover-card.test.tsx` — Expected: PASS (2 tests).
Run: `pnpm --filter @pokedojo/ui typecheck` — Expected: PASS.
Commit:

```bash
git add packages/ui/src/components/HoverCard.tsx packages/ui/src/components/HoverCard.stories.tsx packages/ui/src/__tests__/hover-card.test.tsx packages/ui/src/index.ts
git commit -m "feat(ui): add accessible HoverCard compound component"
```

---

## Task 7: Card face cache (`card-cache.ts`)

**Files:**
- Create: `apps/web/app/features/card-detail/card-cache.ts`
- Create: `apps/web/app/features/card-detail/card-cache.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/features/card-detail/card-cache.test.ts`:

```ts
import type { CardFace } from "@pokedojo/logic";

import { beforeEach, describe, expect, it } from "vitest";

import { cardCacheKey, clearCache, getCachedCard, setCachedCard } from "./card-cache";

const CARD: CardFace = {
  abilities: null,
  attacks: null,
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
};

describe("card-cache", () => {
  beforeEach(() => {
    clearCache();
  });

  it("keys cards by setCode-collectorNumber", () => {
    expect(cardCacheKey({ collectorNumber: 76, setCode: "SSP" })).toBe("SSP-76");
  });

  it("returns null for an unknown key", () => {
    expect(getCachedCard("SSP-76")).toBeNull();
  });

  it("stores and retrieves a card", () => {
    setCachedCard("SSP-76", CARD);
    expect(getCachedCard("SSP-76")).toEqual(CARD);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test app/features/card-detail/card-cache.test.ts`
Expected: FAIL with "Cannot find module './card-cache'".

- [ ] **Step 3: Implement `card-cache`**

Create `apps/web/app/features/card-detail/card-cache.ts`:

```ts
import type { CardFace, CardReference } from "@pokedojo/logic";

const cache = new Map<string, CardFace>();

/** Module-level cache of resolved card faces keyed by a CardReference. */
export function cardCacheKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}

export function getCachedCard(key: string): CardFace | null {
  return cache.get(key) ?? null;
}

export function setCachedCard(key: string, card: CardFace): void {
  cache.set(key, card);
}

/** Test/teardown helper. */
export function clearCache(): void {
  cache.clear();
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test app/features/card-detail/card-cache.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck` — Expected: PASS.
Commit:

```bash
git add apps/web/app/features/card-detail/card-cache.ts apps/web/app/features/card-detail/card-cache.test.ts
git commit -m "feat(web): add card face cache"
```

---

## Task 8: `useCardFace` hook

**Files:**
- Create: `apps/web/app/features/card-detail/useCardFace.ts`
- Create: `apps/web/app/features/card-detail/useCardFace.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/features/card-detail/useCardFace.test.ts`:

```ts
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearCache, setCachedCard } from "./card-cache";
import { useCardFace } from "./useCardFace";

const CARD_JSON = {
  abilities: null,
  attacks: null,
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
};

const REF = { collectorNumber: 76, setCode: "SSP" };

const fetchMock = vi.fn();

beforeEach(() => {
  clearCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useCardFace", () => {
  it("returns a cached card immediately without fetching", () => {
    setCachedCard("SSP-76", CARD_JSON);

    const { result } = renderHook(() => useCardFace(REF));

    expect(result.current.status).toBe("success");
    expect(result.current.card?.name).toBe("Charizard ex");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the JSON resource route and caches on success", async () => {
    fetchMock.mockResolvedValue({
      json: () => Promise.resolve(CARD_JSON),
      ok: true,
    });

    const { result } = renderHook(() => useCardFace(REF));

    expect(result.current.status).toBe("loading");
    expect(fetchMock).toHaveBeenCalledWith("/cards/SSP/76.json");

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.card?.name).toBe("Charizard ex");
  });

  it("reports an error when the resource route fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });

    const { result } = renderHook(() => useCardFace(REF));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.card).toBeNull();
  });

  it("retries after an error", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    fetchMock.mockResolvedValueOnce({
      json: () => Promise.resolve(CARD_JSON),
      ok: true,
    });

    const { result } = renderHook(() => useCardFace(REF));

    await waitFor(() => expect(result.current.status).toBe("error"));

    result.current.retry();

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.card?.name).toBe("Charizard ex");
  });
});
```

Note: the cache stores `CardFace` (logic type). `CARD_JSON` is structurally the decoded type, so `setCachedCard("SSP-76", CARD_JSON)` typechecks.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test app/features/card-detail/useCardFace.test.ts`
Expected: FAIL with "Cannot find module './useCardFace'".

- [ ] **Step 3: Implement `useCardFace`**

Create `apps/web/app/features/card-detail/useCardFace.ts`:

```ts
import type { CardFace, CardReference } from "@pokedojo/logic";

import { CardFaceSchema } from "@pokedojo/types";
import { Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";

import { cardCacheKey, getCachedCard, setCachedCard } from "./card-cache";

export type CardFaceStatus = "error" | "idle" | "loading" | "success";

export interface UseCardFaceResult {
  card: CardFace | null;
  retry: () => void;
  status: CardFaceStatus;
}

const decodeCardFace = Schema.decodeUnknownSync(CardFaceSchema, { onExcessProperty: "ignore" });

/**
 * Resolves a card face by reference. Returns instantly from the module cache
 * when present; otherwise fetches the JSON resource route. Because this hook is
 * mounted only while a HoverCard preview is open, the fetch is lazy per card.
 */
export function useCardFace(ref: CardReference): UseCardFaceResult {
  const key = cardCacheKey(ref);
  const cached = getCachedCard(key);
  const [card, setCard] = useState<CardFace | null>(cached);
  const [status, setStatus] = useState<CardFaceStatus>(cached ? "success" : "idle");
  const attemptRef = useRef(0);

  const load = useCallback(() => {
    const hit = getCachedCard(key);
    if (hit !== null) {
      setCard(hit);
      setStatus("success");
      return;
    }
    setStatus("loading");
    const attemptId = attemptRef.current + 1;
    attemptRef.current = attemptId;

    fetch(`/cards/${ref.setCode}/${ref.collectorNumber}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`Card fetch failed (${response.status})`);
        return response.json();
      })
      .then((raw: unknown) => {
        const decoded = decodeCardFace(raw);
        setCachedCard(key, decoded);
        if (attemptRef.current === attemptId) {
          setCard(decoded);
          setStatus("success");
        }
      })
      .catch(() => {
        if (attemptRef.current === attemptId) setStatus("error");
      });
  }, [key, ref.collectorNumber, ref.setCode]);

  useEffect(() => {
    load();
  }, [load]);

  return { card, retry: load, status };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test app/features/card-detail/useCardFace.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck` — Expected: PASS.
Commit:

```bash
git add apps/web/app/features/card-detail/useCardFace.ts apps/web/app/features/card-detail/useCardFace.test.ts
git commit -m "feat(web): add useCardFace hook with lazy fetch and cache"
```

---

## Task 9: `CardLink`

**Files:**
- Create: `apps/web/app/features/card-detail/CardLink.tsx`
- Create: `apps/web/app/features/card-detail/CardLink.test.tsx`
- Create: `apps/web/app/features/card-detail/index.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/features/card-detail/CardLink.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { CardLink } from "./CardLink";

const Stub = createRoutesStub([
  {
    path: "/cards/:setCode/:collectorNumber",
    Component: () => <h1>Card detail page</h1>,
  },
  {
    path: "/",
    Component: () => (
      <>
        <CardLink cardRef={{ collectorNumber: 76, setCode: "SSP" }} name="Charizard ex" />
        <CardLink cardRef={{ collectorNumber: 146, setCode: "SV9" }}>
          <strong>Brock&apos;s Scouting</strong>
        </CardLink>
      </>
    ),
  },
]);

describe("CardLink", () => {
  it("renders a link to the card detail page with the card name", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Charizard ex" });
    expect(link).toHaveAttribute("href", "/cards/SSP/76");
  });

  it("uses children as the inline label", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Brock's Scouting" });
    expect(link).toHaveAttribute("href", "/cards/SV9/146");
  });

  it("navigates to the card detail page on click", async () => {
    const user = userEvent.setup();
    render(<Stub initialEntries={["/"]} />);

    await user.click(screen.getByRole("link", { name: "Charizard ex" }));

    expect(screen.getByText("Card detail page")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test app/features/card-detail/CardLink.test.tsx`
Expected: FAIL with "Cannot find module './CardLink'".

- [ ] **Step 3: Implement `CardLink`**

Create `apps/web/app/features/card-detail/CardLink.tsx`:

```tsx
import type { CardFace as CardFaceData, CardReference } from "@pokedojo/logic";

import { CardPreview, HoverCard } from "@pokedojo/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useCardFace } from "./useCardFace";

export interface CardLinkProps {
  /** Prefetched card face — skips the lazy fetch entirely. */
  card?: CardFaceData;
  /** Card identity (set code + collector number). */
  cardRef: CardReference;
  /** Overrides the inline label (defaults to the card name). Compose count/thumbnail here. */
  children?: ReactNode;
  /** Display name used when the face isn't resolved yet. */
  name?: string;
}

/**
 * Inline link to a card detail page with a full-text hover preview. The link
 * is a thin container: pass count/thumbnail via `children`. Hover opens a
 * CardPreview (lazy-fetched via useCardFace when no prefetched face is given);
 * click navigates to /cards/:setCode/:collectorNumber.
 */
export function CardLink({ card, cardRef, children, name }: CardLinkProps) {
  const label = children ?? name ?? card?.name ?? `${cardRef.setCode} ${cardRef.collectorNumber}`;

  return (
    <HoverCard>
      <HoverCard.Trigger>
        <Link to={`/cards/${cardRef.setCode}/${cardRef.collectorNumber}`}>{label}</Link>
      </HoverCard.Trigger>
      <HoverCard.Content>
        <CardLinkPreview card={card} cardRef={cardRef} />
      </HoverCard.Content>
    </HoverCard>
  );
}

function CardLinkPreview({ card, cardRef }: { card?: CardFaceData; cardRef: CardReference }) {
  if (card !== undefined) {
    return <CardPreview card={card} status="success" />;
  }
  return <LazyCardPreview cardRef={cardRef} />;
}

function LazyCardPreview({ cardRef }: { cardRef: CardReference }) {
  const { card, retry, status } = useCardFace(cardRef);
  return <CardPreview card={card} onRetry={retry} status={status} />;
}
```

> Note: the identity prop is named `cardRef`, not `ref` — `ref` is reserved in React and would collide with the element ref.

Create `apps/web/app/features/card-detail/index.ts`:

```ts
export { CardLink } from "./CardLink";
export type { CardLinkProps } from "./CardLink";
export { useCardFace } from "./useCardFace";
export type { CardFaceStatus, UseCardFaceResult } from "./useCardFace";
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test app/features/card-detail/CardLink.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck` — Expected: PASS.
Commit:

```bash
git add apps/web/app/features/card-detail/CardLink.tsx apps/web/app/features/card-detail/CardLink.test.tsx apps/web/app/features/card-detail/index.ts
git commit -m "feat(web): add CardLink with hover preview and detail navigation"
```

---

## Task 10: Card face JSON resource route

**Files:**
- Create: `apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts`

- [ ] **Step 1: Implement the resource route**

Create `apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts`:

```ts
import type { LoaderFunctionArgs } from "react-router";

import { CardSearch, CardSearchLive } from "@pokedojo/db";
import { Effect } from "effect";

import { runLoader } from "~/lib/run-effect";

/**
 * Loader-only resource route serving a single card face as JSON, used by the
 * client-side `useCardFace` lazy fetch on hover. Returns 404 for unknown cards.
 */
export async function loader({ params }: LoaderFunctionArgs): Promise<Response> {
  const setCode = params.setCode ?? "";
  const collectorNumber = Number.parseInt(params.collectorNumber ?? "", 10);
  if (setCode === "" || Number.isNaN(collectorNumber)) {
    return new Response("Not Found", { status: 404 });
  }

  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    return yield* search.getByRef({ collectorNumber, setCode });
  });

  const card = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
    spanName: "loader.card-detail-json",
  });

  if (card === null) {
    return new Response("Not Found", { status: 404 });
  }

  return Response.json(card, {
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
  });
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter web typecheck` — Expected: PASS (route is discovered by the file-based router).

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts
git commit -m "feat(web): add card face JSON resource route"
```

---

## Task 11: Card detail page

**Files:**
- Create: `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
- Create: `apps/web/app/routes/cards.$setCode.$collectorNumber.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/routes/cards.$setCode.$collectorNumber.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import CardDetailRoute from "./cards.$setCode.$collectorNumber";

const CHARIZARD = {
  abilities: [{ effect: "Once during your turn", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: null,
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

function renderDetail(overrides?: Record<string, unknown>) {
  const Stub = createRoutesStub([
    {
      path: "/cards/:setCode/:collectorNumber",
      loader: () => ({
        card: CHARIZARD,
        collectorNumber: 76,
        legality: { expanded: true, standard: true },
        related: [
          {
            name: "Charizard ex",
            ref: { collectorNumber: 26, setCode: "OBF" },
            set: { liveCode: "OBF", name: "Obsidian Flames", releaseDate: "", tcgdexId: "sv03" },
            supertype: "Pokémon",
          },
        ],
        setCode: "SSP",
        ...overrides,
      }),
      Component: CardDetailRoute,
    },
  ]);
  render(<Stub initialEntries={["/cards/SSP/76"]} />);
}

describe("CardDetailRoute", () => {
  it("renders the card name, set breadcrumb, and legality", () => {
    renderDetail();

    expect(screen.getByRole("heading", { level: 1, name: "Charizard ex" })).toBeInTheDocument();
    // Set name appears in the breadcrumb AND the card-face footer.
    expect(screen.getAllByText("Surging Sparks").length).toBeGreaterThan(0);
    expect(screen.getByText("Standard")).toBeInTheDocument();
  });

  it("renders the full card face and related prints as card links", () => {
    renderDetail();

    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Other prints" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Charizard ex" })).toHaveAttribute("href", "/cards/OBF/26");
  });

  it("omits the related-prints section when there are none", () => {
    renderDetail({ related: [] });

    expect(screen.queryByRole("heading", { level: 2, name: "Other prints" })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test app/routes/cards.$setCode.$collectorNumber.test.tsx`
Expected: FAIL with "Cannot find module './cards.$setCode.$collectorNumber'".

- [ ] **Step 3: Implement the route**

Create `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`:

```tsx
import type { LoaderFunctionArgs } from "react-router";

import type { ResolvedCard } from "@pokedojo/logic";
import { CardRepository } from "@pokedojo/logic";
import type { CardSearchResult } from "@pokedojo/db";
import { CardRepositoryLive, CardSearch, CardSearchLive } from "@pokedojo/db";
import { Badge, CardFace } from "@pokedojo/ui";
import { Effect, Layer } from "effect";
import { useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { CardLink } from "~/features/card-detail/CardLink";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const CardDetailLayer = Layer.merge(CardSearchLive, CardRepositoryLive);

export interface CardDetailData {
  card: CardSearchResult;
  collectorNumber: number;
  legality: { expanded: boolean; standard: boolean };
  related: readonly ResolvedCard[];
  setCode: string;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<CardDetailData> {
  const setCode = params.setCode ?? "";
  const collectorNumber = Number.parseInt(params.collectorNumber ?? "", 10);
  if (setCode === "" || Number.isNaN(collectorNumber)) {
    throw new Response("Not Found", { status: 404 });
  }

  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    const repo = yield* CardRepository;
    const card = yield* search.getByRef({ collectorNumber, setCode });
    if (card === null) return null;
    const related = yield* repo.getCardsByName(card.name);
    return { card, related };
  });

  const result = await runLoader(program.pipe(Effect.provide(CardDetailLayer)), {
    spanName: "loader.card-detail",
  });

  if (result === null) {
    throw new Response("Card not found", { status: 404 });
  }

  const standard = result.card.regulationMark !== null && result.card.regulationMark >= "H";
  const related = result.related.filter(
    (r) => r.ref.setCode !== setCode || r.ref.collectorNumber !== collectorNumber,
  );

  return {
    card: result.card,
    collectorNumber,
    legality: { expanded: true, standard },
    related,
    setCode,
  };
}

export function meta({ loaderData }: { loaderData: CardDetailData }) {
  const { card, collectorNumber, setCode } = loaderData;
  const types = (card.types ?? []).join(", ");
  return buildMeta({
    description: `${card.name} (${card.setName})${types ? ` — ${types}` : ""} — HP, attacks, abilities, weakness, resistance, retreat, legality, and related prints.`,
    title: card.name,
    url: `${SITE_URL}/cards/${setCode}/${collectorNumber}`,
  });
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export default function CardDetailRoute() {
  const { card, legality, related } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-4xl px-6 py-12">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-content-subtle">
        {card.setName}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{card.name}</h1>
        <Badge variant={legality.standard ? "positive" : "secondary"}>
          {legality.standard ? "Standard" : "Expanded"}
        </Badge>
      </div>

      <div className="mt-6">
        <CardFace card={card} />
      </div>

      {related.length > 0 ? (
        <section aria-labelledby="related-prints-heading" className="mt-10">
          <h2 className="text-xl font-semibold" id="related-prints-heading">Other prints</h2>
          <ul className="mt-3 space-y-1">
            {related.map((r) => (
              <li key={`${r.ref.setCode}-${r.ref.collectorNumber}`}>
                <CardLink cardRef={r.ref} name={r.name} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test app/routes/cards.$setCode.$collectorNumber.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck` — Expected: PASS.
Commit:

```bash
git add apps/web/app/routes/cards.$setCode.$collectorNumber.tsx apps/web/app/routes/cards.$setCode.$collectorNumber.test.tsx
git commit -m "feat(web): add card detail page with legality and related prints"
```

---

## Task 12: Full verification

- [ ] **Step 1: Run the full suite**

Run: `pnpm typecheck` — Expected: PASS (all packages).
Run: `pnpm lint` — Expected: PASS.
Run: `pnpm test` — Expected: PASS (all packages).

- [ ] **Step 2: Manual smoke test**

Run: `pnpm dev` (apps/web + Firestore emulator if required by the dev script).

- [ ] **Step 3: Verify the detail page in the browser**

Navigate to a real card (e.g. `http://localhost:5173/cards/SSP/76` — use a card that exists in the local Firestore emulator/seed data). Expected: card name as H1, full `CardFace`, Standard/Expanded badge, "Other prints" list, set name breadcrumb.

- [ ] **Step 4: Verify hover preview in the browser**

Open a page containing a `CardLink` (the card detail page's related prints, once present). Hover or Tab-focus a related-print link. Expected: preview popover appears with a small image and the full card text; clicking navigates to that card's detail page.

- [ ] **Step 5: Fix anything that failed and commit**

If any verification step failed, fix and commit with an appropriate message (e.g. `fix(web): ...`), then re-run Step 1 until green.

---

## Self-Review Notes

- **Spec coverage:** All sections of the design spec map to tasks — identity/routing (Task 11), new read surface (Task 2), primitives Image/CardFaceBody/CardPreview/HoverCard (Tasks 3–6), CardLink + useCardFace + cache (Tasks 7–9), resource route (Task 10), detail page (Task 11). Deferred items (DeckList, TypeBadge, set landing, generic Card/Dialog) are intentionally absent.
- **Deviation from spec:** the identity prop is `cardRef`, not `ref` (React reserves `ref`). Called out inline in Task 9.
- **Type consistency:** `CardSearchResult` is structurally assignable to logic's `CardFace` (verified: identical fields; mutable arrays assignable to readonly). `CardFaceSchema.Type` is assignable to logic `CardFace`. `getByRef` returns `CardSearchResult | null`; the resource route serializes it; `useCardFace` decodes via `CardFaceSchema` with excess-ignored.
- **Deprecation/version check:** uses RAC `Tooltip`/`TooltipTrigger`/`Focusable` (all exported in 1.17), Effect `Layer.merge` + `Schema.decodeUnknownSync` (3.21), React Router v8 `createRoutesStub`/`Response.json`. No Zod, no v4 APIs, no type assertions.