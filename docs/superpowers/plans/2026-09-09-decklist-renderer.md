# DeckList Renderer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a reusable `DeckList` renderer (count + thumbnail + `CardLink` hover preview) that renders a structured `Decklist` with zero-fetch thumbnails, plus wire it into the article and workshop consumers.

**Architecture:** Thumbnail URLs are derived as a pure function of a card ref via a new static `LIVE_CODE_TO_TCGDEX_ID` bridge in `packages/logic` (no runtime fetch, no bulk route). Hover previews stay lazy via the existing `CardLink` → `useCardFace` → `card-cache` → `/cards/:setCode/:collectorNumber.json` path. The `DeckList` component lives in `apps/web/app/features/decklist/` (it composes the route-aware `CardLink`).

**Tech Stack:** Effect 3.21.2 (not needed here — `packages/logic` stays pure), React 19.2.8, React Router 8.3.1, Tailwind 3.4.19, TypeScript 5.9.3, vitest + Testing Library. Zero type assertions except the sanctioned `toRecord` boundary helper.

**Authoritative set data** (dumped from the Firestore `sets` collection, filtered to `SELF_HOSTED_SET_IDS`, 26 sets):
`ASC→me02.5, BLK→sv10.5b, CRI→me04, DRI→sv10, JTG→sv09, MEE→mee, MEG→me01, MEP→mep, MEW→sv03.5, OBF→sv03, PAF→sv04.5, PAL→sv02, PAR→sv04, PBL→me05, PFL→me02, POR→me03, PRE→sv08.5, SCR→sv07, SFA→sv06.5, SSP→sv08, SVE→sve, SVI→sv01, SVP→svp, TEF→sv05, TWM→sv06, WHT→sv10.5w`

---
## File Structure

- `packages/logic/src/card-image/ref.ts` (create) — `LIVE_CODE_TO_TCGDEX_ID` + `cardImageUrlFromRef(ref)`.
- `packages/logic/src/card-image/ref.test.ts` (create) — tests.
- `packages/logic/src/card-image/index.ts` (modify) — re-export the new symbols.
- `apps/web/app/features/decklist/DeckList.tsx` (create) — the renderer.
- `apps/web/app/features/decklist/index.ts` (create) — exports.
- `apps/web/app/features/decklist/DeckList.test.tsx` (create) — tests.
- `apps/web/app/features/decklist/getDecklistFenceText.ts` (create) — article fence detector.
- `apps/web/app/features/decklist/getDecklistFenceText.test.ts` (create) — tests.
- `apps/web/app/routes/articles.$slug.tsx` (modify) — `pre` override delegates to helper.
- `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx` (modify) — tag the fence with `decklist`.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` (modify) — render `DeckList`.

---

### Task 1: Pure thumbnail bridge in `packages/logic`

**Files:**
- Create: `packages/logic/src/card-image/ref.ts`
- Create: `packages/logic/src/card-image/ref.test.ts`
- Modify: `packages/logic/src/card-image/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-image/ref.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { SELF_HOSTED_SET_IDS } from "./on-disk.js";
import { LIVE_CODE_TO_TCGDEX_ID, cardImageUrlFromRef } from "./ref.js";

describe("cardImageUrlFromRef", () => {
  it("derives the CDN URL for a self-hosted set from a ref", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "76", setCode: "SSP" })).toBe(
      "https://storage.googleapis.com/cdn.pokedojo.pro/sv08/076.jpg",
    );
  });

  it("pads numeric collector numbers to width 3", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "95", setCode: "TWM" })).toBe(
      "https://storage.googleapis.com/cdn.pokedojo.pro/sv06/095.jpg",
    );
  });

  it("keeps non-numeric collector numbers verbatim", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "TG017", setCode: "SVP" })).toBe(
      "https://storage.googleapis.com/cdn.pokedojo.pro/svp/TG017.jpg",
    );
  });

  it("returns null for an unknown live code", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "1", setCode: "NOTASET" })).toBeNull();
  });

  it("returns null for a legacy (non-self-hosted) live code", () => {
    expect(cardImageUrlFromRef({ collectorNumber: "1", setCode: "SWSH" })).toBeNull();
  });
});

