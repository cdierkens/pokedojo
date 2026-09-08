# Self-Hosted Card Images + Card-Identity Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve card images for all current-Standard (H-on) sets from our own GCS bucket behind Media CDN, with a deterministic, testable object-key derivation — and consolidate the scattered card-identity/padding helpers into one `packages/logic` module along the way.

> **POST-IMPLEMENTATION PIVOT (serving layer):** Media CDN is **allow-list-gated** — the
> EdgeCache APIs return "Method not found" until Google authorizes the project, and Cloud
> CDN requires a ~$18/mo load balancer. The serving layer was pivoted to a **public GCS
> bucket served directly from `storage.googleapis.com`** (GCS edge-caches public objects
> honoring `Cache-Control`; no LB). `CARD_IMAGE_CDN_BASE` =
> `https://storage.googleapis.com/pokemon-496719-card-images`. The rest of this plan
> (key derivation, reorg/coverage, code swaps, card-identity consolidation) is unchanged.

**Architecture:** Image object keys are derived purely from card fields already in Firestore: `{tcgdexId}/{pad(localId,3)}.jpg` (`setId` + `localId` on each card; `tcgdexId` on each `sets` doc). On-disk `docs/assets/images` files use a `tcgdexId`-derived naming (`sv01→sv1`, `me02.5→me2-5`) plus a 4-row override table and one messy promos set; a pure `parseSourceFile()` maps source files → canonical keys. A one-time reorg script produces a canonical tree + a Firestore-coverage report (the go/no-go gate). Two new `packages/logic` modules (`card-identity`, `card-image`) own all key derivation; the existing duplicate padding/docId helpers are deleted. Media CDN (`EdgeCacheOrigin` + `EdgeCacheService`) fronts a private GCS bucket — no load balancer, no per-hour fee.

**Tech Stack:** TypeScript, Effect 3.21.2 (`@effect/schema` at boundaries, `Effect` for the reorg script), vitest (TDD), Pulumi `@pulumi/gcp` (networkservices EdgeCache), @pokedojo/logic / @pokedojo/db workspace packages.

---

## Data-backed scope (locked, from Firestore `sets` 2026-09-08)

- Target sets: `era ∈ {sv, me}` = 27 Firestore sets, minus **MFB "My First Battle"** (`mfb`, has 0 card docs) = **26 sets**.
- All 26 have on-disk images: 4,664 files (4,660 `.jpg`, 4 `.png`) in 26 folders.
- All 26 have `paddingWidth = 3`.
- On-disk set code = `tcgdexId` with leading zero stripped from the numeric part and `.` → `-`, EXCEPT 4 overrides:

| tcgdexId | on-disk code | example |
|---|---|---|
| `svp` | `svbsp` | `svbsp_en_063_std.jpg` |
| `mep` | `mebsp` | `mebsp_en_003_std.jpg` |
| `sv10.5b` | `zsv10-5` | `zsv10-5_en_071_std.jpg` |
| `sv10.5w` | `rsv10-5` | `rsv10-5_en_116_std.jpg` |

- Number in filename = `localId`. No duplicate numbers, no letter-suffix collectors, no true alt-arts in modern folders. Suffixes `-N` and `_std` are noise to strip.
- One messy folder: `scarlet-violet-promos` (SVP) mixes 4 filename shapes (see Task 7).

---

## Canonical keys

```
Firestore card docId : {liveCode}-{pad(localId,paddingWidth)}        (unchanged, existing)
Image object key     : {tcgdexId}/{pad(localId,3)}.jpg               (new — {setId}/{localId} from card)
CDN URL              : https://cdn.pokedojo.pro/{tcgdexId}/{pad(localId,3)}.jpg
```

---

## File structure map

**Created:**
- `packages/logic/src/card-identity/index.ts` — re-exports
- `packages/logic/src/card-identity/pad.ts` — `padLocalId`, `DEFAULT_PADDING_WIDTH`
- `packages/logic/src/card-identity/doc-id.ts` — `cardDocId`
- `packages/logic/src/card-identity/card-id.test.ts` — tests for pad + docId
- `packages/logic/src/card-image/index.ts`
- `packages/logic/src/card-image/url.ts` — `CARD_IMAGE_CDN_BASE`, `cardImageUrl`
- `packages/logic/src/card-image/tcgdex.ts` — `parseTcgdexCardId`
- `packages/logic/src/card-image/on-disk.ts` — `parseSourceFile`, `OVERRIDES`, `deriveOnDiskSetCode`
- `packages/logic/src/card-image/card-image.test.ts` — tests
- `apps/ingest/src/scripts/reorg-card-images.ts` — reorg + coverage report
- `infra/cdn.ts` — bucket + Media CDN
- `docs/agents/image-cdn.md` — operator doc (upload + gitignore)

**Modified (created in later tasks, listed per task):**
- `packages/logic/src/card-dedupe/plan.ts`, `packages/logic/src/card-dedupe/index.ts` — import from card-identity
- `packages/logic/src/index.ts` — export card-identity + card-image
- `packages/db/src/queries/card-repository-firestore.ts`, `packages/db/src/queries/card-search-firestore.ts` — delegate to logic, drop local dupes
- `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`, `apps/ingest/src/transform/decision-trainer/decklist-parser.ts` — use logic `padLocalId`
- `infra/index.ts` — wire `createImageCdn`
- `packages/db/src/queries/card-search-firestore.ts` — `resolveCardImage` → `cardImageUrl`
- `apps/web/app/features/scenario-player/Card.tsx` — `getCardImageUrl` via parse+`cardImageUrl`
- `packages/db/src/queries/card-search-firestore.test.ts`, `apps/web/app/features/scenario-player/Card.test.tsx` — update image assertions
- `.gitignore` — ignore `docs/assets/`

