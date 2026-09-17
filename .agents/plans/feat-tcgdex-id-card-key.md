# TCGdex ID Card Key — Implementation Plan

## Task 1: Adding TCGdex-keyed card identity helpers ✅
**Files:** `packages/logic/src/card-identity/card-id.test.ts`, `packages/logic/src/card-identity/doc-id.ts`, `packages/logic/src/card-identity/index.ts`, `packages/logic/src/index.ts`

### Edit 1.1: Replace doc-id tests with TCGdex id and last-dash split coverage
**File:** `packages/logic/src/card-identity/card-id.test.ts`
old_str:
```ts
import { describe, expect, it } from "vitest";

import { cardDocId, refKeyFromDocId } from "./doc-id.js";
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

describe("cardDocId", () => {
  it("builds {liveCode}-{paddedLocalId}", () => {
    expect(cardDocId("SSP", "76", 3)).toBe("SSP-076");
    expect(cardDocId("MEW", "4", 3)).toBe("MEW-004");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardDocId("SVP", "TG017", 3)).toBe("SVP-TG017");
  });
});

describe("refKeyFromDocId", () => {
  it("recovers the unpadded ref key from a padded docId", () => {
    expect(refKeyFromDocId("SSP-076")).toBe("SSP-76");
    expect(refKeyFromDocId("MEW-004")).toBe("MEW-4");
    expect(refKeyFromDocId("ASC-016")).toBe("ASC-16");
  });

  it("keeps non-numeric collector numbers verbatim", () => {
    expect(refKeyFromDocId("SVP-TG017")).toBe("SVP-TG017");
    expect(refKeyFromDocId("SVP-PR-SW")).toBe("SVP-PR-SW");
  });

  it("handles per-set padding widths other than 3", () => {
    expect(refKeyFromDocId("TK4G-09")).toBe("TK4G-9");
    expect(refKeyFromDocId("B2-07")).toBe("B2-7");
  });

  it("returns null when the docId has no separator", () => {
    expect(refKeyFromDocId("nohyphen")).toBeNull();
    expect(refKeyFromDocId("")).toBeNull();
  });
});
```
new_str:
```ts
import { describe, expect, it } from "vitest";

import { cardDocId, splitCardDocId } from "./doc-id.js";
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

describe("cardDocId", () => {
  it("builds {tcgdexSetId}-{localId} without padding", () => {
    expect(cardDocId("sv08", "076")).toBe("sv08-076");
    expect(cardDocId("30th-c", "001")).toBe("30th-c-001");
    expect(cardDocId("me02.5", "1")).toBe("me02.5-1");
  });

  it("keeps non-numeric localIds verbatim", () => {
    expect(cardDocId("svp", "TG017")).toBe("svp-TG017");
    expect(cardDocId("swshp", "PR-SW")).toBe("swshp-PR-SW");
  });
});

describe("splitCardDocId", () => {
  it("splits on the last dash so tcgdex set ids may contain dashes", () => {
    expect(splitCardDocId("sv08-076")).toEqual({ localId: "076", tcgdexSetId: "sv08" });
    expect(splitCardDocId("30th-c-001")).toEqual({ localId: "001", tcgdexSetId: "30th-c" });
    expect(splitCardDocId("swshp-PR-SW")).toEqual({ localId: "SW", tcgdexSetId: "swshp-PR" });
  });

  it("preserves dots in set ids", () => {
    expect(splitCardDocId("me02.5-274")).toEqual({ localId: "274", tcgdexSetId: "me02.5" });
  });

  it("returns null when either side of the separator is missing", () => {
    expect(splitCardDocId("nohyphen")).toBeNull();
    expect(splitCardDocId("-001")).toBeNull();
    expect(splitCardDocId("sv08-")).toBeNull();
    expect(splitCardDocId("")).toBeNull();
  });
});
```

### Edit 1.2: Replace doc-id implementation
**File:** `packages/logic/src/card-identity/doc-id.ts`
old_str:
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

/**
 * The unpadded ref key `{liveCode}-{collectorNumber}` recovered from a canonical
 * card docId. Inverts `cardDocId` without knowing the set's padding width: the
 * numeric component has its leading zeros stripped; non-numeric collector
 * numbers (promos like "TG017", "PR-SW") are left verbatim. The docId's set
 * code is everything before the first `-` (set codes never contain `-`).
 * Returns null when the docId has no separator.
 *
 * This matches the renderer-side key `${ref.setCode}-${ref.collectorNumber}`,
 * so resolved faces can be looked up by a decklist entry's unpadded ref.
 */
export function refKeyFromDocId(docId: string): null | string {
  const idx = docId.indexOf("-");
  if (idx <= 0) return null;
  const setCode = docId.slice(0, idx);
  const padded = docId.slice(idx + 1);
  const collectorNumber = /^\d+$/.test(padded) ? padded.replace(/^0+/, "") || "0" : padded;
  return `${setCode}-${collectorNumber}`;
}
```
new_str:
```ts
/** `{tcgdexSetId}-{localId}`, localId verbatim. */
export function cardDocId(tcgdexSetId: string, localId: string): string {
  return `${tcgdexSetId}-${localId}`;
}