describe("LIVE_CODE_TO_TCGDEX_ID", () => {
  it("only maps to self-hosted set ids", () => {
    for (const tcgdexId of Object.values(LIVE_CODE_TO_TCGDEX_ID)) {
      expect(SELF_HOSTED_SET_IDS.has(tcgdexId)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/logic/src/card-image/ref.test.ts` (from repo root).
Expected: FAIL — module `./ref.js` not found.

- [ ] **Step 3: Write the implementation**

Create `packages/logic/src/card-image/ref.ts`:

```ts
import type { CardReference } from "../card-registry/types.js";
import { isSelfHostedSetId } from "./on-disk.js";
import { cardImageUrl } from "./url.js";

/**
 * TCG Live set code → TCGdex id for self-hosted (sv/me era) sets. One entry per
 * set, hand-maintained alongside FOLDER_TO_TCGDEX_ID/SET_CODE_OVERRIDES. New
 * self-hosted sets add a row; can later be code-generated from the `sets`
 * collection. Values must all be members of SELF_HOSTED_SET_IDS (enforced by
 * test).
 */
export const LIVE_CODE_TO_TCGDEX_ID: Readonly<Record<string, string>> = {
  ASC: "me02.5",
  BLK: "sv10.5b",
  CRI: "me04",
  DRI: "sv10",
  JTG: "sv09",
  MEE: "mee",
  MEG: "me01",
  MEP: "mep",
  MEW: "sv03.5",
  OBF: "sv03",
  PAF: "sv04.5",
  PAL: "sv02",
  PAR: "sv04",
  PBL: "me05",
  PFL: "me02",
  POR: "me03",
  PRE: "sv08.5",
  SCR: "sv07",
  SFA: "sv06.5",
  SSP: "sv08",
  SVE: "sve",
  SVI: "sv01",
  SVP: "svp",
  TEF: "sv05",
  TWM: "sv06",
  WHT: "sv10.5w",
};

/**
 * Canonical thumbnail URL for a card ref, or null when the set is not self-hosted
 * (legacy) or unknown. Pure — no side effects, no fetch.
 */
export function cardImageUrlFromRef(ref: CardReference): string | null {
  const tcgdexId = LIVE_CODE_TO_TCGDEX_ID[ref.setCode];
  if (tcgdexId === undefined || !isSelfHostedSetId(tcgdexId)) return null;
  return cardImageUrl(tcgdexId, ref.collectorNumber);
}
```

- [ ] **Step 4: Re-export from the module index**

Edit `packages/logic/src/card-image/index.ts` to add (the root `packages/logic/src/index.ts` already does `export * from "./card-image/index.js"`, so this propagates to `@pokedojo/logic`):

```ts
export { LIVE_CODE_TO_TCGDEX_ID, cardImageUrlFromRef } from "./ref.js";
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/logic/src/card-image/ref.test.ts`.
Expected: PASS (all cases, including the consistency guard).

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-image/ref.ts packages/logic/src/card-image/ref.test.ts packages/logic/src/card-image/index.ts
git commit -m "feat(logic): derive card thumbnail URL from ref via static set bridge"
```

---

### Task 2: `DeckList` component

**Files:**
- Create: `apps/web/app/features/decklist/DeckList.tsx`
- Create: `apps/web/app/features/decklist/index.ts`
- Create: `apps/web/app/features/decklist/DeckList.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/features/decklist/DeckList.test.tsx` (mirrors the `CardLink.test.tsx` routes-stub pattern):

```tsx
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { DeckList } from "./DeckList";

const DECKLIST = {
  sections: [
    {
      type: "Pokémon" as const,
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: "97", setCode: "JTG" } },
        { count: 2, name: "N's Zekrom", ref: { collectorNumber: "155", setCode: "ASC" } },
      ],
    },
    {
      type: "Trainer" as const,
      entries: [
        { count: 1, name: "Special Red Card", ref: { collectorNumber: "82", setCode: "CRI" } },
      ],
    },
  ],
};

const Stub = createRoutesStub([
  { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
  { Component: () => <DeckList decklist={DECKLIST} />, path: "/" },
]);

describe("DeckList", () => {
  it("renders section headers with totals", () => {
    render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("heading", { name: "Pokémon 6" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trainer 1" })).toBeInTheDocument();
  });

  it("renders a row with count, thumbnail, and a CardLink to the card detail page", () => {
    render(<Stub initialEntries={["/"]} />);
    const link = screen.getByRole("link", { name: "N's Zorua" });
    expect(link).toHaveAttribute("href", "/cards/JTG/97");
    expect(screen.getByText("4")).toBeInTheDocument();
    const img = screen.getByRole("img", { name: "" }) as HTMLImageElement;
    expect(img.src).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv09/097.jpg");
  });

  it("renders a legacy row without a thumbnail image", () => {
    render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("link", { name: "Special Red Card" })).toBeInTheDocument();
    const imgs = screen.getAllByRole("img", { name: "" });
    expect(imgs).toHaveLength(1); // only the self-hosted JTG row
  });

  it("renders an empty state for an empty decklist", () => {
    const EmptyStub = createRoutesStub([
      { Component: () => <DeckList decklist={{ sections: [] }} />, path: "/" },
    ]);
    render(<EmptyStub initialEntries={["/"]} />);
    expect(screen.getByText("No cards")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/app/features/decklist/DeckList.test.tsx`.
Expected: FAIL — module `./DeckList` not found.

- [ ] **Step 3: Write the implementation**

Create `apps/web/app/features/decklist/DeckList.tsx`:

```tsx
import type { CardReference, Decklist, DecklistEntry, DecklistSection } from "@pokedojo/types";
import { cardImageUrlFromRef } from "@pokedojo/logic";
import { Badge, EmptyState, Image } from "@pokedojo/ui";

import { CardLink } from "../card-detail/CardLink";

const SECTION_LABELS: Record<DecklistSection["type"], string> = {
  Energy: "Energy",
  Pokémon: "Pokémon",
  Trainer: "Trainer",
};

export interface DeckListProps {
  decklist: Decklist;
}

/**
 * Visual decklist: sections of count + thumbnail + CardLink (hover preview).
 * Thumbnails are derived as pure URLs from each ref — no fetch. Legacy rows
 * (no self-hosted image) render count + name without a thumbnail; hover preview
 * still works via CardLink's lazy fetch.
 */
export function DeckList({ decklist }: DeckListProps) {
  if (decklist.sections.length === 0) {
    return <EmptyState title="No cards" description="This decklist has no cards yet." />;
  }
  return (
    <div className="space-y-6">
      {decklist.sections.map((section) => (
        <DeckListSection key={section.type} section={section} />
      ))}
    </div>
  );
}

function DeckListSection({ section }: { section: DecklistSection }) {
  const total = section.entries.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-content-primary">
        {SECTION_LABELS[section.type]}
        <Badge variant="secondary">{total}</Badge>
      </h3>
      <ul className="space-y-1">
        {section.entries.map((entry) => (
          <DeckListRow key={entryKey(entry.ref)} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

function DeckListRow({ entry }: { entry: DecklistEntry }) {
  const imageUrl = cardImageUrlFromRef(entry.ref);
  return (
    <li className="flex items-center gap-3 py-1">
      <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-content-secondary">
        {entry.count}
      </span>
      {imageUrl !== null ? (
        <Image alt="" className="h-10 w-7 shrink-0 rounded-sm" src={imageUrl} />
      ) : null}
      <CardLink cardRef={entry.ref} name={entry.name} />
    </li>
  );
}

function entryKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}
```

Create `apps/web/app/features/decklist/index.ts`:

```ts
export { DeckList } from "./DeckList";
export type { DeckListProps } from "./DeckList";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run apps/web/app/features/decklist/DeckList.test.tsx`.
Expected: PASS (4 cases). If the section header accessibility name ("Pokémon 6") does not match, adjust the query to `screen.getByText("Pokémon")`/`getByText("6")` — the heading text content is the label plus the badge text.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/features/decklist/
git commit -m "feat(web): add DeckList renderer with pure thumbnail URLs"
```

---

### Task 3: Article consumer — `decklist` fence detection

**Files:**
- Create: `apps/web/app/features/decklist/getDecklistFenceText.ts`
- Create: `apps/web/app/features/decklist/getDecklistFenceText.test.ts`
- Modify: `apps/web/app/routes/articles.$slug.tsx`
- Modify: `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx`

- [ ] **Step 1: Write the failing test**

Create `apps/web/app/features/decklist/getDecklistFenceText.test.ts`:

```ts
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { getDecklistFenceText } from "./getDecklistFenceText";

describe("getDecklistFenceText", () => {
  it("extracts the raw text from a decklist fence", () => {
    const code = createElement(
      "code",
      { className: "language-decklist lang-decklist" },
      "Pokémon: 1\n1 Pikachu SVI 25",
    );
    expect(getDecklistFenceText(code)).toBe("Pokémon: 1\n1 Pikachu SVI 25");
  });

  it("returns null for an ordinary code fence", () => {
    const code = createElement("code", { className: "language-ts" }, "const x = 1");
    expect(getDecklistFenceText(code)).toBeNull();
  });

  it("returns null for a non-element child", () => {
    expect(getDecklistFenceText("plain text")).toBeNull();
  });

  it("returns null for an element without a string child", () => {
    const code = createElement("code", { className: "lang-decklist" });
    expect(getDecklistFenceText(code)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/app/features/decklist/getDecklistFenceText.test.ts`.
Expected: FAIL — module `./getDecklistFenceText` not found.

- [ ] **Step 3: Write the implementation**

Create `apps/web/app/features/decklist/getDecklistFenceText.ts`:

```ts
import { isValidElement, type ReactNode } from "react";

function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) return {};
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return value as Record<string, unknown>;
}

/**
 * Detect a fenced code block tagged with the `decklist` language (markdown-to-jsx
 * renders it as a child element with `lang-decklist` in its className) and return
 * the raw decklist text. Returns null for any other block.
 */
export function getDecklistFenceText(children: ReactNode): string | null {
  if (!isValidElement(children)) return null;
  const props = toRecord(children.props);
  const className = props.className;
  if (typeof className !== "string" || !className.includes("lang-decklist")) return null;
  const text = props.children;
  return typeof text === "string" ? text : null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run apps/web/app/features/decklist/getDecklistFenceText.test.ts`.
Expected: PASS (4 cases).

- [ ] **Step 5: Wire the `pre` override in the article route**

Edit `apps/web/app/routes/articles.$slug.tsx`:

1. Add imports (after the existing `@pokedojo/ui` import):
```ts
import { parseDecklist, toDecklist } from "@pokedojo/logic";
```
```ts
import { DeckList } from "~/features/decklist";
import { getDecklistFenceText } from "~/features/decklist/getDecklistFenceText";
```

2. Replace the `pre:` entry in `MDXComponents`:
```tsx
  pre: ({ children }: Record<string, unknown> & { children: React.ReactNode }) => {
    const decklistText = getDecklistFenceText(children);
    if (decklistText !== null) {
      return <DeckList decklist={toDecklist(parseDecklist(decklistText))} />;
    }
    return (
      <pre
        className="my-6 overflow-x-auto rounded-lg border border-border bg-surface-raised p-4 font-mono text-sm leading-relaxed text-content-secondary [&>code]:bg-transparent [&>code]:px-0 [&>code]:py-0 [&>code]:font-normal [&>code]:text-content-primary"
        {...props}
      >
        {children}
      </pre>
    );
  },
```
(Keep the original `pre` classes; only the body differs.)

- [ ] **Step 6: Tag the article decklist fence**

Edit `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx` — change the opening fence (the line ` ``` ` above `Pokémon: 19`) to ` ```decklist `:
```
```decklist
Pokémon: 19
4 N's Zorua JTG 97
…
```
```
The closing ``` stays unchanged.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/features/decklist/getDecklistFenceText.ts apps/web/app/features/decklist/getDecklistFenceText.test.ts apps/web/app/routes/articles.\$slug.tsx apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx
git commit -m "feat(web): render decklist fences as DeckList in articles"
```

---

### Task 4: Workshop consumer

**Files:**
- Modify: `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`

- [ ] **Step 1: Add the import**

Add after the existing `~/features/workshop/...` imports:
```ts
import { DeckList } from "~/features/decklist";
```

- [ ] **Step 2: Render the read-only DeckList above the textarea**

In the form, immediately before the deck-list `<Field>` (the `<Field htmlFor="deck-list" ...>` block at ~line 176), insert:
```tsx
        {data.currentVersion ? (
          <div>
            <p className="mb-2 text-sm font-medium text-content-secondary">Card preview</p>
            <DeckList decklist={data.currentVersion.decklist} />
          </div>
        ) : null}
```
At this point in the render `data` is the narrowed `LoadResult` (post loading/not-found guards), and `DeckVersion` carries `decklist: Decklist`.

- [ ] **Step 3: Verify**

Run: `pnpm typecheck --filter @pokedojo/web` (or the repo `pnpm typecheck`). Confirm no type errors (the `Decklist` field on `DeckVersion` and `DeckListProps` align).

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/routes/toolbelt.workshop.\$deckId._index.tsx
git commit -m "feat(web): show DeckList preview in workshop deck detail"
```

---

### Task 5: Full verification & review

**Files:** none (verification only).

- [ ] **Step 1: Run typecheck, lint, and tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all green. If CI-relevant failures appear, use the `iterative-ci-fix` skill (run the failing command locally until green).

- [ ] **Step 2: Run the project code-review skill**

Load the project `code-review` skill and hand the work to a fresh sub-agent for a grounded review (Effect patterns, zero-assertion policy, `packages/logic` purity, ui-engineering primitive-first compliance, and Pokémon TCG correctness of the set mapping).

- [ ] **Step 3: Push the branch**

```bash
git push -u origin feat/decklist
```
Then open a PR titled `feat(web): add DeckList renderer`.
