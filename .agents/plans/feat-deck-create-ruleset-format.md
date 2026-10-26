# #503 — Add ruleset + format to deck creation

**Branch:** `feat/deck-create-ruleset-format`  
**Base:** `origin/main` at `88cc6f2a`  
**Spec:** `docs/specs/2026-10-25-ruleset-format-model.md` §§5, 7, 10  
**Ticket:** #503  
**Also closes:** #501 post-merge review follow-ups (legacy read→save test, bundle-import metadata validation, stale comments, label constant, `S.is` window rule).

> **Implementation note:** `resetFormatOnRulesetChange` is implemented in
> `@pokedojo/types` and re-exported from `@pokedojo/logic`. The browser form
> imports the rule from types so it never pulls the logic barrel and its
> decklist-tools catalog into the client bundle.

## Task 1: Add deck-metadata errors and ruleset write normalizer

**Files:** `packages/logic/src/deck-metadata/errors.ts`, `packages/logic/src/deck-metadata/ruleset.ts`, new tests.

Behavior: open ids are trimmed, lowercased, and must match `^[a-z0-9][a-z0-9:_-]*$`; their display name is trimmed and required. Known ids win and canonicalize their labels.

### New file: `packages/logic/src/deck-metadata/errors.ts`

```ts
import type { RulesetRef } from "@pokedojo/types";

import { Data } from "effect";

export type DeckMetadataField = "format" | "ruleset" | "rulesetId" | "rulesetLabel";

export class InvalidRulesetError extends Data.TaggedError("InvalidRulesetError")<{
  readonly field: "ruleset" | "rulesetId" | "rulesetLabel";
  readonly message: string;
  readonly reason: "id" | "label";
  readonly value: string;
}> {}

export class InvalidFormatWindowError extends Data.TaggedError("InvalidFormatWindowError")<{
  readonly field: "format";
  readonly input: string;
  readonly message: string;
  readonly reason: "invalid-label" | "unknown-set";
}> {}

export class FormatNotAllowedError extends Data.TaggedError("FormatNotAllowedError")<{
  readonly field: "format";
  readonly format: string;
  readonly message: string;
  readonly ruleset: RulesetRef;
}> {}
```

### New file: `packages/logic/src/deck-metadata/ruleset.ts`

```ts
import type { RulesetRef } from "@pokedojo/types";

import { isKnownRulesetId, KNOWN_RULESET_LABELS } from "@pokedojo/types";
import { Effect } from "effect";

import { InvalidRulesetError } from "./errors.js";

export const OPEN_RULESET_ID_PATTERN = /^[a-z0-9][a-z0-9:_-]*$/;

export interface RulesetWriteInput {
  readonly id: string;
  readonly label?: null | string;
}

/**
 * Write-side ruleset normalization. Known ids canonicalize; open ids are
 * trimmed, lowercased, shape-checked, and require a non-empty display label.
 */
export const normalizeRulesetForWrite = (
  input: RulesetWriteInput,
): Effect.Effect<RulesetRef, InvalidRulesetError> => {
  const trimmed = input.id.trim();
  if (trimmed === "") {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetId",
        message: "Choose a ruleset.",
        reason: "id",
        value: trimmed,
      }),
    );
  }

  const normalizedId = trimmed.toLowerCase();
  if (isKnownRulesetId(normalizedId)) {
    return Effect.succeed({ id: normalizedId, label: KNOWN_RULESET_LABELS[normalizedId] });
  }

  if (!OPEN_RULESET_ID_PATTERN.test(normalizedId)) {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetId",
        message: "Use lowercase letters, numbers, colons, underscores, or hyphens; start with a letter or number.",
        reason: "id",
        value: trimmed,
      }),
    );
  }

  const label = input.label?.trim() ?? "";
  if (label === "") {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetLabel",
        message: "Give this ruleset a display name.",
        reason: "label",
        value: trimmed,
      }),
    );
  }

  return Effect.succeed({ id: normalizedId, label });
};
```

### Test: `packages/logic/src/deck-metadata/ruleset.test.ts`