**Tests run against:** `pnpm --filter @pokedojo/logic test`, `pnpm --filter @pokedojo/db test`, `pnpm --filter web test`, `pnpm typecheck`, `pnpm lint`.

**Convention note:** zero type assertions anywhere (`as X` banned); pure logic has no side effects; Effect for any I/O.

---

## Task 1: `card-identity/pad.ts` — single `padLocalId` + default width

**Files:**
- Create: `packages/logic/src/card-identity/pad.ts`
- Create: `packages/logic/src/card-identity/card-id.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-identity/card-id.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";

describe("padLocalId", () => {
  it("zero-pads numeric localIds to the padding width", () => {
    expect(padLocalId("66", 3)).toBe("066");
    expect(padLocalId("4", 3)).toBe("004");
    expect(padLocalId("123", 3)).toBe("123");
  });

  it("leaves already-padded ids unchanged", () => {
    expect(padLocalId("066", 3)).toBe("066");
  });

  it("leaves non-numeric localIds verbatim (promos, trainer gallery)", () => {
    expect(padLocalId("TG017", 3)).toBe("TG017");
    expect(padLocalId("SWSH014", 3)).toBe("SWSH014");
    expect(padLocalId("SV001", 3)).toBe("SV001");
    expect(padLocalId("PR-SW", 3)).toBe("PR-SW");
  });

  it("honors per-set widths other than 3", () => {
    expect(padLocalId("9", 2)).toBe("09");
    expect(padLocalId("9", 1)).toBe("9");
  });
});

describe("DEFAULT_PADDING_WIDTH", () => {
  it("is 3", () => {
    expect(DEFAULT_PADDING_WIDTH).toBe(3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-identity/card-id.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-identity/pad.ts`:

```ts
/** Fallback padding width when a set does not carry an explicit value. */
export const DEFAULT_PADDING_WIDTH = 3;

/**
 * Zero-pad a numeric localId to the set's canonical width. Non-numeric ids
 * (promos like "TG017", "PR-SW") are left verbatim — zero-padding would corrupt
 * their canonical form. Already-padded numeric ids are a no-op.
 */
export function padLocalId(localId: string, paddingWidth: number): string {
  return /^\d+$/.test(localId) ? localId.padStart(paddingWidth, "0") : localId;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-identity/card-id.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/logic/src/card-identity
git commit -m "feat(logic): add canonical padLocalId to card-identity module"
```

---

## Task 2: `card-identity/doc-id.ts` — single `cardDocId`

**Files:**
- Create: `packages/logic/src/card-identity/doc-id.ts`
- Modify: `packages/logic/src/card-identity/card-id.test.ts`

- [ ] **Step 1: Write the failing test** (append to `card-id.test.ts`)

```ts
import { cardDocId } from "./doc-id.js";

describe("cardDocId", () => {
  it("builds {liveCode}-{paddedLocalId}", () => {
    expect(cardDocId("SSP", "76", 3)).toBe("SSP-076");
    expect(cardDocId("MEW", "4", 3)).toBe("MEW-004");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardDocId("SVP", "TG017", 3)).toBe("SVP-TG017");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-identity/card-id.test.ts`
Expected: FAIL — `cardDocId` not exported.

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-identity/doc-id.ts`:

```ts
import { padLocalId } from "./pad.js";

/**
 * The canonical Firestore card docId: `{liveCode}-{paddedLocalId}` (e.g.
 * `SSP-076`). `liveCode` is the TCG Live set code; `localId` is the collector
 * number as a string (may be non-numeric for promos).
 */