/** Split a card doc id on the last dash; set ids may contain dashes. */
export function splitCardDocId(
  docId: string,
): null | { readonly localId: string; readonly tcgdexSetId: string } {
  const idx = docId.lastIndexOf("-");
  if (idx <= 0 || idx === docId.length - 1) return null;
  return {
    localId: docId.slice(idx + 1),
    tcgdexSetId: docId.slice(0, idx),
  };
}
```

### Edit 1.3: Update card-identity barrel exports
**File:** `packages/logic/src/card-identity/index.ts`
old_str:
```ts
export { cardDocId, refKeyFromDocId } from "./doc-id.js";
export { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";
```
new_str:
```ts
export { cardDocId, splitCardDocId } from "./doc-id.js";
export { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";
```

### Edit 1.4: Update root logic exports
**File:** `packages/logic/src/index.ts`
old_str:
```ts
export { cardDocId, padLocalId, refKeyFromDocId } from "./card-identity/index.js";
```
new_str:
```ts
export { cardDocId, padLocalId, splitCardDocId } from "./card-identity/index.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/card-identity/card-id.test.ts
# Expected RED before Edits 1.2-1.4: FAIL because cardDocId still requires paddingWidth and splitCardDocId is missing.
# Expected GREEN after Edits 1.2-1.4: PASS.
```

### Commit
```bash
git add packages/logic/src/card-identity packages/logic/src/index.ts && git commit -m "feat(logic): key card docs by tcgdex id" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 2: Fixing set-id splitting in image coverage ✅
**Files:** `packages/logic/src/set-catalog/coverage.test.ts`, `packages/logic/src/set-catalog/coverage.ts`

Checked `packages/logic/src/card-image/*.ts` and `apps/ingest/src/scripts/card-image-on-disk.ts`: no first-dash split of image keys exists there, so no edit is needed in those files.

### Edit 2.1: Add coverage for dashed TCGdex ids
**File:** `packages/logic/src/set-catalog/coverage.test.ts`
old_str:
```ts
          "me02.5-001": "me02.5/001.jpg",
          "sv08-076": "sv08/076.jpg",
          "sv08-077": "sv08/077.jpg",
          "sv10.5b-001": "sv10.5b/001.jpg",
          "svp-TG01": "svp/TG01.jpg",
```
new_str:
```ts
          "30th-c-001": "30th-c/001.jpg",
          "me02.5-001": "me02.5/001.jpg",
          "sv08-076": "sv08/076.jpg",
          "sv08-077": "sv08/077.jpg",
          "sv10.5b-001": "sv10.5b/001.jpg",
          "svp-TG01": "svp/TG01.jpg",
```

### Edit 2.2: Update expected set ids
**File:** `packages/logic/src/set-catalog/coverage.test.ts`
old_str:
```ts
    expect([...ids].sort()).toEqual(["me02.5", "sv08", "sv10.5b", "svp"]);
```
new_str:
```ts
    expect([...ids].sort()).toEqual(["30th-c", "me02.5", "sv08", "sv10.5b", "svp"]);
```

### Edit 2.3: Split image keys on the last dash
**File:** `packages/logic/src/set-catalog/coverage.ts`
old_str:
```ts
/**
 * The tcgdexIds that have at least one image in the coverage report — i.e.
 * the sets whose images are self-hosted. Image keys are `{tcgdexId}-{localId}`;
 * tcgdexIds never contain `-`, so the first separator is the split point.
 */
export function selfHostedSetIdsFromCoverage(raw: unknown): Effect.Effect<ReadonlySet<string>, CoverageReportError> {
  return Schema.decodeUnknown(CoverageReportSchema, { onExcessProperty: "ignore" })(raw).pipe(
    Effect.mapError(
      (error) =>
        new CoverageReportError({
          message: `Malformed image coverage report: ${ParseResult.TreeFormatter.formatErrorSync(error)}`,
        }),
    ),
    Effect.map((report) => {
      const ids = new Set<string>();
      for (const key of Object.keys(report.imageKeys)) {
        const idx = key.indexOf("-");
        if (idx > 0) ids.add(key.slice(0, idx));
      }
      return ids;
    }),
  );
}
```
new_str:
```ts
/**
 * The tcgdexIds that have at least one image in the coverage report — i.e.
 * the sets whose images are self-hosted. Image keys are `{tcgdexId}-{localId}`;
 * tcgdexIds may contain `-`, so the last separator is the split point.
 */
export function selfHostedSetIdsFromCoverage(raw: unknown): Effect.Effect<ReadonlySet<string>, CoverageReportError> {
  return Schema.decodeUnknown(CoverageReportSchema, { onExcessProperty: "ignore" })(raw).pipe(
    Effect.mapError(
      (error) =>
        new CoverageReportError({
          message: `Malformed image coverage report: ${ParseResult.TreeFormatter.formatErrorSync(error)}`,
        }),
    ),
    Effect.map((report) => {
      const ids = new Set<string>();
      for (const key of Object.keys(report.imageKeys)) {
        const idx = key.lastIndexOf("-");
        if (idx > 0) ids.add(key.slice(0, idx));
      }
      return ids;
    }),
  );
}
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/set-catalog/coverage.test.ts
# Expected RED before Edit 2.3: FAIL because 30th-c becomes 30th.
# Expected GREEN after Edit 2.3: PASS.
```

### Commit
```bash
git add packages/logic/src/set-catalog/coverage.ts packages/logic/src/set-catalog/coverage.test.ts && git commit -m "fix(logic): split image coverage keys on last dash" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 3: Guarding the set catalog against duplicate playable live codes ✅
**Files:** `packages/logic/src/set-catalog/build.test.ts`, `packages/logic/src/set-catalog/catalog.test.ts`, `packages/logic/src/set-catalog/build.ts`, `packages/logic/src/set-catalog/lookup.ts`, `packages/logic/src/set-catalog/index.ts`

### Edit 3.1: Replace build catalog tests with Effect-aware duplicate coverage
**File:** `packages/logic/src/set-catalog/build.test.ts`
old_str:
```ts
import { describe, expect, it } from "vitest";

import type { SetCatalogEntry } from "./types.js";

import { buildSetCatalog, diffSetCatalog } from "./build.js";

const SSP_DOC = {
  cardCount: 252,
  era: "sv",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};
const BS_DOC = { ...SSP_DOC, era: "base", liveCode: "BS", name: "Base Set", releaseDate: null, tcgdexId: "base1" };

describe("buildSetCatalog", () => {
  it("marks a set self-hosted iff its tcgdexId has images in the coverage report", () => {
    const catalog = buildSetCatalog([SSP_DOC, BS_DOC], new Set(["sv08"]));
    expect(catalog.map((e) => [e.liveCode, e.selfHosted])).toEqual([
      ["BS", false],
      ["SSP", true],
    ]);
  });

  it("carries every Firestore field through unchanged", () => {
    const [entry] = buildSetCatalog([SSP_DOC], new Set());
    expect(entry).toEqual({ ...SSP_DOC, selfHosted: false });
  });
});

describe("diffSetCatalog", () => {
  const ssp: SetCatalogEntry = { ...SSP_DOC, selfHosted: true };
  const bs: SetCatalogEntry = { ...BS_DOC, selfHosted: false };

  it("reports no drift for identical catalogs", () => {
    expect(diffSetCatalog([ssp, bs], [bs, ssp])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("reports added, removed and changed liveCodes", () => {
    const diff = diffSetCatalog([ssp, bs], [{ ...ssp, cardCount: 253 }, { ...bs, liveCode: "TEF", tcgdexId: "sv05" }]);
    expect(diff).toEqual({ added: ["TEF"], changed: ["SSP"], removed: ["BS"] });
  });
});
```
new_str:
```ts
import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import type { SetCatalogEntry } from "./types.js";

import { buildSetCatalog, diffSetCatalog } from "./build.js";

const SSP_DOC = {
  cardCount: 252,
  era: "sv",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};
const BS_DOC = { ...SSP_DOC, era: "base", liveCode: "BS", name: "Base Set", releaseDate: null, tcgdexId: "base1" };

describe("buildSetCatalog", () => {
  it("marks a set self-hosted iff its tcgdexId has images in the coverage report", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog([SSP_DOC, BS_DOC], new Set(["sv08"])));
    expect(catalog.map((e) => [e.liveCode, e.selfHosted])).toEqual([
      ["BS", false],
      ["SSP", true],
    ]);
  });

  it("carries every Firestore field through unchanged", async () => {
    const [entry] = await Effect.runPromise(buildSetCatalog([SSP_DOC], new Set()));
    expect(entry).toEqual({ ...SSP_DOC, selfHosted: false });
  });

  it("fails when two playable sets share one live code", async () => {
    const result = await Effect.runPromise(Effect.either(buildSetCatalog([
      { ...SSP_DOC, tcgdexId: "30th" },
      { ...SSP_DOC, name: "Classic Collection", tcgdexId: "30th-c" },
    ], new Set())));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left).toMatchObject({
        _tag: "DuplicateLiveCodeError",
        liveCode: "SSP",
        tcgdexIds: ["30th", "30th-c"],
      });
    }
  });

  it("allows companion sets with cardCount 0 to share a live code", async () => {
    const catalog = await Effect.runPromise(buildSetCatalog([
      { ...SSP_DOC, tcgdexId: "30th" },
      { ...SSP_DOC, cardCount: 0, name: "Classic Collection", tcgdexId: "30th-c" },
    ], new Set()));
    expect(catalog.map((s) => s.tcgdexId)).toEqual(["30th", "30th-c"]);
  });
});

describe("diffSetCatalog", () => {
  const ssp: SetCatalogEntry = { ...SSP_DOC, selfHosted: true };
  const bs: SetCatalogEntry = { ...BS_DOC, selfHosted: false };

  it("reports no drift for identical catalogs", () => {
    expect(diffSetCatalog([ssp, bs], [bs, ssp])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("reports added, removed and changed liveCodes", () => {
    const diff = diffSetCatalog([ssp, bs], [{ ...ssp, cardCount: 253 }, { ...bs, liveCode: "TEF", tcgdexId: "sv05" }]);
    expect(diff).toEqual({ added: ["TEF"], changed: ["SSP"], removed: ["BS"] });
  });
});
```

### Edit 3.2: Update generated catalog invariant test
**File:** `packages/logic/src/set-catalog/catalog.test.ts`
old_str:
```ts
  it("has unique liveCodes and tcgdexIds so the lookup maps lose nothing", () => {
    expect(duplicates(SET_CATALOG.map((s) => s.liveCode))).toEqual([]);
    expect(duplicates(SET_CATALOG.map((s) => s.tcgdexId))).toEqual([]);
    expect(SET_BY_LIVE_CODE.size).toBe(SET_CATALOG.length);
    expect(SET_BY_TCGDEX_ID.size).toBe(SET_CATALOG.length);
  });
```
new_str:
```ts
  it("has unique playable liveCodes and unique tcgdexIds so lookup maps lose nothing", () => {
    const playable = SET_CATALOG.filter((s) => s.cardCount > 0);
    expect(duplicates(playable.map((s) => s.liveCode))).toEqual([]);
    expect(duplicates(SET_CATALOG.map((s) => s.tcgdexId))).toEqual([]);
    expect(SET_BY_LIVE_CODE.size).toBe(playable.length);
    expect(SET_BY_TCGDEX_ID.size).toBe(SET_CATALOG.length);
  });
```

### Edit 3.3: Make buildSetCatalog an Effect with DuplicateLiveCodeError
**File:** `packages/logic/src/set-catalog/build.ts`
old_str:
```ts
import type { SetCatalogEntry } from "./types.js";

export interface SetCatalogDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** The Firestore-sourced fields of a catalog entry (everything but selfHosted). */
export type SetCatalogSource = Omit<SetCatalogEntry, "selfHosted">;

/** Join Firestore set docs with the self-hosted set ids into catalog entries, sorted by liveCode. */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): readonly SetCatalogEntry[] {
  return sets
    .map((set) => ({
      cardCount: set.cardCount,
      era: set.era,
      liveCode: set.liveCode,
      name: set.name,
      paddingWidth: set.paddingWidth,
      releaseDate: set.releaseDate,
      selfHosted: selfHostedSetIds.has(set.tcgdexId),
      tcgdexId: set.tcgdexId,
    }))
    .sort((a, b) => a.liveCode.localeCompare(b.liveCode, "en"));
}
```
new_str:
```ts
import { Data, Effect } from "effect";

import type { SetCatalogEntry } from "./types.js";

export interface SetCatalogDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** The Firestore-sourced fields of a catalog entry (everything but selfHosted). */
export type SetCatalogSource = Omit<SetCatalogEntry, "selfHosted">;

export class DuplicateLiveCodeError extends Data.TaggedError("DuplicateLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {
  override get message(): string {
    return `Duplicate playable TCG Live set code ${this.liveCode}: ${this.tcgdexIds.join(", ")}`;
  }
}

/** Join Firestore set docs with the self-hosted set ids into catalog entries, sorted by liveCode. */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): Effect.Effect<readonly SetCatalogEntry[], DuplicateLiveCodeError> {
  return Effect.gen(function* () {
    const playableByLiveCode = new Map<string, string[]>();
    for (const set of sets) {
      if (set.cardCount <= 0) continue;
      const ids = playableByLiveCode.get(set.liveCode) ?? [];
      ids.push(set.tcgdexId);
      playableByLiveCode.set(set.liveCode, ids);
    }
    for (const [liveCode, tcgdexIds] of playableByLiveCode) {
      if (tcgdexIds.length > 1) {
        return yield* Effect.fail(new DuplicateLiveCodeError({ liveCode, tcgdexIds: tcgdexIds.sort() }));
      }
    }

    return sets
      .map((set) => ({
        cardCount: set.cardCount,
        era: set.era,
        liveCode: set.liveCode,
        name: set.name,
        paddingWidth: set.paddingWidth,
        releaseDate: set.releaseDate,
        selfHosted: selfHostedSetIds.has(set.tcgdexId),
        tcgdexId: set.tcgdexId,
      }))
      .sort((a, b) => a.liveCode.localeCompare(b.liveCode, "en"));
  });
}
```

### Edit 3.4: Filter live-code lookup map to playable sets
**File:** `packages/logic/src/set-catalog/lookup.ts`
old_str:
```ts
/** Catalog entries keyed by TCG Live code (e.g. "SSP"). */
export const SET_BY_LIVE_CODE: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.map((entry) => [entry.liveCode, entry]),
);
```
new_str:
```ts
/** Catalog entries keyed by playable TCG Live code (e.g. "SSP"). */
export const SET_BY_LIVE_CODE: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.filter((entry) => entry.cardCount > 0).map((entry) => [entry.liveCode, entry]),
);
```

### Edit 3.5: Export DuplicateLiveCodeError
**File:** `packages/logic/src/set-catalog/index.ts`
old_str:
```ts
export { buildSetCatalog, diffSetCatalog } from "./build.js";
export type { SetCatalogDiff, SetCatalogSource } from "./build.js";
```
new_str:
```ts
export { buildSetCatalog, diffSetCatalog, DuplicateLiveCodeError } from "./build.js";
export type { SetCatalogDiff, SetCatalogSource } from "./build.js";
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/set-catalog/build.test.ts src/set-catalog/catalog.test.ts
# Expected RED before Edits 3.3-3.5: FAIL because buildSetCatalog is not Effect-based and duplicates do not fail.
# Expected GREEN after Edits 3.3-3.5: PASS.
```

### Commit
```bash
git add packages/logic/src/set-catalog && git commit -m "feat(logic): guard playable set live codes" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 4: Wiring set catalog command through Effect build failures ✅
**Files:** `scripts/commands/set-catalog.ts`

### Edit 4.1: Yield the Effect-based catalog build
**File:** `scripts/commands/set-catalog.ts`
old_str:
```ts
      const selfHosted = yield* selfHostedSetIdsFromCoverage(coverageRaw);
      const fresh = buildSetCatalog(sets, selfHosted);
      const diff = diffSetCatalog(SET_CATALOG, fresh);
```
new_str:
```ts
      const selfHosted = yield* selfHostedSetIdsFromCoverage(coverageRaw);
      const fresh = yield* buildSetCatalog(sets, selfHosted);
      const diff = diffSetCatalog(SET_CATALOG, fresh);
```