Cover:
- known `Standard` → `{ id: "standard", label: "Standard" }`
- known id with a custom label → canonical label wins
- open `TRIAL:X` + `" Trial X "` → `{ id: "trial:x", label: "Trial X" }`
- blank id → `InvalidRulesetError.field === "rulesetId"`
- `my trial` → id error
- open id with blank label → `InvalidRulesetError.field === "rulesetLabel"`

### Verify

```bash
pnpm --filter @pokedojo/logic test -- src/deck-metadata/ruleset.test.ts
# Expected: PASS
```

### Commit

```bash
git commit -m "feat(logic): add deck metadata write validation"
```

## Task 2: Add decklist-tools and custom-window parser

**Files:** `packages/logic/package.json`, `packages/logic/src/deck-metadata/format-label.ts`, new test.

### Edit `packages/logic/package.json`

`exports` becomes:

```json
  "exports": {
    ".": "./src/index.ts",
    "./deck-metadata/reset": "./src/deck-metadata/reset.ts"
  },
```

`dependencies` gains:

```json
    "@dierkens.dev/ptcg-decklist-tools": "^0.2.0",
```

### New file: `packages/logic/src/deck-metadata/format-label.ts`

```ts
import { isErr, parseFormatLabel } from "@dierkens.dev/ptcg-decklist-tools";
import { Effect } from "effect";

import { InvalidFormatWindowError } from "./errors.js";

/**
 * Validate a custom window through the decklist-tools catalog. The current
 * window and a deck's existing stored window bypass this and stay opaque.
 */
export const parseCustomFormatLabel = (
  input: string,
): Effect.Effect<string, InvalidFormatWindowError> => {
  const trimmed = input.trim();
  const parsed = parseFormatLabel(trimmed);
  if (isErr(parsed)) {
    return Effect.fail(
      new InvalidFormatWindowError({
        field: "format",
        input: trimmed,
        message: parsed.error.message,
        reason: parsed.error.code,
      }),
    );
  }
  return Effect.succeed(parsed.value.label);
};
```

### Test: `packages/logic/src/deck-metadata/format-label.test.ts`

Cover:
- `TEF-30C` → `TEF-30C`
- ` tef-30c ` → `TEF-30C`
- `ZZZ-30C` → `InvalidFormatWindowError.reason === "unknown-set"`
- `TEF` → `InvalidFormatWindowError.reason === "invalid-label"`

### Verify

```bash
pnpm install
pnpm --filter @pokedojo/logic test -- src/deck-metadata/format-label.test.ts
# Expected: PASS
```

### Commit

```bash
git commit -m "feat(logic): validate custom format labels"
```

## Task 3: Add create resolution and reset helper

**Files:** `packages/logic/src/deck-metadata/create.ts`, `packages/logic/src/deck-metadata/reset.ts`, `packages/logic/src/deck-metadata/stored.ts`, `packages/logic/src/deck-metadata/index.ts`, `packages/logic/src/index.ts`, new tests.

### New file: `packages/logic/src/deck-metadata/create.ts`

```ts
import type { FormatWindowDoc, RulesetRef } from "@pokedojo/types";

import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { RulesetWriteInput } from "./ruleset.js";

import { FormatNotAllowedError, InvalidFormatWindowError, InvalidRulesetError } from "./errors.js";
import { parseCustomFormatLabel } from "./format-label.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

export interface CreateDeckMetadataInput {
  readonly currentWindow: FormatWindowDoc | null;
  /** `undefined` means the field was absent; `null` or `""` means explicit not-set. */
  readonly format: null | string | undefined;
  /** An existing stored window for edits; always opaque. */
  readonly existingFormat?: null | string;
  readonly ruleset: RulesetWriteInput;
}

export interface DeckMetadata {
  readonly format: null | string;
  readonly ruleset: RulesetRef;
}

/**
 * Resolve the metadata a create (or import) write should persist.
 * Current-window and existing-window labels are opaque; only new custom
 * windows go through decklist-tools.
 */
export const resolveCreateDeckMetadata = (
  input: CreateDeckMetadataInput,
): Effect.Effect<
  DeckMetadata,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError
> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(input.ruleset);
    const format = input.format?.trim() ?? "";
    const knownNonStandard = isKnownRulesetId(ruleset.id) && ruleset.id !== "standard";

    if (knownNonStandard) {
      if (format !== "") {
        return yield* new FormatNotAllowedError({
          field: "format",
          format,
          message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
          ruleset,
        });
      }
      return { format: null, ruleset };
    }

    if (format === "") {
      if (ruleset.id === "standard" && input.format === undefined) {
        return { format: input.currentWindow?.label ?? null, ruleset };
      }
      return { format: null, ruleset };
    }

    if (format === input.currentWindow?.label || format === input.existingFormat) {
      return { format, ruleset };
    }

    return { format: yield* parseCustomFormatLabel(format), ruleset };
  });
```