export function cardDocId(liveCode: string, localId: string, paddingWidth: number): string {
  return `${liveCode}-${padLocalId(localId, paddingWidth)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-identity/card-id.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Create `packages/logic/src/card-identity/index.ts`**

```ts
export { cardDocId } from "./doc-id.js";
export { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";
```

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-identity
git commit -m "feat(logic): add canonical cardDocId to card-identity module"
```

---

## Task 3: `card-image/url.ts` — CDN base + `cardImageUrl`

**Files:**
- Create: `packages/logic/src/card-image/url.ts`
- Create: `packages/logic/src/card-image/card-image.test.ts`
- Create: `packages/logic/src/card-image/index.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/logic/src/card-image/card-image.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";

describe("CARD_IMAGE_CDN_BASE", () => {
  it("points at the self-hosted CDN", () => {
    expect(CARD_IMAGE_CDN_BASE).toBe("https://cdn.pokedojo.pro");
  });
});

describe("cardImageUrl", () => {
  it("builds {base}/{setId}/{paddedLocalId}.jpg", () => {
    expect(cardImageUrl("sv08", "76")).toBe("https://cdn.pokedojo.pro/sv08/076.jpg");
    expect(cardImageUrl("sv06", "92")).toBe("https://cdn.pokedojo.pro/sv06/092.jpg");
    expect(cardImageUrl("me01", "114")).toBe("https://cdn.pokedojo.pro/me01/114.jpg");
  });

  it("pads to width 3 by default", () => {
    expect(cardImageUrl("sv10", "189")).toBe("https://cdn.pokedojo.pro/sv10/189.jpg");
    expect(cardImageUrl("sv03.5", "62")).toBe("https://cdn.pokedojo.pro/sv03.5/062.jpg");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardImageUrl("svp", "SV001")).toBe("https://cdn.pokedojo.pro/svp/SV001.jpg");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-image/url.ts`:

```ts
import { padLocalId } from "../card-identity/index.js";

/** Object-key padding width for image paths (all Standard-era sets use 3). */
const IMAGE_PADDING_WIDTH = 3;

/** Base URL of the self-hosted card image CDN. */
export const CARD_IMAGE_CDN_BASE = "https://cdn.pokedojo.pro";

/**
 * Canonical self-hosted image URL for a card: `{base}/{setId}/{paddedLocalId}.jpg`.
 * `setId` is the TCGdex set id (e.g. "sv08"); `localId` is the collector number.
 */
export function cardImageUrl(setId: string, localId: string): string {
  return `${CARD_IMAGE_CDN_BASE}/${setId}/${padLocalId(localId, IMAGE_PADDING_WIDTH)}.jpg`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Create `packages/logic/src/card-image/index.ts`**

```ts
export { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";
```

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-image
git commit -m "feat(logic): add canonical cardImageUrl helper"
```

---

## Task 4: `card-image/tcgdex.ts` — `parseTcgdexCardId`

Parses the loose TCGdex-style id used by the scenario player / replay machines (`sv6-092`, `swsh12-123`, `sv6-92`) into canonical `{ setId, localId }`. Faithful to the current `Card.tsx` normalization (letters group + numeric part padded to 2), so behavior is preserved for all data in use (sv/me/2-digit swsh). The single-digit `swsh1..9` case is NOT padded (matches TCGdex `swsh1`); callers that need a different target pad explicitly.

**Files:**
- Create: `packages/logic/src/card-image/tcgdex.ts`
- Modify: `packages/logic/src/card-image/card-image.test.ts`

- [ ] **Step 1: Write the failing test** (append to `card-image.test.ts`)

```ts
import { parseTcgdexCardId } from "./tcgdex.js";

describe("parseTcgdexCardId", () => {
  it("parses sv/N sets and pads the numeric part to 2", () => {
    expect(parseTcgdexCardId("sv6-092")).toEqual({ setId: "sv06", localId: "92" });
    expect(parseTcgdexCardId("sv10-189")).toEqual({ setId: "sv10", localId: "189" });
    expect(parseTcgdexCardId("sv6-92")).toEqual({ setId: "sv06", localId: "92" });
  });

  it("parses swsh sets with an already-2-digit numeric part unchanged", () => {
    expect(parseTcgdexCardId("swsh12-123")).toEqual({ setId: "swsh12", localId: "123" });
  });

  it("parses me sets", () => {
    expect(parseTcgdexCardId("me2-93")).toEqual({ setId: "me02", localId: "93" });
  });

  it("returns null for malformed ids", () => {
    expect(parseTcgdexCardId("not-an-id")).toBeNull();
    expect(parseTcgdexCardId("sv6")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: FAIL — `parseTcgdexCardId` not exported.

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-image/tcgdex.ts`:

```ts
export interface TcgdexCardId {
  readonly localId: string;
  readonly setId: string;
}

/**
 * Parse a loose TCGdex-style card id used by the scenario player / replay
 * machines (e.g. "sv6-092", "swsh12-123", "sv6-92") into canonical parts.
 *
 * The set part is `{letters}{digits}`; the numeric component is zero-padded to
 * 2 digits so "sv6" → "sv06" (TCGdex canonical). Sets whose numeric part is
 * already ≥ 2 digits (e.g. "swsh12") are unchanged.
 */
export function parseTcgdexCardId(cardId: string): TcgdexCardId | null {
  const match = /^([a-z]+)(\d{1,2})-(\d+[A-Z]?)$/i.exec(cardId);
  if (match === null) return null;
  const setGroup = match[1] ?? "";
  const setDigits = (match[2] ?? "").padStart(2, "0");
  return { localId: match[3] ?? "", setId: `${setGroup}${setDigits}` };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Update `packages/logic/src/card-image/index.ts` to also export tcgdex.ts**

```ts
export { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";
export { parseTcgdexCardId } from "./tcgdex.js";
export type { TcgdexCardId } from "./tcgdex.js";
```

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-image
git commit -m "feat(logic): add parseTcgdexCardId for scenario/replay card ids"
```

---

## Task 5: Wire `card-identity` + `card-image` into the logic barrel

**Files:**
- Modify: `packages/logic/src/index.ts`
- Modify: `packages/logic/src/card-dedupe/plan.ts`
- Modify: `packages/logic/src/card-dedupe/index.ts`

- [ ] **Step 1: Add the two barrels to `packages/logic/src/index.ts`**

Append after the card-dedupe export:

```ts
export * from "./card-dedupe/index.js";
export * from "./card-identity/index.js";
export * from "./card-image/index.js";
```

- [ ] **Step 2: De-duplicate `padLocalId` out of `card-dedupe/plan.ts`**

In `packages/logic/src/card-dedupe/plan.ts`, replace the local definition (currently ~line 56) with an import + re-export so the existing public export surface (`@pokedojo/logic` currently exports `padLocalId`) keeps working:

Delete:
```ts
/** Zero-pad a numeric localId to the set's padding width; leave non-numeric ids untouched. */
export function padLocalId(localId: string, paddingWidth: number): string {
  return /^\d+$/.test(localId) ? localId.padStart(paddingWidth, "0") : localId;
}
```

Add at top of `plan.ts`:
```ts
import { padLocalId } from "../card-identity/index.js";
```
(`plan.ts` already uses `padLocalId` at its call site; the local import now resolves it. Its `DEFAULT_PADDING_WIDTH` const stays local to `plan.ts`.)

- [ ] **Step 3: Verify existing tests still pass**

Run: `pnpm --filter @pokedojo/logic test`
Expected: PASS (288+ tests). `@pokedojo/db` imports `padLocalId` from `@pokedojo/logic`, which now re-exports it via `card-identity`.

- [ ] **Step 4: Commit**

```bash
git add packages/logic/src/index.ts packages/logic/src/card-dedupe
git commit -m "refactor(logic): route padLocalId through card-identity module"
```

---

## Task 6: `card-image/on-disk.ts` — `parseSourceFile` for modern folders

Pure mapping from a modern on-disk source file to `{ tcgdexId, localId }`. Handles the mechanical `tcgdexId`→on-disk transform (strip leading zero from the numeric component, `.` → `-`), the 4 overrides, the noise suffixes (`-N`, `_std`), and the SVP promos folder's mixed shapes. Non-modern files return `null` (legacy/ignored).

**Files:**
- Create: `packages/logic/src/card-image/on-disk.ts`
- Modify: `packages/logic/src/card-image/card-image.test.ts`

- [ ] **Step 1: Write the failing test** (append to `card-image.test.ts`)

```ts
import { deriveOnDiskSetCode, parseSourceFile } from "./on-disk.js";

describe("deriveOnDiskSetCode", () => {
  it("strips a single leading zero from the numeric part", () => {
    expect(deriveOnDiskSetCode("sv01")).toBe("sv1");
    expect(deriveOnDiskSetCode("me01")).toBe("me1");
    expect(deriveOnDiskSetCode("sv10")).toBe("sv10");
  });

  it("converts . to - in special set ids", () => {
    expect(deriveOnDiskSetCode("sv03.5")).toBe("sv3-5");
    expect(deriveOnDiskSetCode("me02.5")).toBe("me2-5");
    expect(deriveOnDiskSetCode("sv08.5")).toBe("sv8-5");
  });

  it("applies the 4 overrides", () => {
    expect(deriveOnDiskSetCode("svp")).toBe("svbsp");
    expect(deriveOnDiskSetCode("mep")).toBe("mebsp");
    expect(deriveOnDiskSetCode("sv10.5b")).toBe("zsv10-5");
    expect(deriveOnDiskSetCode("sv10.5w")).toBe("rsv10-5");
  });

  it("leaves already-canonical codes alone", () => {
    expect(deriveOnDiskSetCode("sve")).toBe("sve");
    expect(deriveOnDiskSetCode("mee")).toBe("mee");
  });
});

describe("parseSourceFile (modern _en_ folders)", () => {
  it("parses main sv/swsh/me files, stripping _std and -N noise", () => {
    expect(parseSourceFile("surging-sparks", "sv8_en_149_std.jpg")).toEqual({ tcgdexId: "sv08", localId: "149" });
    expect(parseSourceFile("scarlet-violet", "sv1_en_068-1.jpg")).toEqual({ tcgdexId: "sv01", localId: "068" });
    expect(parseSourceFile("151", "sv3-5_en_062_std.jpg")).toEqual({ tcgdexId: "sv03.5", localId: "062" });
    expect(parseSourceFile("mega-evolution", "me1_en_105_std.jpg")).toEqual({ tcgdexId: "me01", localId: "105" });
    expect(parseSourceFile("ascended-heroes", "me2-5_en_264_std.jpg")).toEqual({ tcgdexId: "me02.5", localId: "264" });
  });

  it("handles the four overrides by folder", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_063_std.jpg")).toEqual({ tcgdexId: "svp", localId: "063" });
    expect(parseSourceFile("mega-evolution-promos", "mebsp_en_003_std.jpg")).toEqual({ tcgdexId: "mep", localId: "003" });
    expect(parseSourceFile("black-bolt", "zsv10-5_en_071_std.jpg")).toEqual({ tcgdexId: "sv10.5b", localId: "071" });
    expect(parseSourceFile("white-flare", "rsv10-5_en_116_std.jpg")).toEqual({ tcgdexId: "sv10.5w", localId: "116" });
  });

  it("handles the SVP promos mixed shapes", () => {
    // modern svbsp_en_ style
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_200.jpg")).toEqual({ tcgdexId: "svp", localId: "200" });
    // legacy en_US-Promo_SV-NNN style
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-004-mimikyu_ex.jpg")).toEqual({ tcgdexId: "svp", localId: "004" });
    // legacy en_US-Promo_SV-SVNNN starter style
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-SV001-sprigatito.jpg")).toEqual({ tcgdexId: "svp", localId: "001" });
  });

  it("returns null for legacy / non-modern files", () => {
    expect(parseSourceFile("base-set", "charizard-base-set-bs-4.jpg")).toBeNull();
    expect(parseSourceFile("sword-shield", "en_US-SWSH1-004-roserade.jpg")).toBeNull();
    expect(parseSourceFile("miscellaneous", "miscellaneous.ancient-mew-1.jpg")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

Create `packages/logic/src/card-image/on-disk.ts`:

```ts
/**
 * On-disk (docs/assets/images) → canonical card image key mapping for the
 * modern (sv + me era) set folders. Legacy folders (pre-Scarlet-&-Violet)
 * return null — they are intentionally out of scope.
 *
 * Modern on-disk codes are TCGdex ids with a leading zero stripped from the
 * numeric component and "." → "-" (sv01→sv1, sv03.5→sv3-5), with a few explicit
 * overrides below.
 */

export interface SourceCard {
  readonly localId: string;
  readonly tcgdexId: string;
}

/** tcgdexId → on-disk set code overrides (non-mechanical mappings). */
export const SET_CODE_OVERRIDES: Readonly<Record<string, string>> = {
  mep: "mebsp", // MEP Black Star Promos
  sv10.5b: "zsv10-5", // Black Bolt
  sv10.5w: "rsv10-5", // White Flare
  svp: "svbsp", // SVP Black Star Promos
};

/**
 * Derive the on-disk set code for a TCGdex id (or return it unchanged if it is
 * already a known on-disk code). Inverse of the mechanical tcgdexId form.
 */
export function deriveOnDiskSetCode(tcgdexId: string): string {
  const override = SET_CODE_OVERRIDES[tcgdexId];
  if (override !== undefined) return override;
  const stripped = tcgdexId.replace(/^(\D+)0+/, "$1").replace(".", "-");
  // Special handling: me01 → me1 is handled by the leading-zero strip above.
  return stripped;
}

/** Normalize an on-disk code back to a TCGdex id (used when the folder code is
 * already canonical). Handles "."/"-" equivalence. */
function toTcgdexId(onDiskCode: string): string {
  const known = Object.entries(SET_CODE_OVERRIDES).find(([, v]) => v === onDiskCode);
  if (known !== undefined) return known[0] ?? onDiskCode;
  return onDiskCode.replace("-", ".").replace(/^(\D+)0+/, "$1");
}

const EN_MAIN = /^([a-z0-9]+?)_en_(\d+)(?:-\d+)?(?:_std)?\.(jpg|png)$/i;

/** Parse a file whose set code is embedded in a `{code}_en_{number}…` name. */
function parseEnFile(filename: string): { code: string; number: string } | null {
  const m = EN_MAIN.exec(filename);
  if (m === null) return null;
  return { code: m[1] ?? "", number: m[2] ?? "" };
}

/** Parse a file whose name is `en_US-Promo_SV-{NNN}-{slug}.jpg` (SVP legacy). */
const PROMO_SV = /^en_US-Promo_SV-(?:SV)?(\d+)-/i;

/**
 * Map a file in a modern folder to its canonical card identity, or null if the
 * file does not belong to the modern image set.
 */
export function parseSourceFile(folder: string, filename: string): SourceCard | null {
  // The scarlet-violet-promos folder mixes shapes; all belong to tcgdexId "svp".
  if (folder === "scarlet-violet-promos") {
    const modern = parseEnFile(filename);
    if (modern !== null) {
      return { localId: modern.number, tcgdexId: "svp" };
    }
    const legacy = PROMO_SV.exec(filename);
    if (legacy !== null) {
      return { localId: legacy[1] ?? "", tcgdexId: "svp" };
    }
    const png = /^SVP_(\d+)_R_EN\.png$/i.exec(filename);
    if (png !== null) {
      return { localId: png[1] ?? "", tcgdexId: "svp" };
    }
    return null;
  }

  // All other modern folders use a uniform {code}_en_{number}… shape.
  const parsed = parseEnFile(filename);
  if (parsed === null) return null;

  // The embedded code may be an override (svbsp_en_* lives in the svp folder,
  // so folder-based overrides below) or already TCGdex-canonical (sv1, me2-5).
  const code = parsed.code;
  // Known on-disk codes that appear only under their override folder:
  const folderToTcgdex: Readonly<Record<string, string>> = {
    "151": "sv03.5",
    "ascended-heroes": "me02.5",
    "black-bolt": "sv10.5b",
    "destined-rivals": "sv10",
    "journey-together": "sv09",
    "mega-evolution": "me01",
    "mega-evolution-promos": "mep",
    "obsidian-flames": "sv03",
    "paldea-evolved": "sv02",
    "paldean-fates": "sv04.5",
    "paradox-rift": "sv04",
    "perfect-order": "me03",
    "phantasmal-flames": "me02",
    "pitch-black": "me05",
    "prismatic-evolutions": "sv08.5",
    "scarlet-violet": "sv01",
    "scarlet-violet-energy": "sve",
    "shrouded-fable": "sv06.5",
    "stellar-crown": "sv07",
    "surging-sparks": "sv08",
    "temporal-forces": "sv05",
    "twilight-masquerade": "sv06",
    "white-flare": "sv10.5w",
    chaos: "me04",
    mee: "mee",
  };

  const tcgdexId = folderToTcgdex[folder];
  if (tcgdexId !== undefined) {
    return { localId: parsed.number, tcgdexId };
  }
  return { localId: parsed.number, tcgdexId: toTcgdexId(code) };
}
```

> NOTE FOR EXECUTION: the folder→tcgdexId table above must match reality. Before committing Task 6, verify every one of the 26 modern folder names against the folder list you get from `ls docs/assets/images` (see Task 8); the table entries derive from the mapping established in the design (sv/svN folders). Any folder not in the table must be either added or proven `parseEnFile`-derivable.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/logic exec vitest run src/card-image/card-image.test.ts`
Expected: PASS.

- [ ] **Step 5: Update `packages/logic/src/card-image/index.ts`**

```ts
export { CARD_IMAGE_CDN_BASE, cardImageUrl } from "./url.js";
export { parseSourceFile, deriveOnDiskSetCode } from "./on-disk.js";
export type { SourceCard } from "./on-disk.js";
export { parseTcgdexCardId } from "./tcgdex.js";
export type { TcgdexCardId } from "./tcgdex.js";
```

- [ ] **Step 6: Commit**

```bash
git add packages/logic/src/card-image packages/logic/src/card-identity
git commit -m "feat(logic): add on-disk source file parser for modern card images"
```

---

## Task 7: Full logic suite + lint + typecheck

- [ ] **Step 1: Run the logic test suite**

Run: `pnpm --filter @pokedojo/logic test`
Expected: PASS.

- [ ] **Step 2: Typecheck + lint**

Run: `pnpm typecheck && pnpm lint`
Expected: PASS. (ESLint zero-assertion rule: ensure no `as X` was introduced.)

---

## Task 8: Enumerate modern folders from the live image tree

Runs against the primary checkout (images live only there), producing the ground-truth folder list the reorg script will walk and validating the folder→tcgdexId table in Task 6.

- [ ] **Step 1: Emit the 26 modern folders + counts**

Run from the PRIMARY checkout (`/Users/chris/Code/Personal/pokedojo.pro`), read-only:

```bash
ls docs/assets/images/{scarlet-violet,paldea-evolved,obsidian-flames,151,paradox-rift,paldean-fates,temporal-forces,twilight-masquerade,shrouded-fable,stellar-crown,surging-sparks,prismatic-evolutions,journey-together,destined-rivals,scarlet-violet-energy,scarlet-violet-promos,black-bolt,white-flare,mega-evolution,phantasmal-flames,ascended-heroes,perfect-order,chaos-rising,pitch-black,mega-evolution-promos,mee} > /dev/null && echo "modern folder names confirmed present"
```

Expected: the 26 folders exist. Record any folder whose on-disk code differs from the folder name's implied tcgdexId; adjust the `folderToTcgdex` table in `on-disk.ts` if a folder was missed.

- [ ] **Step 2: Commit (if any table fixup was needed)**

```bash
git commit -am "fix(logic): correct folder-to-tcgdex mapping from live tree"
```

---

## Task 9: Reorg + coverage script (`apps/ingest/src/scripts/reorg-card-images.ts`)

Reads the modern folders from a source dir argument, copies files to a canonical dir `{tcgdexId}/{pad(localId,3)}.jpg`, re-encodes the handful of stray `.png`→`.jpg`, then reconciles against Firestore `cards` and prints a coverage report. Uses Effect + the existing `FirestoreClientLive` layer (see `apps/ingest/src/scripts/check-run-health.ts` for the wiring pattern). Reads the canonical output dir from env or argv; never touches the source tree.

**Files:**
- Create: `apps/ingest/src/scripts/reorg-card-images.ts`

- [ ] **Step 1: Write the script skeleton with Effect wiring**

```ts
import { Effect, Layer, Logger, LogLevel } from "effect";
import { parseSourceFile } from "@pokedojo/logic";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
```

(Adjust the import path to the repo's firestore-client location — check `apps/ingest/src/firestore-client.ts` exists and exports `FirestoreClient`/`FirestoreClientLive`; if not, mirror the pattern from `apps/ingest/src/scripts/check-run-health.ts`.)

Program flow:
1. Read `SOURCE_IMAGES_DIR` (argv or env; the reorg walk target) and `OUT_IMAGES_DIR`.
2. Walk each of the 26 modern folders (or: walk all folders and rely on `parseSourceFile` returning null for legacy — preferred: walk all, parse-filter).
3. For each parseable file, compute target path `OUT/{tcgdexId}/{padLocalId(localId,3)}.jpg`; `fs.copyFile` (re-encode via a synchronous `sharp`/`sips` call only if `.png` — note: prefer to skip re-encode by copying `.png` as-is and recording a `.png` suffix exception list in the report; simplest v1: skip the 4 pngs and list them as "needs manual conversion").
4. Load Firestore `cards` for the 26 target tcgdexIds (query `where('setId','in', [...])` in batches of ≤10, or read by set via existing repo). Collect `(setId, localId)` pairs.
5. Emit report to stdout + write `OUT/images-coverage.json`:
   - `{ cardsWithImage, cardsMissingImage, sourceFilesUnmatched, pngSkipped }` plus example rows.

- [ ] **Step 2: Add a `package.json` script in `apps/ingest`** (`scripts` block): `"reorg:images": "tsx src/scripts/reorg-card-images.ts"` (match existing naming).

- [ ] **Step 3: Typecheck + lint**

Run: `pnpm --filter @pokedojo/ingest typecheck` and `pnpm --filter @pokedojo/ingest lint`. Fix issues.

- [ ] **Step 4: Commit**

```bash
git add apps/ingest/src/scripts/reorg-card-images.ts apps/ingest/package.json
git commit -m "feat(ingest): add card image reorg + coverage script"
```

---

## Task 10: Run the reorg + review the coverage report (GO/NO-GO GATE)

**Runs against the PRIMARY checkout** (it owns `docs/assets/images`). The worktree's code is used via a `tsx` invocation pointing at the worktree's source, with output written to a gitignored path.

- [ ] **Step 1: Run from the primary checkout**

```bash
cd /Users/chris/Code/Personal/pokedojo.pro
pnpm --filter @pokedojo/ingest exec tsx \
  .worktrees/feat/card-images-cdn/apps/ingest/src/scripts/reorg-card-images.ts \
  --source docs/assets/images \
  --out docs/assets/images-canonical
```

Expected: script walks 26 modern folders, writes canonical files, prints coverage counts.

- [ ] **Step 2: Review the coverage report (GATE)**

`cardsMissingImage` and `sourceFilesUnmatched` must be tiny (only the 4 `.png` files if skipped, plus expected SVP shape gaps). Any large `cardsMissingImage` → STOP, investigate the `parseSourceFile` table before proceeding.

- [ ] **Step 3: Commit any table corrections**

```bash
cd /Users/chris/Code/Personal/pokedojo.pro/.worktrees/feat/card-images-cdn
git add packages/logic/src/card-image/on-disk.ts
git commit -am "fix(logic): reconcile on-disk parser with live coverage"
```

---

## Task 11: Infra — GCS bucket + Media CDN (`infra/cdn.ts`)

**Files:**
- Create: `infra/cdn.ts`
- Modify: `infra/index.ts`

- [ ] **Step 1: Verify the Pulumi resource shapes before writing**

Run (read-only introspection of the installed provider):

```bash
node -e "const g=require('@pulumi/gcp'); const n=g.networkservices; console.log('EdgeCacheOrigin ctor', typeof n.EdgeCacheOrigin); console.log('EdgeCacheService ctor', typeof n.EdgeCacheService);"
```

Then inspect the args interfaces for `EdgeCacheOrigin` and `EdgeCacheService` in `infra/node_modules/@pulumi/gcp/networkservices/*.d.ts` to confirm exact field names (`originAddress`, `routing.hostRules[].pathMatcher`, `pathMatchers[].routeRules[].routeAction.cdnPolicy`, `edgeSslCertificates`, certificate manager ARN format, `gcp.networkservices.EdgeCacheService` `requireTls`, etc.).

- [ ] **Step 2: Write `infra/cdn.ts`**

```ts
import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

export function createImageCdn(args: { project: string; region: string }) {
  const { project } = args;

  // Private origin bucket for card images (object viewer only, no public ACLs).
  const bucket = new gcp.storage.Bucket("card-images", {
    name: `${project}-card-images`,
    location: "US",
    uniformBucketLevelAccess: true,
  });

  // Media CDN origin → GCS bucket.
  const origin = new gcp.networkservices.EdgeCacheOrigin("card-images-origin", {
    name: "card-images-origin",
    originAddress: pulumi.interpolate`https://storage.googleapis.com/${bucket.name}`,
    description: "PokeDojo card image origin (GCS)",
    protocol: "HTTPS",
    port: 443,
    // Media CDN fill SA is granted objectViewer on the bucket below.
  });

  // Media CDN service → routing + force-cache of images.
  const service = new gcp.networkservices.EdgeCacheService("card-images-service", {
    name: "card-images-service",
    description: "PokeDojo card images CDN",
    edgeSslCertificates: [], // certificate-manager cert id wired once the domain/cert exists
    routing: {
      hostRules: [{ description: "card images host", hosts: ["cdn.pokedojo.pro"], pathMatcher: "images" }],
      pathMatchers: [{
        name: "images",
        routeRules: [{
          priority: 1,
          matchRules: [{ prefixMatch: "/" }],
          origin: origin.name,
          routeAction: {
            cdnPolicy: {
              cacheMode: "FORCE_CACHE_ALL",
              defaultTtl: "86400s",
              maxTtl: "31536000s",
            },
          },
        }],
      }],
    },
  });

  // Allow Media CDN's fill SA to read the (private) bucket.
  new gcp.storage.BucketIAMMember("card-images-cdn-read", {
    bucket: bucket.name,
    role: "roles/storage.objectViewer",
    member: pulumi.interpolate`serviceAccount:service-${project}@gcp-sa-mediaedgefill.iam.gserviceaccount.com`,
  });

  return { bucketName: bucket.name, cdnUrl: service.name };
}
```

> EXECUTION NOTE: field names above (`originAddress`, `routing.hostRules`, `cdnPolicy`, IAM member) MUST be confirmed against the provider .d.ts in Step 1; adjust before committing. The `service` emits an assigned IPv4/IPv6 address at apply time — capture `service.ipv4Addresses`/`ipv6Addresses` as stack outputs for the DNS record.

- [ ] **Step 3: Wire into `infra/index.ts`**

Import `createImageCdn`; call it near the other services; export `cardImagesBucket` and `cardImageCdnAddresses` as stack outputs.

- [ ] **Step 4: Add Certificate Manager cert for `cdn.pokedojo.pro`**

Following the provider's `gcp.certificatemanager.Certificate` shape (confirmed in Step 1), create a Google-managed cert for `cdn.pokedojo.pro` with a `gcp.certificatemanager.DnsAuthorization`, and attach its `id` to `service.edgeSslCertificates`. Export the DNS authorization CNAME records so they can be added to the (external) DNS zone.

- [ ] **Step 5: Typecheck the infra package + commit**

Run: `pnpm --filter infra typecheck` (or `cd infra && npx tsc --noEmit` — verify the infra package's check command from `infra/package.json`).
Commit:
```bash
git add infra/cdn.ts infra/index.ts
git commit -m "feat(infra): add card-images bucket and Media CDN service"
```

---

## Task 12: Deploy infra + create DNS + upload images (manual, gated)

- [ ] **Step 1: Deploy via CI** (push branch; `pulumi up` runs on merge to `main`) OR `cd infra && pulumi up --stack dev` if you run locally. Confirm the CDN service got an IP and a cert is provisioning.
- [ ] **Step 2: Add DNS records** for `cdn.pokedojo.pro` (A/AAAA → CDN addresses; CNAME records for cert DNS authorization) in the external DNS provider that manages `pokedojo.pro`.
- [ ] **Step 3: Upload canonical images** (from the reorg output in the primary checkout):

```bash
gsutil -m rsync -r -d docs/assets/images-canonical \
  gs://pokemon-496719-card-images/ \
  -h "Cache-Control:public,max-age=31536000,immutable"
```

- [ ] **Step 4: Smoke-test** `https://cdn.pokedojo.pro/sv08/076.jpg` returns 200 with the immutable cache header.

---

## Task 13: Swap `resolveCardImage` in `@pokedojo/db` to `cardImageUrl`

**Files:**
- Modify: `packages/db/src/queries/card-search-firestore.ts`
- Modify: `packages/db/src/queries/card-search-firestore.test.ts`

- [ ] **Step 1: Update the resolver + its call site**

In `packages/db/src/queries/card-search-firestore.ts`:
- Import `cardImageUrl` from `@pokedojo/logic`.
- Replace the `resolveCardImage` helper (currently ~lines 267–276) and its call site (`image: ... resolveCardImage(data.image)` at ~line 246) with:

```ts
image: resolveCardImage(data.setId, data.localId),
```

and:

```ts
/**
 * Build the self-hosted card image URL from the card's TCGdex setId + localId.
 * Returns null when either is missing (card has no renderable image).
 */
function resolveCardImage(setId: unknown, localId: unknown): string | null {
  if (typeof setId !== "string" || setId === "" || typeof localId !== "string" || localId === "") {
    return null;
  }
  return cardImageUrl(setId, localId);
}
```

Remove the old `/high.webp` appending entirely.

- [ ] **Step 2: Update the image assertions in tests**

In `packages/db/src/queries/card-search-firestore.test.ts`, change expectations from `https://assets.tcgdex.net/en/sv/sv08/076/high.webp` to `https://cdn.pokedojo.pro/sv08/076.jpg`. Audit the test's fixture `image` fields: fixtures may still carry a `image` base URL — that field is now ignored, so update the *expected* outputs to the new URL, and optionally drop `image` from fixtures. Match the new behavior for missing setId/localId → `image: null`.

- [ ] **Step 3: Run db tests + typecheck + lint**

Run: `pnpm --filter @pokedojo/db test && pnpm --filter @pokedojo/db typecheck && pnpm --filter @pokedojo/db lint`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/queries/card-search-firestore.ts packages/db/src/queries/card-search-firestore.test.ts
git commit -m "feat(db): resolve card images from self-hosted CDN"
```

---

## Task 14: Swap scenario-player `getCardImageUrl` to `cardImageUrl`

**Files:**
- Modify: `apps/web/app/features/scenario-player/Card.tsx`
- Modify: `apps/web/app/features/scenario-player/Card.test.tsx`

- [ ] **Step 1: Confirm the real scenario/replay `cardId` formats**

Grep the repo for the actual scenario/replay data sources feeding `<Card cardId>` and list the distinct prefixes/formats (e.g. `sv6-…`, `swsh12-…`). If every id matches `parseTcgdexCardId`, proceed. If any format does NOT (e.g. an unpadded `swsh1-…`), extend `parseTcgdexCardId` + its tests first.

- [ ] **Step 2: Rewrite `getCardImageUrl`**

In `apps/web/app/features/scenario-player/Card.tsx`, replace the local `getCardImageUrl` (currently ~lines 70–82) with a delegation:

```ts
import { cardImageUrl, parseTcgdexCardId } from "@pokedojo/logic";

function getCardImageUrl(cardId: string): string {
  // cardId format is TCGdex-style, e.g. "sv6-092" or "swsh12-123".
  const parsed = parseTcgdexCardId(cardId);
  if (parsed === null) return "";
  return cardImageUrl(parsed.setId, parsed.localId);
}
```

Guard the `<img src>` for the empty-string fallback (renders the existing error/`?` state).

- [ ] **Step 3: Update `Card.test.tsx` assertions**

Replace expected TCGdex URLs with the self-hosted equivalents, e.g.:
- `sv6-092` → `https://cdn.pokedojo.pro/sv06/092.jpg`
- `swsh12-123` → `https://cdn.pokedojo.pro/swsh12/123.jpg`

- [ ] **Step 4: Run web tests + typecheck + lint**

Run: `pnpm --filter web test` (or `pnpm --filter web exec vitest run app/features/scenario-player`), then `pnpm typecheck` and `pnpm lint`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/features/scenario-player/Card.tsx apps/web/app/features/scenario-player/Card.test.tsx
git commit -m "feat(scenario-player): load card images from self-hosted CDN"
```

---

## Task 15: Cleanup — ignore image trees + operator doc

**Files:**
- Modify: `.gitignore`
- Create: `docs/agents/image-cdn.md`

- [ ] **Step 1: Ignore the image trees**

Add to `.gitignore`:

```gitignore
# Local card image dataset + canonical reorg output (served from GCS/CDN).
docs/assets/
```

- [ ] **Step 2: Write the operator doc**

Create `docs/agents/image-cdn.md` covering: how object keys are derived (`{tcgdexId}/{pad(localId,3)}.jpg`), where `CARD_IMAGE_CDN_BASE` lives, how to re-run the reorg script, how to upload, and how to add a new Standard set's images (run reorg → coverage gate → upload). Reference the 4 overrides table.

- [ ] **Step 3: Commit**

```bash
git add .gitignore docs/agents/image-cdn.md
git commit -m "chore: ignore local image trees and document image CDN ops"
```

---

## Task 16: Full-repo verification

- [ ] **Step 1: Full gate**

Run (in the worktree): `pnpm typecheck && pnpm lint && pnpm test`
Expected: all green.

- [ ] **Step 2: Confirm prod-rendered images**

With the CDN live (Task 12) and code merged, spot-check in prod: a card-search result, a card-detail page, and a scenario-player board render `https://cdn.pokedojo.pro/…` images with the `?`/fallback state gone.

- [ ] **Step 3: Request code review**

Load `requesting-code-review` and hand off the branch for a grounded review before merging.

---

## Deferred (separate PRs — NOT in this plan)

1. `CardReference.collectorNumber: number` → `string` (stops `parseInt(localId,10)||0` from dropping non-numeric localIds like `TG017`/`SV001`). Touches decklist parser, legality, card-cache, routes, and many tests.
2. Scenario/replay `cardId` migration `sv6-092` → canonical `SSP-076` (data migration + XState machines + training data).