### Edit 4.2: Surface DuplicateLiveCodeError with clear non-zero output
**File:** `scripts/commands/set-catalog.ts`
old_str:
```ts
      Effect.catchAll((error) =>
        Effect.sync(() => {
          console.error(error instanceof Error ? error.message : String(error));
          process.exitCode = 1;
        }),
      ),
```
new_str:
```ts
      Effect.catchAll((error) =>
        Effect.sync(() => {
          const message = error instanceof Error ? error.message : String(error);
          process.stderr.write(`${message}\n`);
          process.exitCode = 1;
        }),
      ),
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/set-catalog/build.test.ts && pnpm --filter scripts typecheck
# Expected RED before Edit 4.1: FAIL typecheck because fresh is now an Effect.
# Expected GREEN after Edits 4.1-4.2: PASS.
```

### Commit
```bash
git add scripts/commands/set-catalog.ts && git commit -m "fix(scripts): surface duplicate set catalog live codes" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 5: Keying card normalizer output by TCGdex ids ✅
**Files:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`, `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`, `apps/ingest/src/transform/card-normalizer/sink.ts`

### Edit 5.1: Update normalizer test expectations and add duplicate guard coverage
**File:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`
old_str:
```ts
      docId: "SSP",
```
new_str:
```ts
      docId: "sv08",
```

### Edit 5.2: Update card doc id expectations in normalizer tests
**File:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`
old_str:
```ts
      docId: "SSP-076",
```
new_str:
```ts
      docId: "sv08-076",
```