### Edit `packages/types/src/ruleset.ts`

Add the implementation next to `isKnownRulesetId`:

```ts
/**
 * The format selection after a ruleset change:
 * Standard → current window; known non-Standard → null; open → preserve.
 *
 * Lives here so the browser can share the rule without importing the logic
 * barrel, which carries the decklist-tools catalog.
 */
export function resetFormatOnRulesetChange(
  _previousRulesetId: string,
  nextRulesetId: string,
  currentFormat: null | string,
  currentWindow: null | string,
): null | string {
  const next = nextRulesetId.trim().toLowerCase();
  if (isKnownRulesetId(next)) return next === "standard" ? currentWindow : null;
  return currentFormat;
}
```

Export it from `packages/types/src/index.ts`.

### New file: `packages/logic/src/deck-metadata/reset.ts`

```ts
export { resetFormatOnRulesetChange } from "@pokedojo/types";
```

### New file: `packages/logic/src/deck-metadata/stored.ts`

```ts
import type { Deck } from "@pokedojo/types";

import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { DeckMetadata } from "./create.js";

import { FormatNotAllowedError, InvalidRulesetError } from "./errors.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

/**
 * Validate a deck that already has the current shape (v3 backup). Normalizes
 * open rulesets and rejects a window on a known non-Standard ruleset.
 */
export const validateStoredDeckMetadata = (
  deck: Pick<Deck, "format" | "ruleset">,
): Effect.Effect<DeckMetadata, FormatNotAllowedError | InvalidRulesetError> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(deck.ruleset);
    if (deck.format !== null && isKnownRulesetId(ruleset.id) && ruleset.id !== "standard") {
      return yield* new FormatNotAllowedError({
        field: "format",
        format: deck.format,
        message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
        ruleset,
      });
    }
    return { format: deck.format, ruleset };
  });
```

### New file: `packages/logic/src/deck-metadata/index.ts`

```ts
export * from "./create.js";
export * from "./errors.js";
export * from "./format-label.js";
export * from "./reset.js";
export * from "./ruleset.js";
export * from "./stored.js";
```

### Edit `packages/logic/src/index.ts`

Add before `./dojo/index.js`:

```ts
export * from "./deck-metadata/index.js";
```

### Test: `packages/logic/src/deck-metadata/create.test.ts`

Cover:
- Standard + absent + current `TEF-30C` → `TEF-30C`
- Standard + absent + current missing → `null`
- Standard + explicit `""` + current → `null`
- Standard + explicit `null` → `null`
- Expanded/GLC/Unlimited + absent → `null`
- Expanded + current window → `FormatNotAllowedError.field === "format"`
- open id + label → lowercased id + trimmed label, format `null`
- open id + current window → current label preserved
- open id + valid custom → canonical label
- open id + unknown custom → `InvalidFormatWindowError.field === "format"`
- invalid open id → `InvalidRulesetError.field === "rulesetId"`
- blank open label → `InvalidRulesetError.field === "rulesetLabel"`
- Standard + current label that is not in the catalog (`TEF-DLR`) → accepted
- Standard + existing label not in the catalog → accepted
- Standard + unknown custom → rejected

### Test: `packages/logic/src/deck-metadata/reset.test.ts`

Cover Standard→current, Expanded→null, open→preserve, and Standard with no current→null.

### Verify

```bash
pnpm --filter @pokedojo/logic test -- src/deck-metadata
# Expected: PASS
```

### Commit

```bash
git commit -m "feat(logic): resolve deck ruleset and format metadata"
```

## Task 4: Harden v3 bundle import

**Files:** `apps/web/app/features/workshop/import-bundle.ts`, `apps/web/app/features/workshop/import-bundle.test.ts`, `apps/web/app/routes/toolbelt.workshop._index.tsx`.