### Edit 5.3: Replace padding behavior tests with TCGdex-key behavior tests
**File:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`
old_str:
```ts
  it("pads card localId to the set's paddingWidth when building docId", async () => {
    const items = [
      makeSetRow({
        metadata: {
          cardCount: 25,
          era: "swsh",
          liveCode: "MEP",
          name: "MEP Black Star Promos",
          paddingWidth: 3,
          releaseDate: null,
          tcgdexId: "mep",
        },
        row_id: "tcgdex:set:mep:run1",
        source_item_id: "set:mep",
        title: "MEP Black Star Promos",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          hp: 150,
          liveCode: "MEP",
          localId: "66",
          name: "Tyrantrum",
          setId: "mep",
          setName: "MEP Black Star Promos",
        },
        row_id: "tcgdex:mep-66:run1",
        source_item_id: "mep-66",
        title: "Tyrantrum",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({ docId: "MEP-066", liveCode: "MEP", localId: "66" });
  });

  it("does not re-pad an already-padded localId (padding-duplicate collapse)", async () => {
```
new_str:
```ts
  it("uses tcgdex setId and localId verbatim when building card docId", async () => {
    const items = [
      makeSetRow({
        metadata: {
          cardCount: 25,
          era: "swsh",
          liveCode: "MEP",
          name: "MEP Black Star Promos",
          paddingWidth: 3,
          releaseDate: null,
          tcgdexId: "mep",
        },
        row_id: "tcgdex:set:mep:run1",
        source_item_id: "set:mep",
        title: "MEP Black Star Promos",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          hp: 150,
          liveCode: "MEP",
          localId: "66",
          name: "Tyrantrum",
          setId: "mep",
          setName: "MEP Black Star Promos",
        },
        row_id: "tcgdex:mep-66:run1",
        source_item_id: "mep-66",
        title: "Tyrantrum",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({ docId: "mep-66", liveCode: "MEP", localId: "66" });
  });

  it("does not collapse distinct TCGdex localIds that differ by padding", async () => {
```

### Edit 5.4: Update duplicate localId expected ids
**File:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`
old_str:
```ts
    expect(docIds).toEqual(["MEP-066", "MEP-066"]);
```
new_str:
```ts
    expect(docIds).toEqual(["mep-66", "mep-066"]);
```

### Edit 5.5: Replace missing set failure with duplicate live-code guard
**File:** `apps/ingest/src/transform/card-normalizer/__tests__/pass-normalize.test.ts`
old_str:
```ts
  it("fails loudly when a card's set is missing from the batch (no silent padding default)", async () => {
    const items = [
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "XYZ",
          localId: "1",
          name: "Orphan Card",
          setId: "xyz",
          setName: "Missing Set",
        },
        row_id: "tcgdex:xyz-1:run1",
        source_item_id: "xyz-1",
        title: "Orphan Card",
      }),
    ];

    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("IncompleteMetadataError");
    expect(s).toContain("paddingWidth");
  });
```
new_str:
```ts
  it("fails loudly when two playable sets share a liveCode", async () => {
    const items = [
      makeSetRowFor("30C", "30th", "30th Anniversary"),
      makeSetRowFor("30C", "30th-c", "30th Anniversary Classic Collection"),
    ];

    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("DuplicateLiveCodeError");
    expect(s).toContain("30C");
    expect(s).toContain("30th-c");
  });

  it("allows cardCount 0 companion sets with duplicate liveCode", async () => {
    const companion = makeSetRowFor("30C", "30th-c", "30th Anniversary Classic Collection");
    const metadata = companion.metadata;
    const companionZero = typeof metadata === "object" && metadata !== null
      ? { ...companion, metadata: { ...metadata, cardCount: 0 } }
      : companion;
    const result = await Effect.runPromise(normalizePass.execute([
      makeSetRowFor("30C", "30th", "30th Anniversary"),
      companionZero,
    ], STUB_CTX));
    expect(result.filter((r) => r.collection === "sets").map((r) => r.docId)).toEqual(["30th", "30th-c"]);
  });
```

### Edit 5.6: Replace normalizer implementation imports and doc-id logic
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
import { cardDocId, DEFAULT_PADDING_WIDTH, tokenize } from "@pokedojo/logic";
```
new_str:
```ts
import { cardDocId, DEFAULT_PADDING_WIDTH, DuplicateLiveCodeError, tokenize } from "@pokedojo/logic";
```

### Edit 5.7: Drop padding input from normalizeCard and key by setId
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
function normalizeCard(
  row: RawItemRow,
  paddingWidthByLiveCode: ReadonlyMap<string, number>,
): Effect.Effect<NormalizedCardDoc, IncompleteMetadataError | MalformedMetadataError> {
```
new_str:
```ts
function normalizeCard(
  row: RawItemRow,
): Effect.Effect<NormalizedCardDoc, IncompleteMetadataError | MalformedMetadataError> {
```

### Edit 5.8: Remove missing paddingWidth failure
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
    const paddingWidth = paddingWidthByLiveCode.get(liveCode);
    if (paddingWidth === undefined) {
      missing.push("paddingWidth");
      return yield* Effect.fail(
        new IncompleteMetadataError({ missingFields: missing, rowId: row.row_id }),
      );
    }

    return {
```
new_str:
```ts
    return {
```

### Edit 5.9: Use TCGdex card doc id
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
      docId: cardDocId(liveCode, localId, paddingWidth),
```
new_str:
```ts
      docId: cardDocId(setId, localId),
```

### Edit 5.10: Use TCGdex set doc id
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
      docId: liveCode,
```
new_str:
```ts
      docId: tcgdexId,
```

### Edit 5.11: Add playable live-code uniqueness helper
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
function toRecord(value: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = v;
  }
  return out;
}
```
new_str:
```ts
function assertUniquePlayableLiveCodes(
  sets: readonly NormalizedSetDoc[],
): Effect.Effect<void, DuplicateLiveCodeError> {
  return Effect.gen(function* () {
    const byLiveCode = new Map<string, string[]>();
    for (const set of sets) {
      if (set.cardCount <= 0) continue;
      const ids = byLiveCode.get(set.liveCode) ?? [];
      ids.push(set.tcgdexId);
      byLiveCode.set(set.liveCode, ids);
    }
    for (const [liveCode, tcgdexIds] of byLiveCode) {
      if (tcgdexIds.length > 1) {
        return yield* Effect.fail(new DuplicateLiveCodeError({ liveCode, tcgdexIds: tcgdexIds.sort() }));
      }
    }
  });
}

function toRecord(value: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = v;
  }
  return out;
}
```

### Edit 5.12: Replace two-pass padding index with normalized sets plus guard
**File:** `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`
old_str:
```ts
      // First pass: normalize set rows and index each set's paddingWidth by
      // liveCode so card rows can pad their localId to the set's canonical
      // width. Card rows do not carry paddingWidth (only set rows do).
      const paddingWidthByLiveCode = new Map<string, number>();
      for (const row of items) {
        if (row.content_type === "set") {
          const setDoc = yield* normalizeSet(row);
          paddingWidthByLiveCode.set(setDoc.liveCode, setDoc.paddingWidth);
          results.push(setDoc);
        }
      }

      // Second pass: normalize card rows with the resolved paddingWidth.
      for (const row of items) {
        if (row.content_type === "card") {
          results.push(yield* normalizeCard(row, paddingWidthByLiveCode));
        }
```
new_str:
```ts
      // First pass: normalize set rows, then fail on playable live-code duplicates.
      const setDocs: NormalizedSetDoc[] = [];
      for (const row of items) {
        if (row.content_type === "set") {
          const setDoc = yield* normalizeSet(row);
          setDocs.push(setDoc);
          results.push(setDoc);
        }
      }
      yield* assertUniquePlayableLiveCodes(setDocs);

      // Second pass: normalize card rows by their TCGdex identity.
      for (const row of items) {
        if (row.content_type === "card") {
          results.push(yield* normalizeCard(row));
        }
```

### Edit 5.13: Update sink documentation for new ids
**File:** `apps/ingest/src/transform/card-normalizer/sink.ts`
old_str:
```ts
 * Collections: `cards` (doc ID: {LIVE_CODE}-{localId}) and `sets` (doc ID: {liveCode})
```
new_str:
```ts
 * Collections: `cards` (doc ID: {tcgdexId}-{localId}) and `sets` (doc ID: {tcgdexId})
```

### Test
```bash
pnpm --filter @pokedojo/ingest test -- src/transform/card-normalizer/__tests__/pass-normalize.test.ts
# Expected RED before Edits 5.6-5.12: FAIL because doc ids still use liveCode/padding and duplicate playable liveCode does not fail.
# Expected GREEN after Edits 5.6-5.13: PASS.
```

### Commit
```bash
git add apps/ingest/src/transform/card-normalizer && git commit -m "feat(ingest): normalize cards under tcgdex doc ids" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 6: Adding AmbiguousLiveCodeError to card read interfaces ✅
**Files:** `packages/logic/src/card-registry/types.ts`, `packages/logic/src/card-registry/repository.ts`, `packages/logic/src/card-registry/resolver.ts`, `packages/logic/src/card-registry/set-mapping.ts`, `packages/logic/src/card-registry/index.ts`, `packages/db/src/queries/card-search.ts`

### Edit 6.1: Add AmbiguousLiveCodeError type and registry union
**File:** `packages/logic/src/card-registry/types.ts`
old_str:
```ts
/** Error when a card reference cannot be found in the registry */
export interface CardNotFoundError {
  readonly _tag: "CardNotFoundError";
  readonly message: string;
  readonly ref: CardReference;
}
```
new_str:
```ts
/** Error when a TCG Live set code maps to multiple playable TCGdex sets. */
export interface AmbiguousLiveCodeError {
  readonly _tag: "AmbiguousLiveCodeError";
  readonly liveCode: string;
  readonly message: string;
  readonly tcgdexIds: readonly string[];
}

/** Error when a card reference cannot be found in the registry */
export interface CardNotFoundError {
  readonly _tag: "CardNotFoundError";
  readonly message: string;
  readonly ref: CardReference;
}
```

### Edit 6.2: Include AmbiguousLiveCodeError in registry errors
**File:** `packages/logic/src/card-registry/types.ts`
old_str:
```ts
export type CardRegistryError = CardNotFoundError | SetNotFoundError;
```
new_str:
```ts
export type CardRegistryError = AmbiguousLiveCodeError | CardNotFoundError | SetNotFoundError;
```

### Edit 6.3: Add AmbiguousLiveCodeError to repository imports and unions
**File:** `packages/logic/src/card-registry/repository.ts`
old_str:
```ts
import type {
  CardNotFoundError,
  CardReference,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "./types.js";
```
new_str:
```ts
import type {
  AmbiguousLiveCodeError,
  CardNotFoundError,
  CardReference,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "./types.js";
```

### Edit 6.4: Add AmbiguousLiveCodeError to getCard and getSetByLiveCode
**File:** `packages/logic/src/card-registry/repository.ts`
old_str:
```ts
  readonly getCard: (
    ref: CardReference,
  ) => Effect.Effect<ResolvedCard, CardNotFoundError | RepositoryError>;
```
new_str:
```ts
  readonly getCard: (
    ref: CardReference,
  ) => Effect.Effect<ResolvedCard, AmbiguousLiveCodeError | CardNotFoundError | RepositoryError>;
```

### Edit 6.5: Add AmbiguousLiveCodeError to set lookup
**File:** `packages/logic/src/card-registry/repository.ts`
old_str:
```ts
  readonly getSetByLiveCode: (
    liveCode: string,
  ) => Effect.Effect<SetInfo, RepositoryError | SetNotFoundError>;
```
new_str:
```ts
  readonly getSetByLiveCode: (
    liveCode: string,
  ) => Effect.Effect<SetInfo, AmbiguousLiveCodeError | RepositoryError | SetNotFoundError>;
```

### Edit 6.6: Thread AmbiguousLiveCodeError through resolver
**File:** `packages/logic/src/card-registry/resolver.ts`
old_str:
```ts
import type { CardNotFoundError, CardReference, ResolvedCard } from "./types.js";
```
new_str:
```ts
import type { AmbiguousLiveCodeError, CardNotFoundError, CardReference, ResolvedCard } from "./types.js";
```

### Edit 6.7: Update resolver error unions
**File:** `packages/logic/src/card-registry/resolver.ts`
old_str:
```ts
): Effect.Effect<ResolvedCard, CardNotFoundError | RepositoryError, CardRepository> {
```
new_str:
```ts
): Effect.Effect<ResolvedCard, AmbiguousLiveCodeError | CardNotFoundError | RepositoryError, CardRepository> {
```

### Edit 6.8: Update resolveAll error union
**File:** `packages/logic/src/card-registry/resolver.ts`
old_str:
```ts
): Effect.Effect<readonly ResolvedCard[], CardNotFoundError | RepositoryError, CardRepository> {
```
new_str:
```ts
): Effect.Effect<readonly ResolvedCard[], AmbiguousLiveCodeError | CardNotFoundError | RepositoryError, CardRepository> {
```

### Edit 6.9: Thread AmbiguousLiveCodeError through set mapping
**File:** `packages/logic/src/card-registry/set-mapping.ts`
old_str:
```ts
import type { SetInfo, SetNotFoundError } from "./types.js";
```
new_str:
```ts
import type { AmbiguousLiveCodeError, SetInfo, SetNotFoundError } from "./types.js";
```

### Edit 6.10: Update fromLiveCode error union
**File:** `packages/logic/src/card-registry/set-mapping.ts`
old_str:
```ts
): Effect.Effect<SetInfo, RepositoryError | SetNotFoundError, CardRepository> {
```
new_str:
```ts
): Effect.Effect<SetInfo, AmbiguousLiveCodeError | RepositoryError | SetNotFoundError, CardRepository> {
```

### Edit 6.11: Export AmbiguousLiveCodeError
**File:** `packages/logic/src/card-registry/index.ts`
old_str:
```ts
  CardAbility,
  CardAttack,
  CardNotFoundError,
```
new_str:
```ts
  AmbiguousLiveCodeError,
  CardAbility,
  CardAttack,
  CardNotFoundError,
```

### Edit 6.12: Add AmbiguousLiveCodeError to CardSearch query errors and liveCode field
**File:** `packages/db/src/queries/card-search.ts`
old_str:
```ts
import type { CardReference } from "@pokedojo/logic";
```
new_str:
```ts
import type { AmbiguousLiveCodeError, CardReference } from "@pokedojo/logic";
```

### Edit 6.13: Update CardSearchQueryError union
**File:** `packages/db/src/queries/card-search.ts`
old_str:
```ts
export type CardSearchQueryError = FirestoreInfraError;
```
new_str:
```ts
export type CardSearchQueryError = AmbiguousLiveCodeError | FirestoreInfraError;
```

### Edit 6.14: Add liveCode to CardSearchResult
**File:** `packages/db/src/queries/card-search.ts`
old_str:
```ts
  readonly localId: null | string;
  readonly name: string;
```
new_str:
```ts
  readonly liveCode: null | string;
  readonly localId: null | string;
  readonly name: string;
```

### Test
```bash
pnpm --filter @pokedojo/logic typecheck && pnpm --filter @pokedojo/db typecheck
# Expected RED before downstream implementation: typecheck may expose missing consumers.
# Expected GREEN after Tasks 7-8: PASS.
```

### Commit
```bash
git add packages/logic/src/card-registry packages/db/src/queries/card-search.ts && git commit -m "feat(logic): expose ambiguous live code errors" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 7: Resolving repository live refs through playable set queries ✅
**Files:** `packages/db/src/queries/card-repository-firestore.test.ts`, `packages/db/src/queries/card-repository-firestore.ts`

### Edit 7.1: Rewrite repository tests to use TCGdex card ids and live-code set queries
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
function buildMockDb(options: {
  cardDocs?: Record<string, Record<string, unknown>>;
  queryResults?: Record<string, unknown>[];
  setDocs?: Record<string, Record<string, unknown>>;
}) {
```
new_str:
```ts
function buildMockDb(options: {
  cardDocs?: Record<string, Record<string, unknown>>;
  queryResults?: Record<string, unknown>[];
  setDocs?: Record<string, Record<string, unknown>>;
  setQueryResults?: Record<string, unknown>[];
}) {
```

### Edit 7.2: Add setQueryResults destructuring in mock
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
  const { cardDocs = {}, queryResults, setDocs = {} } = options;
```
new_str:
```ts
  const { cardDocs = {}, queryResults, setDocs = {}, setQueryResults } = options;
```

### Edit 7.3: Make set where queries return playable-set fixtures
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
      where: vi.fn().mockImplementation(function makeQuery(): unknown {
        const query = {
          get: vi.fn().mockResolvedValue({
            docs: (queryResults ?? []).map((data, i) => ({
              data: () => data,
              exists: true,
              id: (data as any).docId ?? `doc-${i}`,
            })),
            empty: (queryResults ?? []).length === 0,
          }),
          where: vi.fn().mockImplementation(() => query),
        };
        return query;
      }),
```
new_str:
```ts
      where: vi.fn().mockImplementation(function makeQuery(): unknown {
        const rows = collectionName === "sets" ? (setQueryResults ?? []) : (queryResults ?? []);
        const query = {
          get: vi.fn().mockResolvedValue({
            docs: rows.map((data, i) => ({
              data: () => data,
              exists: true,
              id: (data as any).docId ?? `doc-${i}`,
            })),
            empty: rows.length === 0,
          }),
          where: vi.fn().mockImplementation(() => query),
        };
        return query;
      }),
```

### Edit 7.4: Update first getCard fixture ids
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
          "SSP-076": {
```
new_str:
```ts
          "sv08-076": {
```

### Edit 7.5: Replace direct set doc with set query fixture in first getCard test
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
        setDocs: {
          SSP: {
            liveCode: "SSP",
            name: "Surging Sparks",
            paddingWidth: 3,
            releaseDate: "2024-11-08",
            tcgdexId: "sv08",
          },
        },
```
new_str:
```ts
        setQueryResults: [{
          docId: "sv08",
          liveCode: "SSP",
          name: "Surging Sparks",
          paddingWidth: 3,
          releaseDate: "2024-11-08",
          tcgdexId: "sv08",
        }],
```

### Edit 7.6: Add ambiguous live-code test
**File:** `packages/db/src/queries/card-repository-firestore.test.ts`
old_str:
```ts
    it("fails with CardNotFoundError when card doc missing", async () => {
```
new_str:
```ts
    it("fails with AmbiguousLiveCodeError when a playable live code maps to multiple sets", async () => {
      const db = buildMockDb({
        setQueryResults: [
          { docId: "30th", liveCode: "30C", name: "30th", paddingWidth: 3, tcgdexId: "30th" },
          { docId: "30th-c", liveCode: "30C", name: "Classic", paddingWidth: 3, tcgdexId: "30th-c" },
        ],
      });

      const repo = makeCardRepository(db);
      const exit = await Effect.runPromiseExit(repo.getCard({ collectorNumber: "1", setCode: "30C" }));

      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        const err = (exit.cause as any)?.error ?? (exit.cause as any)?.failure;
        expect(err?._tag).toBe("AmbiguousLiveCodeError");
        expect(err?.tcgdexIds).toEqual(["30th", "30th-c"]);
      }
    });

    it("fails with CardNotFoundError when card doc missing", async () => {
```

### Edit 7.7: Replace repository implementation import
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
import { cardDocId as canonicalCardDocId, CardRepository as CardRepositoryTag, RepositoryError } from "@pokedojo/logic";
```
new_str:
```ts
import { cardDocId, CardRepository as CardRepositoryTag, padLocalId, RepositoryError } from "@pokedojo/logic";
```

### Edit 7.8: Add playable set resolver helper after repoError
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
const repoError = (operation: string) => (cause: unknown): RepositoryError =>
  new RepositoryError({
    cause,
    message: `Firestore ${operation} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    operation,
  });

export function makeCardRepository(db: FirebaseFirestore.Firestore): CardRepository {
```
new_str:
```ts
const repoError = (operation: string) => (cause: unknown): RepositoryError =>
  new RepositoryError({
    cause,
    message: `Firestore ${operation} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    operation,
  });

function ambiguousLiveCode(liveCode: string, docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]): {
  readonly _tag: "AmbiguousLiveCodeError";
  readonly liveCode: string;
  readonly message: string;
  readonly tcgdexIds: readonly string[];
} {
  const tcgdexIds = docs.map((doc) => {
    const data = doc.data();
    return typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id;
  }).sort();
  return {
    _tag: "AmbiguousLiveCodeError" as const,
    liveCode,
    message: `Set data conflict — TCG Live code ${liveCode} maps to ${tcgdexIds.join(", ")}`,
    tcgdexIds,
  };
}

function queryPlayableSets(
  db: FirebaseFirestore.Firestore,
  liveCode: string,
  operation: string,
): Effect.Effect<readonly FirebaseFirestore.QueryDocumentSnapshot[], RepositoryError> {
  return Effect.tryPromise({
    catch: repoError(operation),
    try: () => db.collection(SETS_COLLECTION)
      .where("liveCode", "==", liveCode)
      .where("cardCount", ">", 0)
      .get()
      .then((snap) => snap.docs),
  });
}

export function makeCardRepository(db: FirebaseFirestore.Firestore): CardRepository {
```

### Edit 7.9: Replace getCard set doc lookup and doc id construction
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
        const setDoc = yield* Effect.tryPromise({
          catch: repoError("getCard.setLookup"),
          try: () => db.collection(SETS_COLLECTION).doc(ref.setCode).get(),
        });

        const setDataRaw = setDoc.exists ? setDoc.data() : undefined;
        const paddingWidth =
          setDataRaw !== undefined && typeof setDataRaw.paddingWidth === "number"
            ? setDataRaw.paddingWidth
            : 3;

        const docId = cardDocId(ref.setCode, ref.collectorNumber, paddingWidth);
```
new_str:
```ts
        const setDocs = yield* queryPlayableSets(db, ref.setCode, "getCard.setLookup");
        if (setDocs.length === 0) {
          return yield* Effect.fail({
            _tag: "CardNotFoundError" as const,
            message: `Set ${ref.setCode} not found`,
            ref,
          } satisfies CardNotFoundError);
        }
        if (setDocs.length > 1) {
          return yield* Effect.fail(ambiguousLiveCode(ref.setCode, setDocs));
        }

        const setDoc = setDocs[0]!;
        const setDataRaw = setDoc.data();
        const paddingWidth = typeof setDataRaw.paddingWidth === "number" ? setDataRaw.paddingWidth : 3;
        const tcgdexId = typeof setDataRaw.tcgdexId === "string" ? setDataRaw.tcgdexId : setDoc.id;

        const docId = cardDocId(tcgdexId, padLocalId(ref.collectorNumber, paddingWidth));
```

### Edit 7.10: Use card liveCode/localId fields in getCardsByName
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
            const parts = doc.id.split("-");
            const setCode = parts[0] ?? "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(parts.slice(1).join("-"));
```
new_str:
```ts
            const setCode = typeof data.liveCode === "string" ? data.liveCode : "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(typeof data.localId === "string" ? data.localId : "");
```

### Edit 7.11: Replace getSetByLiveCode direct doc lookup
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
        const snap = yield* Effect.tryPromise({
          catch: repoError("getSetByLiveCode"),
          try: () => db.collection(SETS_COLLECTION).doc(liveCode).get(),
        });

        if (!snap.exists) {
```
new_str:
```ts
        const docs = yield* queryPlayableSets(db, liveCode, "getSetByLiveCode");

        if (docs.length === 0) {
```

### Edit 7.12: Handle ambiguous set lookup and assign snap
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
        const data = snap.data() ?? {};
        return {
```
new_str:
```ts
        if (docs.length > 1) {
          return yield* Effect.fail(ambiguousLiveCode(liveCode, docs));
        }

        const snap = docs[0]!;
        const data = snap.data() ?? {};
        return {
```

### Edit 7.13: Use card fields in getStandardPrintsByName
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
            const parts = doc.id.split("-");
            const setCode = parts[0] ?? "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(parts.slice(1).join("-"));
```
new_str:
```ts
            const setCode = typeof data.liveCode === "string" ? data.liveCode : "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(typeof data.localId === "string" ? data.localId : "");
```

### Edit 7.14: Remove local cardDocId helper
**File:** `packages/db/src/queries/card-repository-firestore.ts`
old_str:
```ts
function cardDocId(setCode: string, collectorNumber: string, paddingWidth: number): string {
  return canonicalCardDocId(setCode, collectorNumber, paddingWidth);
}

```
new_str:
```ts
```

### Test
```bash
pnpm --filter @pokedojo/db test -- src/queries/card-repository-firestore.test.ts
# Expected RED before Edits 7.7-7.14: FAIL because repository reads sets/{liveCode} and cards/{liveCode}-{localId}.
# Expected GREEN after Edits 7.7-7.14: PASS.
```

### Commit
```bash
git add packages/db/src/queries/card-repository-firestore.ts packages/db/src/queries/card-repository-firestore.test.ts && git commit -m "feat(db): resolve repository live refs through set queries" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 8: Resolving CardSearch live refs through playable set queries ✅
**Files:** `packages/db/src/queries/card-search-firestore.test.ts`, `packages/db/src/queries/card-search-firestore.ts`

Checked `packages/db/src/queries/card-search.ts`, `card-classifier-firestore.ts`, `card-functions-firestore.ts`, `card-function-classifier-firestore.ts`, `card-function-search-live.ts`, `card-function-reclassify-firestore.ts`, and `set-catalog-firestore.ts`. Only `card-search.ts` needs the interface change from Task 6; the other files either read ids supplied by callers or list set docs without assuming set doc ids.

### Edit 8.1: Replace CardSearch import aliases
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
  cardDocId as canonicalCardDocId,
  cardImageUrl,
  DEFAULT_PADDING_WIDTH,
```
new_str:
```ts
  cardDocId,
  cardImageUrl,
  DEFAULT_PADDING_WIDTH,
```

### Edit 8.2: Import padLocalId
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
  isSelfHostedSetId,
```
new_str:
```ts
  isSelfHostedSetId,
  padLocalId,
```

### Edit 8.3: Add playable set resolver helpers
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------
```
new_str:
```ts
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

interface PlayableSetDoc {
  readonly liveCode: string;
  readonly paddingWidth: number;
  readonly tcgdexId: string;
}

function ambiguousLiveCode(liveCode: string, docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]) {
  const tcgdexIds = docs.map((doc) => {
    const data = doc.data();
    return typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id;
  }).sort();
  return {
    _tag: "AmbiguousLiveCodeError" as const,
    liveCode,
    message: `Set data conflict — TCG Live code ${liveCode} maps to ${tcgdexIds.join(", ")}`,
    tcgdexIds,
  };
}

function playableSetFromDoc(doc: FirebaseFirestore.QueryDocumentSnapshot): PlayableSetDoc {
  const data = doc.data();
  return {
    liveCode: typeof data.liveCode === "string" ? data.liveCode : doc.id,
    paddingWidth: typeof data.paddingWidth === "number" ? data.paddingWidth : DEFAULT_PADDING_WIDTH,
    tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id,
  };
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------
```

### Edit 8.4: Replace getByRef set doc lookup with live query
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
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
```
new_str:
```ts
        const setSnap = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardSearch.getByRef.setLookup", err),
          try: () => db.collection(SETS_COLLECTION)
            .where("liveCode", "==", ref.setCode)
            .where("cardCount", ">", 0)
            .get(),
        });
        if (setSnap.docs.length === 0) return null;
        if (setSnap.docs.length > 1) return yield* Effect.fail(ambiguousLiveCode(ref.setCode, setSnap.docs));
        const set = playableSetFromDoc(setSnap.docs[0]!);

        const docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth));
```

### Edit 8.5: Replace getByRefs set lookups and padding map
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
        const setSnaps = yield* Effect.all(
          uniqueSetCodes.map((setCode) =>
            Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.setLookup", err),
              try: () => db.collection(SETS_COLLECTION).doc(setCode).get(),
            }).pipe(Effect.map((snap) => ({ setCode, snap }))),
          ),
          { concurrency: "unbounded" },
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
```
new_str:
```ts
        const setSnaps = yield* Effect.all(
          uniqueSetCodes.map((setCode) =>
            Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.setLookup", err),
              try: () => db.collection(SETS_COLLECTION)
                .where("liveCode", "==", setCode)
                .where("cardCount", ">", 0)
                .get(),
            }).pipe(Effect.map((snap) => ({ setCode, snap }))),
          ),
          { concurrency: "unbounded" },
        );

        const setsByLiveCode = new Map<string, PlayableSetDoc>();
        for (const { setCode, snap } of setSnaps) {
          if (snap.docs.length === 0) continue;
          if (snap.docs.length > 1) return yield* Effect.fail(ambiguousLiveCode(setCode, snap.docs));
          setsByLiveCode.set(setCode, playableSetFromDoc(snap.docs[0]!));
        }
```

### Edit 8.6: Build doc ids from TCGdex set ids in getByRefs
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
            const docId = cardDocId(
              ref.setCode,
              ref.collectorNumber,
              paddingBySet.get(ref.setCode) ?? DEFAULT_PADDING_WIDTH,
            );
```
new_str:
```ts
            const set = setsByLiveCode.get(ref.setCode);
            if (set === undefined) return Effect.succeed({ exists: false });
            const docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth));
```

### Edit 8.7: Remove local helper
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
function cardDocId(setCode: string, collectorNumber: string, paddingWidth: number): string {
  return canonicalCardDocId(setCode, collectorNumber, paddingWidth);
}

```
new_str:
```ts
```

### Edit 8.8: Add liveCode to search results
**File:** `packages/db/src/queries/card-search-firestore.ts`
old_str:
```ts
    image: resolveCardImage(data.setId, data.localId, data.image),
    localId: typeof data.localId === "string" ? data.localId : null,
```
new_str:
```ts
    image: resolveCardImage(data.setId, data.localId, data.image),
    liveCode: typeof data.liveCode === "string" ? data.liveCode : null,
    localId: typeof data.localId === "string" ? data.localId : null,
```

### Edit 8.9: Update getByRef test fixture to new ids
**File:** `packages/db/src/queries/card-search-firestore.test.ts`
old_str:
```ts
        { "SSP-076": CHARIZARD_EX },
        { SSP: { liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3 } },
```
new_str:
```ts
        { "sv08-076": { ...CHARIZARD_EX, liveCode: "SSP", localId: "076", setId: "sv08" } },
        { SSP: { cardCount: 252, liveCode: "SSP", name: "Surging Sparks", paddingWidth: 3, tcgdexId: "sv08" } },
```

### Edit 8.10: Add CardSearch ambiguous test
**File:** `packages/db/src/queries/card-search-firestore.test.ts`
old_str:
```ts
    it("returns null when the card does not exist", async () => {
```
new_str:
```ts
    it("fails when the live code maps to multiple playable sets", async () => {
      const db = buildMockDb(
        [],
        {},
        {
          "doc-0": { cardCount: 128, liveCode: "30C", paddingWidth: 3, tcgdexId: "30th" },
          "doc-1": { cardCount: 30, liveCode: "30C", paddingWidth: 3, tcgdexId: "30th-c" },
        },
      );
      const search = makeCardSearch(db);

      const exit = await Effect.runPromiseExit(search.getByRef({ collectorNumber: "1", setCode: "30C" }));

      expect(exit._tag).toBe("Failure");
    });

    it("returns null when the card does not exist", async () => {
```

### Test
```bash
pnpm --filter @pokedojo/db test -- src/queries/card-search-firestore.test.ts
# Expected RED before Edits 8.1-8.8: FAIL because CardSearch reads sets/{liveCode} and cards/{liveCode}-{localId}.
# Expected GREEN after Edits 8.1-8.10 plus mock adjustment for chained set where queries: PASS.
```

### Commit
```bash
git add packages/db/src/queries/card-search.ts packages/db/src/queries/card-search-firestore.ts packages/db/src/queries/card-search-firestore.test.ts && git commit -m "feat(db): resolve card search refs through set queries" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 9: Adding Firestore composite index for playable live-code lookup ✅
**Files:** `infra/ingest.ts`

> **Superseded:** the `cardCount > 0` filter was replaced by the parent-prefix rule (`live-addressable.ts`); the read path is a single-field `where("liveCode","==")` and this composite index was removed. Do not re-add it.

### Edit 9.1: Add sets liveCode/cardCount composite index
**File:** `infra/ingest.ts`
old_str:
```ts
    new gcp.firestore.Index("ingest-runs-source-started", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "source", order: "ASCENDING" },
            { fieldPath: "startedAt", order: "DESCENDING" },
        ],
    });

    // Used by stale-unit-sweeper: status == "failed" AND completedAt >= cutoff
```
new_str:
```ts
    new gcp.firestore.Index("ingest-runs-source-started", {
        project,
        database: "(default)",
        collection: "ingest_runs",
        fields: [
            { fieldPath: "source", order: "ASCENDING" },
            { fieldPath: "startedAt", order: "DESCENDING" },
        ],
    });

    new gcp.firestore.Index("sets-liveCode-cardCount", {
        project,
        database: "(default)",
        collection: "sets",
        fields: [
            { fieldPath: "liveCode", order: "ASCENDING" },
            { fieldPath: "cardCount", order: "ASCENDING" },
        ],
    });

    // Used by stale-unit-sweeper: status == "failed" AND completedAt >= cutoff
```

### Test
```bash
pnpm --filter infra typecheck
# Expected GREEN: PASS.
```

### Commit
```bash
git add infra/ingest.ts && git commit -m "feat(infra): index playable set live-code lookups" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 10: Re-keying article route card maps without refKeyFromDocId ✅
**Files:** `apps/web/app/routes/articles.$slug.tsx`

### Edit 10.1: Remove refKeyFromDocId import
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
import { parseDecklist, refKeyFromDocId, toDecklist } from "@pokedojo/logic";
```
new_str:
```ts
import { parseDecklist, toDecklist } from "@pokedojo/logic";
```

### Edit 10.2: Add decklist error to loader data
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
interface ArticleData {
```
new_str:
```ts
interface ArticleLoaderData {
  readonly article: ArticleData;
  readonly decklistCards: Record<string, CardFace>;
  readonly decklistError: null | string;
}

interface ArticleData {
```

### Edit 10.3: Catch ambiguous live code and build keys from card fields
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    const results = yield* search.getByRefs(uniqueRefs);
    const cards: Record<string, CardFace> = {};
    for (const r of results) {
      const key = refKeyFromDocId(r.docId);
      if (key !== null) cards[key] = r;
    }
    return { decklistCards: cards };
  });

  const { decklistCards } = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
```
new_str:
```ts
  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    const results = yield* search.getByRefs(uniqueRefs);
    const cards: Record<string, CardFace> = {};
    for (const r of results) {
      if (r.liveCode !== null && r.localId !== null) {
        cards[`${r.liveCode}-${collectorKey(r.localId)}`] = r;
      }
    }
    return { decklistCards: cards, decklistError: null } satisfies Pick<ArticleLoaderData, "decklistCards" | "decklistError">;
  }).pipe(
    Effect.catchTag("AmbiguousLiveCodeError", () =>
      Effect.succeed({
        decklistCards: {},
        decklistError: "Set data conflict — a TCG Live set code maps to more than one set.",
      } satisfies Pick<ArticleLoaderData, "decklistCards" | "decklistError">),
    ),
  );

  const { decklistCards, decklistError } = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
```

### Edit 10.4: Return decklistError
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
    { article, decklistCards },
```
new_str:
```ts
    { article, decklistCards, decklistError },
```

### Edit 10.5: Render inline Callout for decklist errors
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
export default function ArticleDetail() {
  const { article } = useLoaderData<typeof loader>();
```
new_str:
```ts
export default function ArticleDetail() {
  const { article, decklistError } = useLoaderData<typeof loader>();
```

### Edit 10.6: Insert Callout before article content
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```tsx
        {/* Article Content */}
        <article className="prose prose-invert max-w-none">
```
new_str:
```tsx
        {decklistError !== null ? (
          <Callout className="mb-6" title="Set data conflict" variant="error">
            {decklistError}
          </Callout>
        ) : null}

        {/* Article Content */}
        <article className="prose prose-invert max-w-none">
```

### Edit 10.7: Add collector key helper before loader
**File:** `apps/web/app/routes/articles.$slug.tsx`
old_str:
```ts
export const loader = async ({ params }: LoaderFunctionArgs) => {
```
new_str:
```ts
function collectorKey(localId: string): string {
  return /^\d+$/.test(localId) ? localId.replace(/^0+/, "") || "0" : localId;
}

export const loader = async ({ params }: LoaderFunctionArgs) => {
```

### Test
```bash
pnpm --filter web typecheck
# Expected RED before Task 8 and Edit 10.1: FAIL because refKeyFromDocId is removed and liveCode is not on CardSearchResult.
# Expected GREEN after Task 8 and Edits 10.1-10.7: PASS.
```

### Commit
```bash
git add 'apps/web/app/routes/articles.$slug.tsx' && git commit -m "fix(web): map article cards from live code fields" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 11: Updating scripts for TCGdex card ids ✅
**Files:** `scripts/commands/audit-kata.ts`, `scripts/classify-cards.ts`, `apps/ingest/src/scripts/run-card-normalizer.ts`, `apps/ingest/src/scripts/embed-cards.ts`, `apps/ingest/src/scripts/reorg-card-images.ts`

Checked script behavior:
- `apps/ingest/src/scripts/run-card-normalizer.ts`: no direct card id construction; it invokes `normalizePass`, so no edit needed.
- `apps/ingest/src/scripts/embed-cards.ts`: reads Firestore doc ids it obtains from Firestore and writes the embeddings blob under those same ids; no edit needed.
- `apps/ingest/src/scripts/reorg-card-images.ts`: builds image coverage keys from `setId` + `localId`, already TCGdex-based; no edit needed.

### Edit 11.1: Drop cardDocId import from audit-kata
**File:** `scripts/commands/audit-kata.ts`
old_str:
```ts
import { cardDocId, CardRepository, extractCardMentions, pickBestPrint } from "@pokedojo/logic";
```
new_str:
```ts
import { CardRepository, extractCardMentions, pickBestPrint } from "@pokedojo/logic";
```

### Edit 11.2: Build matched print display ref from live ref fields
**File:** `scripts/commands/audit-kata.ts`
old_str:
```ts
              const matchedPrintRef = pick
                ? cardDocId(pick.print.ref.setCode, pick.print.ref.collectorNumber, 3)
                : null;
```
new_str:
```ts
              const matchedPrintRef = pick
                ? `${pick.print.ref.setCode}-${pick.print.ref.collectorNumber}`
                : null;
```

### Edit 11.3: Update classify-cards docstring for TCGdex ids
**File:** `scripts/classify-cards.ts`
old_str:
```ts
 * Accepts card IDs (setCode-collectorNumber) and looks up card text
```
new_str:
```ts
 * Accepts card IDs (tcgdexSetId-localId) and looks up card text
```

### Edit 11.4: Update classify-cards usage text
**File:** `scripts/classify-cards.ts`
old_str:
```ts
    console.error("\nCard IDs are in format: {setCode}-{collectorNumber} (e.g. TWM-130, ASC-264)");
```
new_str:
```ts
    console.error("\nCard IDs are Firestore doc ids in format: {tcgdexSetId}-{localId} (e.g. sv06-130, me02.5-264)");
```

### Test
```bash
pnpm --filter scripts typecheck && pnpm --filter @pokedojo/ingest typecheck
# Expected GREEN: PASS.
```

### Commit
```bash
git add scripts/commands/audit-kata.ts scripts/classify-cards.ts && git commit -m "fix(scripts): stop building audit refs with card doc ids" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 12: Mapping ambiguous live-code read errors in web loaders ✅
**Files:** `apps/web/app/routes/toolbelt.deck-check.tsx`, `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`, `apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts`

### Edit 12.1: Import Callout in deck-check
**File:** `apps/web/app/routes/toolbelt.deck-check.tsx`
old_str:
```ts
import { Button, Field, Textarea } from "@pokedojo/ui";
```
new_str:
```ts
import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
```

### Edit 12.2: Preserve ambiguous conflict as an inline action error
**File:** `apps/web/app/routes/toolbelt.deck-check.tsx`
old_str:
```ts
  const cardResults = await runAction(
    program.pipe(Effect.provide(CardRepositoryLive)),
    { spanName: "action.deck-check" },
  );
```
new_str:
```ts
  const actionResult = await runAction(
    program.pipe(
      Effect.map((cards) => ({ _tag: "success" as const, cards })),
      Effect.catchTag("AmbiguousLiveCodeError", () =>
        Effect.succeed({
          _tag: "conflict" as const,
          error: "Set data conflict — a TCG Live set code maps to more than one set.",
        }),
      ),
      Effect.provide(CardRepositoryLive),
    ),
    { spanName: "action.deck-check" },
  );

  if (actionResult._tag === "conflict") {
    return { error: actionResult.error };
  }

  const cardResults = actionResult.cards;
```

### Edit 12.3: Use Callout for deck-check errors
**File:** `apps/web/app/routes/toolbelt.deck-check.tsx`
old_str:
```tsx
          {error && (
            <div className="rounded-lg border border-status-critical/30 bg-status-critical/10 p-4 text-sm text-status-critical">
              {error}
            </div>
          )}
```
new_str:
```tsx
          {error && (
            <Callout title="Unable to check deck" variant="error">
              {error}
            </Callout>
          )}
```

### Edit 12.4: Import Callout in card detail route
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
import { Badge, CardFace } from "@pokedojo/ui";
```
new_str:
```ts
import { Badge, Callout, CardFace } from "@pokedojo/ui";
```

### Edit 12.5: Add conflict data variant
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
export interface CardDetailData {
  card: CardSearchResult;
```
new_str:
```ts
export type CardDetailData = CardDetailConflictData | CardDetailSuccessData;

export interface CardDetailConflictData {
  readonly conflict: true;
  readonly message: string;
}

export interface CardDetailSuccessData {
  readonly conflict?: false;
  card: CardSearchResult;
```

### Edit 12.6: Render card detail conflict Callout
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```tsx
  const { card, legality, related } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-4xl px-6 py-12">
```
new_str:
```tsx
  const data = useLoaderData<typeof loader>();
  if (data.conflict === true) {
    return (
      <div className="container mx-auto max-w-4xl px-6 py-12">
        <Callout title="Set data conflict" variant="error">
          {data.message}
        </Callout>
      </div>
    );
  }
  const { card, legality, related } = data;

  return (
    <div className="container mx-auto max-w-4xl px-6 py-12">
```

### Edit 12.7: Catch ambiguous error in card detail loader
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
  const result = await runLoader(program.pipe(Effect.provide(CardDetailLayer)), {
```
new_str:
```ts
  const result = await runLoader(
    program.pipe(
      Effect.map((value) => ({ _tag: "success" as const, value })),
      Effect.catchTag("AmbiguousLiveCodeError", () =>
        Effect.succeed({
          _tag: "conflict" as const,
          message: "Set data conflict — a TCG Live set code maps to more than one set.",
        }),
      ),
      Effect.provide(CardDetailLayer),
    ), {
```

### Edit 12.8: Return card detail conflict before 404 handling
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
  if (result === null) {
```
new_str:
```ts
  if (result._tag === "conflict") {
    return { conflict: true, message: result.message };
  }

  if (result.value === null) {
```

### Edit 12.9: Update result references after wrapped success
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
  const standard = result.card.regulationMark !== null && result.card.regulationMark >= "H";
  const related = result.related.filter(
```
new_str:
```ts
  const standard = result.value.card.regulationMark !== null && result.value.card.regulationMark >= "H";
  const related = result.value.related.filter(
```

### Edit 12.10: Update returned card after wrapped success
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx`
old_str:
```ts
    card: result.card,
```
new_str:
```ts
    card: result.value.card,
```

### Edit 12.11: Map JSON route ambiguity to an explicit response
**File:** `apps/web/app/routes/cards.$setCode.$collectorNumber[.]json.ts`
old_str:
```ts
  const card = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
    spanName: "loader.card-detail-json",
  });
```
new_str:
```ts
  const card = await runLoader(
    program.pipe(
      Effect.catchTag("AmbiguousLiveCodeError", () => Effect.succeed("ambiguous-live-code" as const)),
      Effect.provide(CardSearchLive),
    ), {
    spanName: "loader.card-detail-json",
  });

  if (card === "ambiguous-live-code") {
    return Response.json(
      { error: "Set data conflict — a TCG Live set code maps to more than one set." },
      { status: 409 },
    );
  }
```

### Test
```bash
pnpm --filter web typecheck
# Expected RED before Edits 12.1-12.11: FAIL or route error mapping absent for AmbiguousLiveCodeError.
# Expected GREEN after Edits 12.1-12.11: PASS.
```

### Commit
```bash
git add apps/web/app/routes && git commit -m "fix(web): render ambiguous live-code conflicts inline" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 13: Adding card-id migration planner and rewrite script ✅
**Files:** `packages/logic/src/card-identity/migration.test.ts`, `packages/logic/src/card-identity/migration.ts`, `packages/logic/src/card-identity/index.ts`, `packages/logic/src/index.ts`, `apps/ingest/src/scripts/migrate-card-ids-to-tcgdex.ts`

### Edit 13.1: Add migration planner tests
**File:** `packages/logic/src/card-identity/migration.test.ts`
old_str:
```ts
```
new_str:
```ts
import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { planCardIdMigration } from "./migration.js";

describe("planCardIdMigration", () => {
  it("maps a card doc to its TCGdex card doc id", async () => {
    const result = await Effect.runPromise(planCardIdMigration("SSP-076", { localId: "076", setId: "sv08" }));
    expect(result).toBe("sv08-076");
  });

  it("fails when setId is missing", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { localId: "076" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("missing-setId");
  });

  it("fails when localId is missing", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { setId: "sv08" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("missing-localId");
  });

  it("fails when setId is blank", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { localId: "076", setId: "" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("unknown-set");
  });
});
```

### Edit 13.2: Add pure migration planner
**File:** `packages/logic/src/card-identity/migration.ts`
old_str:
```ts
```
new_str:
```ts
import { Data, Effect } from "effect";

import { cardDocId } from "./doc-id.js";

export class MigrationMappingError extends Data.TaggedError("MigrationMappingError")<{
  readonly collection: string;
  readonly oldId: string;
  readonly reason: "missing-setId" | "missing-localId" | "unknown-set";
}> {
  override get message(): string {
    return `Cannot map ${this.collection}/${this.oldId}: ${this.reason}`;
  }
}

export function planCardIdMigration(
  oldId: string,
  doc: { readonly localId?: unknown; readonly setId?: unknown },
): Effect.Effect<string, MigrationMappingError> {
  return Effect.gen(function* () {
    if (typeof doc.setId !== "string") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "missing-setId" }));
    }
    if (typeof doc.localId !== "string") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "missing-localId" }));
    }
    if (doc.setId.trim() === "") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "unknown-set" }));
    }
    return cardDocId(doc.setId, doc.localId);
  });
}
```

### Edit 13.3: Export migration planner from card-identity
**File:** `packages/logic/src/card-identity/index.ts`
old_str:
```ts
export { cardDocId, splitCardDocId } from "./doc-id.js";
export { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";
```
new_str:
```ts
export { cardDocId, splitCardDocId } from "./doc-id.js";
export { MigrationMappingError, planCardIdMigration } from "./migration.js";
export { DEFAULT_PADDING_WIDTH, padLocalId } from "./pad.js";
```

### Edit 13.4: Export migration planner from root
**File:** `packages/logic/src/index.ts`
old_str:
```ts
export { cardDocId, padLocalId, splitCardDocId } from "./card-identity/index.js";
```
new_str:
```ts
export { cardDocId, MigrationMappingError, padLocalId, planCardIdMigration, splitCardDocId } from "./card-identity/index.js";
```

### Edit 13.5: Add migration script
**File:** `apps/ingest/src/scripts/migrate-card-ids-to-tcgdex.ts`
old_str:
```ts
```
new_str:
```ts
/**
 * One-shot migration from live-code card/set doc ids to TCGdex card/set doc ids.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --dry-run
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts
 */
import { Storage } from "@google-cloud/storage";
import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { MigrationMappingError, planCardIdMigration } from "@pokedojo/logic";
import { Effect, Logger, LogLevel, Schema } from "effect";

const PAGE_SIZE = 1000;
const BATCH_LIMIT = 450;
const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";

interface Counts {
  rewritten: number;
  skipped: number;
  unmapped: number;
}

interface PendingOp {
  readonly data?: FirebaseFirestore.DocumentData;
  readonly ref: FirebaseFirestore.DocumentReference;
  readonly type: "delete" | "set";
}

const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});

function emptyCounts(): Counts {
  return { rewritten: 0, skipped: 0, unmapped: 0 };
}

function commitBatch(
  db: FirebaseFirestore.Firestore,
  ops: readonly PendingOp[],
): Effect.Effect<void, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Batch commit failed: ${String(cause)}`),
    try: async () => {
      if (ops.length === 0) return;
      const batch = db.batch();
      for (const op of ops) {
        if (op.type === "delete") batch.delete(op.ref);
        else batch.set(op.ref, op.data ?? {}, { merge: true });
      }
      await batch.commit();
    },
  });
}

function readAllDocs(
  db: FirebaseFirestore.Firestore,
  collection: string,
): Effect.Effect<readonly FirebaseFirestore.QueryDocumentSnapshot[], Error> {
  return Effect.gen(function* () {
    const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    for (;;) {
      const query = lastDoc === undefined
        ? db.collection(collection).orderBy("__name__").limit(PAGE_SIZE)
        : db.collection(collection).orderBy("__name__").startAfter(lastDoc).limit(PAGE_SIZE);
      const snap = yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to scan ${collection}: ${String(cause)}`),
        try: () => query.get(),
      });
      if (snap.size === 0) break;
      docs.push(...snap.docs);
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    return docs;
  });
}

function buildCardMap(
  db: FirebaseFirestore.Firestore,
  dryRun: boolean,
): Effect.Effect<{ readonly counts: Counts; readonly map: ReadonlyMap<string, string> }, Error | MigrationMappingError> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "cards");
    const map = new Map<string, string>();
    const counts = emptyCounts();
    for (const doc of docs) {
      const planned = yield* planCardIdMigration(doc.id, doc.data()).pipe(Effect.either);
      if (planned._tag === "Left") {
        counts.unmapped++;
        if (dryRun) return yield* Effect.fail(planned.left);
        yield* Effect.logWarning(`[migrate] skip cards/${doc.id}: ${planned.left.reason}`);
        continue;
      }
      map.set(doc.id, planned.right);
      if (doc.id === planned.right) counts.skipped++;
      else counts.rewritten++;
    }
    return { counts, map };
  });
}

function rewriteSets(
  db: FirebaseFirestore.Firestore,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "sets");
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const data = doc.data();
      const tcgdexId = typeof data.tcgdexId === "string" ? data.tcgdexId : undefined;
      if (tcgdexId === undefined || tcgdexId === "" || tcgdexId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data, ref: db.collection("sets").doc(tcgdexId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

function rewriteMappedCollection(
  db: FirebaseFirestore.Firestore,
  collection: "card_functions" | "card_roles",
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, collection);
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const nextId = map.get(doc.id);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      if (nextId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data: { ...doc.data(), cardId: nextId }, ref: db.collection(collection).doc(nextId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

function rewriteCards(
  db: FirebaseFirestore.Firestore,
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const docs = yield* readAllDocs(db, "cards");
    const counts = emptyCounts();
    let pending: PendingOp[] = [];
    const flush = Effect.gen(function* () {
      const ops = pending;
      pending = [];
      if (!dryRun) yield* commitBatch(db, ops);
    });

    for (const doc of docs) {
      const nextId = map.get(doc.id);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      if (nextId === doc.id) {
        counts.skipped++;
        continue;
      }
      counts.rewritten++;
      pending.push({ data: doc.data(), ref: db.collection("cards").doc(nextId), type: "set" });
      pending.push({ ref: doc.ref, type: "delete" });
      if (pending.length >= BATCH_LIMIT) yield* flush;
    }
    yield* flush;
    return counts;
  });
}

function rewriteEmbeddings(
  map: ReadonlyMap<string, string>,
  dryRun: boolean,
): Effect.Effect<Counts, Error> {
  return Effect.gen(function* () {
    const counts = emptyCounts();
    if (EMBEDDINGS_BUCKET === undefined || EMBEDDINGS_BUCKET === "") {
      counts.skipped++;
      yield* Effect.logWarning("[migrate] EMBEDDINGS_BUCKET is not set; skipping embeddings blob");
      return counts;
    }
    const storage = new Storage();
    const file = storage.bucket(EMBEDDINGS_BUCKET).file(EMBEDDINGS_OBJECT);
    const raw = yield* Effect.tryPromise({
      catch: (cause) => new Error(`Failed to download embeddings: ${String(cause)}`),
      try: async () => {
        const [buf] = await file.download();
        return buf.toString("utf8");
      },
    });
    const parsed = yield* Effect.try({
      catch: (cause) => new Error(`Invalid embeddings JSON: ${String(cause)}`),
      try: (): unknown => JSON.parse(raw),
    });
    const blob = yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
      Effect.mapError((cause) => new Error(`Invalid embeddings blob: ${String(cause)}`)),
    );

    const vectors: Record<string, readonly number[]> = {};
    for (const [oldId, vector] of Object.entries(blob.vectors)) {
      const nextId = map.get(oldId);
      if (nextId === undefined) {
        counts.unmapped++;
        continue;
      }
      vectors[nextId] = vector;
      if (nextId === oldId) counts.skipped++;
      else counts.rewritten++;
    }

    if (!dryRun) {
      yield* Effect.tryPromise({
        catch: (cause) => new Error(`Failed to upload embeddings: ${String(cause)}`),
        try: () => file.save(JSON.stringify({ ...blob, generatedAt: new Date().toISOString(), vectors }, null, 2), {
          contentType: "application/json",
        }),
      });
    }
    return counts;
  });
}

const program = Effect.gen(function* () {
  const dryRun = process.argv.includes("--dry-run");
  const { db } = yield* FirestoreClient;

  const cardsMap = yield* buildCardMap(db, dryRun);
  const reports = {
    card_functions: emptyCounts(),
    card_roles: emptyCounts(),
    cards: cardsMap.counts,
    embeddings: emptyCounts(),
    sets: emptyCounts(),
  };

  reports.sets = yield* rewriteSets(db, dryRun);
  reports.cards = yield* rewriteCards(db, cardsMap.map, dryRun);
  reports.card_functions = yield* rewriteMappedCollection(db, "card_functions", cardsMap.map, dryRun);
  reports.card_roles = yield* rewriteMappedCollection(db, "card_roles", cardsMap.map, dryRun);
  reports.embeddings = yield* rewriteEmbeddings(cardsMap.map, dryRun);

  yield* Effect.logInfo(`[migrate] done${dryRun ? " [DRY RUN]" : ""}: ${JSON.stringify(reports)}`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(FirestoreClientLive),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(0),
  (err: unknown) => {
    process.stderr.write(`migration failed: ${String(err)}\n`);
    process.exit(1);
  },
);
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/card-identity/migration.test.ts && pnpm --filter @pokedojo/ingest typecheck
# Expected RED before Edits 13.2-13.5: FAIL because migration planner/script do not exist.
# Expected GREEN after Edits 13.2-13.5: PASS.
```

### Commit
```bash
git add packages/logic/src/card-identity apps/ingest/src/scripts/migrate-card-ids-to-tcgdex.ts packages/logic/src/index.ts && git commit -m "feat(ingest): add tcgdex card id migration" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 14: Updating read-path and operations documentation ✅
**Files:** `agent-patterns/reading-data.md`, `.agents/skills/ingest-operations/SKILL.md`, `.agents/skills/reading-cloud-logs/SKILL.md`, `.agents/skills/triggering-ingest-runs/SKILL.md`

### Edit 14.1: Add TCGdex key note to read data common tasks
**File:** `agent-patterns/reading-data.md`
old_str:
```md
| Look up a card by canonical ref (SSP-076) | `CardRepository.getCard(ref)` |
```
new_str:
```md
| Look up a card by Live ref (`SSP 76`) | `CardRepository.getCard(ref)`; repositories query `sets` by playable `liveCode` and then read `cards/{tcgdexSetId}-{localId}` |
```

### Edit 14.2: Correct Cloud Run region in ingest operations skill
**File:** `.agents/skills/ingest-operations/SKILL.md`
old_str:
```md
| What Cloud Run service runs it? | `pokedojo-ingest` in `us-east4` |
```
new_str:
```md
| What Cloud Run service runs it? | `pokedojo-ingest` in `us-central1` |
```

### Edit 14.3: Correct Cloud Run service region in logs skill
**File:** `.agents/skills/reading-cloud-logs/SKILL.md`
old_str:
```md
- **Region:** `us-east4`
```
new_str:
```md
- **Cloud Run region:** `us-central1`
- **Cloud Scheduler location:** `us-east4`
```

### Edit 14.4: Correct gcloud run describe region
**File:** `.agents/skills/triggering-ingest-runs/SKILL.md`
old_str:
```bash
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-east4 --project=pokemon-496719 --format='value(status.url)')
```
new_str:
```bash
SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-central1 --project=pokemon-496719 --format='value(status.url)')
```

### Test
```bash
pnpm --filter @pokedojo/logic test -- src/card-identity/card-id.test.ts src/set-catalog/build.test.ts src/set-catalog/coverage.test.ts src/set-catalog/catalog.test.ts && pnpm --filter @pokedojo/db test -- src/queries/card-repository-firestore.test.ts src/queries/card-search-firestore.test.ts && pnpm --filter @pokedojo/ingest test -- src/transform/card-normalizer/__tests__/pass-normalize.test.ts && pnpm --filter web typecheck && pnpm --filter infra typecheck
# Expected GREEN: PASS.
```

### Commit
```bash
git add agent-patterns/reading-data.md .agents/skills/ingest-operations/SKILL.md .agents/skills/reading-cloud-logs/SKILL.md .agents/skills/triggering-ingest-runs/SKILL.md && git commit -m "docs(docs): document tcgdex keys and ingest region" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Rollout

Two-phase: `--delete-old` is the only destructive step and runs last, after the normalizer has re-written both 30th sets and the read path is verified.

1. Infrastructure (index removal; no query needs a composite index anymore):
   ```bash
   cd infra && pnpm typecheck && pulumi up
   ```
2. Copy-phase dry-run; require zero `unmapped` in `mapping`/`card_functions`:
   ```bash
   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --dry-run
   ```
3. Copy phase (creates missing new-keyed docs + re-keys embeddings; old docs remain; safe to re-run):
   ```bash
   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts
   ```
4. Merge + deploy web/ingest (the catalog in this PR already has `30C → 30th`).
5. Re-run the normalizer over the window that contains both 30th sets. The scheduled run uses a watermark and the TCGdex source skips unchanged sets, so this **must** be an explicit `since` (a `{}` full backfill fails when a card's set row falls outside the 5000-row window):
   ```bash
   SERVICE_URL=$(gcloud run services describe pokedojo-ingest --region=us-central1 --project=pokemon-496719 --format='value(status.url)')
   TOKEN=$(gcloud auth print-identity-token)
   curl -X POST "$SERVICE_URL/transform/card-normalizer" \
     -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"params":{"since":"2026-09-16T00:00:00Z"}}'
   ```
6. Verify both anniversary sets and a Live-ref lookup against the deployed readers:
   ```bash
   node -e 'const {Firestore}=require("@google-cloud/firestore"); const db=new Firestore({projectId:"pokemon-496719"}); Promise.all([db.collection("sets").doc("30th").get(), db.collection("sets").doc("30th-c").get(), db.collection("cards").doc("30th-001").get(), db.collection("cards").doc("30th-c-001").get()]).then((r)=>{ r.forEach((d)=>console.log(d.ref.path, d.exists)); process.exit(r.every((d)=>d.exists)?0:1); });'
   pnpm ops cards --id 30C-1      # Live ref → 30th-001
   pnpm ops cards --id 30th-c-001 # doc id
   ```
7. Regenerate the committed set catalog (now including `30th-c`), commit, and deploy again so image URLs resolve for Classic Collection:
   ```bash
   pnpm ops set-catalog && pnpm ops set-catalog --check
   ```
8. Only after 6–7 pass, delete old-keyed docs (dry-run first; deletes only docs whose new twin exists). The step-7 deploy must have completed first: the web server loads `card-embeddings/standard.json` once per process, so a revision started before the copy phase still holds old-keyed embedding ids and dense search would go dark once the old `cards` docs are gone.
   ```bash
   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --delete-old --dry-run
   pnpm --filter @pokedojo/ingest tsx src/scripts/migrate-card-ids-to-tcgdex.ts --delete-old
   ```
9. Re-run `card_functions` manual seeds via the reclassify command so `sv08-076`-style seeds are present (the seeds file was re-keyed in this PR).

## Self-review

- [x] Pass 1 approved by user before starting Pass 2: user supplied approved Pass 1 task breakdown.
- [x] Every file read: read the approved spec, ADR, naming conventions, writing-plans skill, Effect/read-data patterns, dedupe script, logic helpers, and each edited file listed above.
- [x] old_str is verbatim: copied from current files in the target worktree for each existing-file edit.
- [x] new_str is complete: each replacement block is full code for that replacement; new files include full contents.
- [x] All call sites updated: grep found `cardDocId`/`refKeyFromDocId` callers in normalizer, db queries, article route, audit script, and root exports; each is covered.
- [x] No reasoning deferred: implementation choices are encoded as direct replacements.
- [x] Tasks ordered by dependency: identity/types first, db/web/script consumers after, migration/docs last.
- [x] Each task is scoped to one behavior slice.
- [x] Commit messages use conventional format and include the required trailer.
- [x] Plan covers the approved task list and rollout.

## Spec ambiguities resolved

- The spec's migration error example said `missing-liveCode`, while the approved task breakdown said `missing-setId`; this plan uses `missing-setId` because the new card id is derived from `doc.setId` and `doc.localId`.
- `CardSearchResult` did not expose `liveCode`, but article-route re-keying needs a live-code key after `refKeyFromDocId` is deleted; this plan adds `liveCode: null | string` from the normalized card doc.
- `CardSearch.getByRef` returns `null` rather than `CardNotFoundError`, so a missing playable set maps to `null`; only multiple playable sets fail with `AmbiguousLiveCodeError`.
- Scripts that read Firestore doc ids obtained from Firestore (`embed-cards`) or already construct TCGdex image keys (`reorg-card-images`) intentionally need no code edit.