### Edit `import-bundle.ts`

Type import adds `FormatNotAllowedError`, `InvalidRulesetError`; value import adds `validateStoredDeckMetadata`.

`ImportBundleError` adds both errors.

After decoding, before any write:

```ts
    const bundle = yield* Schema.decodeUnknown(ExportBundle)(raw);
    const decks = yield* Effect.all(
      bundle.decks.map((deck) =>
        Effect.map(validateStoredDeckMetadata(deck), (metadata) => ({
          ...deck,
          ...metadata,
        })),
      ),
      { concurrency: "unbounded" },
    );
    const versions = yield* Effect.all(
      bundle.versions.map((version) => migrateDeckVersion(version)),
    );
    const store = yield* WorkspaceStore;
    const logs = yield* SyncedLogStore;
    for (const deck of decks) {
      yield* store.saveDeck(deck);
    }
```

Return `decks: decks.length`.

### Edit route import action `onError`

Add:

```ts
            case "FormatNotAllowedError":
            case "InvalidRulesetError":
              return failure("unprocessable", error.message);
```

### Tests

Add to `import-bundle.test.ts`:
- v3 open ruleset `TRIAL:X` / `" Trial X "` imports as `{ id: "trial:x", label: "Trial X" }`.
- v3 Expanded + `TEF-30C` is rejected before writing anything.
- v3 open ruleset with no label is rejected before writing anything.

### Verify

```bash
pnpm --filter web test -- app/features/workshop/import-bundle.test.ts
# Expected: PASS
```

### Commit

```bash
git commit -m "fix(workshop): validate imported deck metadata"
```

## Task 5: Add #501 legacy-read-to-save emulator test

**File:** `packages/db/src/workspace/workspace-store-firestore.emulator.test.ts`.

Add after the legacy read test:

```ts
  it("saves a legacy-read deck back in the current shape", async () => {
    const store = storeFor(UID_A);
    await db.doc(`workspaces/${UID_A}/decks/legacy-save`).set(legacyDeck("legacy-save", 100));

    const loaded = await Effect.runPromise(store.getDeck("legacy-save"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isNone(loaded)) return;

    await Effect.runPromise(store.saveDeck(loaded.value));

    const snap = await db.doc(`workspaces/${UID_A}/decks/legacy-save`).get();
    expect(snap.data()).toMatchObject({
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
    expect(snap.data()?.format).not.toBe("standard");

    const reread = await Effect.runPromise(store.getDeck("legacy-save"));
    expect(Option.isSome(reread)).toBe(true);
    if (Option.isSome(reread)) {
      expect(reread.value.ruleset).toEqual({ id: "standard", label: "Standard" });
      expect(reread.value.format).toBeNull();
    }
  });
```

### Verify

```bash
pnpm test:integration -- packages/db/src/workspace/workspace-store-firestore.emulator.test.ts
# Expected: PASS (requires emulator)
```

### Commit

```bash
git commit -m "test(db): cover legacy deck save roundtrip"
```

## Task 6: Wire field-aware action results and the create action

**Files:** `apps/web/app/lib/workshop.server.ts`, `apps/web/app/features/workshop/mutations.ts`, `apps/web/app/routes/toolbelt.workshop._index.tsx`, `apps/web/app/features/workshop/route-actions.test.ts`.

### Edit `workshop.server.ts`

Add:

```ts
export type ActionField = "format" | "ruleset" | "rulesetId" | "rulesetLabel";
```

Failure branch gains `readonly field?: ActionField;`.

`failure` gains a third argument:

```ts
export const failure = (
  reason: ActionFailureReason,
  error: string,
  field?: ActionField,
): ActionResult<never> => ({
  error,
  ...(field === undefined ? {} : { field }),
  ok: false,
  reason,
  status: FAILURE_STATUS[reason],
});
```

### Edit `mutations.ts`

Imports add:

```ts
import type {
  ArchetypeDetectionProfile,
  FormatNotAllowedError,
  InvalidFormatWindowError,
  InvalidRulesetError,
  RulesetWriteInput,
  UnmatchedBattleLogLineError,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import type { Deck, DeckVersion, FormatWindowDoc, Game } from "@pokedojo/types";

import { KNOWN_RULESET_LABELS } from "@pokedojo/types";
```

Value import from `@pokedojo/logic` adds `resolveCreateDeckMetadata`.

Replace `createDeck` with:

```ts
export interface CreateDeckInput {
  readonly currentWindow: FormatWindowDoc | null;
  readonly format: null | string | undefined;
  readonly name: string;
  readonly ruleset: RulesetWriteInput;
}

/** Default create for callers with no metadata form (tests, Inbox quick-create). */
export const createDeck = (name: string): Effect.Effect<Deck, WorkspaceStoreError, WorkspaceStore> =>
  createDeckWithMetadata({
    currentWindow: null,
    format: null,
    name,
    ruleset: { id: "standard", label: KNOWN_RULESET_LABELS.standard },
  });

export const createDeckWithMetadata = (
  input: CreateDeckInput,
): Effect.Effect<
  Deck,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError | WorkspaceStoreError,
  WorkspaceStore
> =>
  Effect.gen(function* () {
    const metadata = yield* resolveCreateDeckMetadata({
      currentWindow: input.currentWindow,
      format: input.format,
      ruleset: input.ruleset,
    });
    const store = yield* WorkspaceStore;
    const createdAt = yield* now;
    const id = yield* mintId("deck");
    const versionId = yield* mintId("version");
    const deck: Deck = {
      ...metadata,
      archetype: null,
      createdAt,
      currentVersionId: versionId,
      id,
      name: deckName(input.name),
      notes: "",
      parentDeckId: null,
      updatedAt: createdAt,
    };
    yield* store.saveDeck(deck);
    yield* store.saveDeckVersion({
      changeNote: "initial empty deck",
      createdAt,
      deckId: id,
      decklist: { sections: [] },
      id: versionId,
    });
    return deck;
  });
```

### Edit `toolbelt.workshop._index.tsx`

Create schema becomes:

```ts
const CreateDeckSchema = Schema.Struct({
  customFormat: Schema.optional(Schema.String),
  format: Schema.optional(Schema.String),
  intent: Schema.Literal("create-deck"),
  name: Schema.optionalWith(Schema.String, { default: () => "" }),
  ruleset: Schema.optional(Schema.String),
  rulesetId: Schema.optional(Schema.String),
  rulesetLabel: Schema.optional(Schema.String),
});
```

Create action case:

```ts
    case "create-deck": {
      const currentFormatWindow = await runLoader(
        loadCurrentFormatWindow().pipe(Effect.provide(FormatWindowQueriesLayer)),
        { spanName: "workshop.createDeck.window" },
      );
      const ruleset =
        input.right.ruleset === "__open"
          ? { id: input.right.rulesetId ?? "", label: input.right.rulesetLabel ?? "" }
          : { id: input.right.ruleset ?? "standard", label: null };
      const format =
        input.right.format === "__custom"
          ? input.right.customFormat ?? ""
          : input.right.format;
      const result = await runMutation(
        uid,
        createDeckWithMetadata({
          currentWindow: currentFormatWindow.window,
          format,
          name: input.right.name,
          ruleset,
        }),
        {
          onError: (error) => {
            switch (error._tag) {
              case "FormatNotAllowedError":
              case "InvalidFormatWindowError":
                return failure("invalid", error.message, "format");
              case "InvalidRulesetError":
                return failure("invalid", error.message, error.field);
              case "SyncedLogStoreError":
              case "WorkspaceStoreError":
                return undefined;
            }
          },
          spanName: "workshop.createDeck",
        },
      );
      if (result.ok) return redirect(`/toolbelt/workshop/${result.value.id}`);
      return respond(result);
    }
```

### Route-action test mock

Add `formatWindow` hoisted state and mock `FormatWindowQueriesLayer` returning none/some. Add tests for every create case in the ticket. Use `Option` to read the created deck.

### Verify

```bash
pnpm --filter web test -- app/features/workshop/route-actions.test.ts
# Expected: PASS
```

### Commit

```bash
git commit -m "feat(workshop): resolve ruleset and format on create"
```

## Task 7: Build shared metadata fields and wire the create form

**Files:** `apps/web/app/features/workshop/DeckMetadataFields.tsx` (new), `apps/web/app/routes/toolbelt.workshop._index.tsx`.

### New component contract

```ts
export interface DeckMetadataFieldErrors {
  readonly format?: string;
  readonly ruleset?: string;
  readonly rulesetId?: string;
  readonly rulesetLabel?: string;
}

export interface DeckMetadataFieldsProps {
  readonly candidateFormats?: readonly string[];
  readonly className?: string;
  readonly currentWindow: CurrentFormatWindow;
  readonly defaultFormat?: null | string;
  readonly defaultRuleset?: RulesetRef;
  readonly disabled?: boolean;
  readonly existingFormat?: null | string;
  readonly fieldErrors?: DeckMetadataFieldErrors;
}
```

Behavior:
- `defaultFormat === undefined` seeds the current window for Standard; `null`/`""` seeds Not set.
- Known ruleset select options come from `KNOWN_RULESET_IDS`; Other reveals id + display-name inputs.
- Format options: current `(current)`, candidates, existing, Not set, Custom….
- Known non-Standard disables Format and displays Not set.
- Changing ruleset calls the shared `resetFormatOnRulesetChange`; Standard selects current, known non-Standard clears, open preserves (custom stays custom).
- Missing current → muted `Current format unavailable.`; stale → muted `Last checked <date>.`
- Field errors render through `Field`'s `error` slot.
- No raw controls; only `Field`, `Input`, `Select`.

Import `resetFormatOnRulesetChange` from `@pokedojo/types` so the client never imports the logic barrel or the decklist-tools catalog.

### Wire into index route

Replace the one-line create form with a panel:

```tsx
      <createFetcher.Form className="mb-8 rounded-xl border border-border/50 bg-surface-raised p-4" method="post">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field className="flex-1" htmlFor="new-deck-name" label="Deck name">
            <Input
              disabled={sessionStatus !== "ready"}
              id="new-deck-name"
              name="name"
              placeholder="New deck name (optional)"
              type="text"
            />
          </Field>
          <Button disabled={sessionStatus !== "ready"} isLoading={isCreating} name="intent" type="submit" value="create-deck">
            {isCreating ? null : <Plus className="h-4 w-4" />}
            {isCreating ? "Creating…" : "New deck"}
          </Button>
        </div>
        <DeckMetadataFields
          className="mt-4"
          currentWindow={currentFormatWindow}
          disabled={sessionStatus !== "ready" || isCreating}
          fieldErrors={createFieldErrors}
        />
      </createFetcher.Form>
```

`createFieldErrors` maps the action's `field` to the component prop. The general `Callout` renders only when there is no field error.

### Verify

```bash
pnpm --filter web typecheck
pnpm --filter web test -- app/features/workshop/route-actions.test.ts
# Expected: PASS
```

### Commit

```bash
git commit -m "feat(workshop): add ruleset and format to deck creation"
```

## Task 8: #501 minor cleanups and full verification

**Files:** `packages/types/src/deck.ts`, `packages/types/src/index.ts`, `packages/types/src/ruleset.ts`, `packages/logic/src/ruleset/ruleset.ts`.

- `DeckReadSchema` uses `S.is(FormatWindowLabelSchema)` instead of `WINDOW_LABEL_PATTERN.test`.
- Remove `LegacyDeckFormatSchema` and `LegacyDeckFormat` from `packages/types/src/index.ts`; keep them only in `deck.ts` for `DeckReadSchema` and its tests.
- Repoint stale comments in `packages/types/src/ruleset.ts` and `packages/logic/src/ruleset/ruleset.ts` to the `deck-metadata` write path.
- Document that an absent `format` on a current deck is malformed, not implicit null.

### Final gates

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration -- packages/db/src/workspace/workspace-store-firestore.emulator.test.ts
# Expected: PASS
```

### UI QA

Start the web app and create decks with:
- Standard + current window (default);
- explicit Not set;
- Expanded (Format disabled);
- open ruleset id + display name;
- valid custom window;
- unknown custom window (field-level 400);
- missing current window (muted copy, creation still succeeds).

Capture the results for the PR `## Verification` section.

### Commit

```bash
git commit -m "chore(workshop): close deck metadata review follow-ups"
```
