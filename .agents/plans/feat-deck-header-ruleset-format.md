# #504 — Deck header ruleset/format editing

**Branch:** `feat/deck-header-ruleset-format`  
**Base:** `origin/main` at `f90eb443`  
**Spec:** `docs/specs/2026-10-25-ruleset-format-model.md` §§5, 7  
**Ticket:** #504

## Task 1: Pure decklist helpers

### `packages/logic/src/format-window/candidates.ts`

```ts
import { fittingWindows, normalizeDecklist, parseDecklist } from "@dierkens.dev/ptcg-decklist-tools";
import { catalog } from "@dierkens.dev/ptcg-decklist-tools/data";
import type { Decklist } from "@pokedojo/types";

import { serializeDecklist } from "../decklist/serialize.js";
import { normalizeFormatLabel } from "../ruleset/ruleset.js";

/**
 * Candidate labels for a saved decklist. Empty or unresolved decklists yield
 * an empty list. Only storable BASE-LATEST labels are returned, newest base
 * first.
 */
export function formatCandidates(decklist: Decklist): string[] {
  const parsed = parseDecklist(serializeDecklist(decklist));
  if (!parsed.ok) return [];

  const normalized = normalizeDecklist(parsed.value, { catalog });
  if (!normalized.ok) return [];

  return fittingWindows(normalized.value)
    .map((window) => window.label)
    .reverse()
    .filter((label) => normalizeFormatLabel(label) !== null);
}
```

Export from `format-window/index.ts` and `logic/src/index.ts` via `format-window/index.js`.

Implementation note: candidates are scoped to the era of the decklist's oldest
catalog-known card, so an ordinary Standard deck does not offer every base back
to Base Set. Labels are canonicalized and filtered to the storable
`BASE-LATEST` shape.

### `packages/logic/src/decklist/equality.ts`

```ts
import type { Decklist, DecklistEntry } from "@pokedojo/types";

const entryKey = (entry: DecklistEntry): string =>
  [entry.count, entry.name, entry.ref.setCode, entry.ref.collectorNumber].join("\u0000");

const canonical = (decklist: Decklist): string => {
  const entriesByType = new Map<string, string[]>();
  for (const section of decklist.sections) {
    const entries = entriesByType.get(section.type) ?? [];
    entries.push(...section.entries.map(entryKey));
    entriesByType.set(section.type, entries);
  }
  return [...entriesByType.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([type, entries]) => `${type}\u0000${[...entries].sort().join("\u0001")}`)
    .join("\u0002");
};

/** Order-insensitive structured comparison; duplicate sections merge. */
export const decklistsEqual = (left: Decklist, right: Decklist): boolean =>
  canonical(left) === canonical(right);
```

Export from `decklist/index.ts`.

Tests: candidates (known `Scyther TEF 1`, empty, unknown ref, storable shape/order) and equality (reorder, duplicate sections, count/name/ref changes).

## Task 2: Edit metadata resolver

`packages/logic/src/deck-metadata/edit.ts`

```ts
import type { Deck, FormatWindowDoc } from "@pokedojo/types";
import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { DeckMetadata } from "./create.js";
import type { RulesetWriteInput } from "./ruleset.js";

import { FormatNotAllowedError, InvalidFormatWindowError, InvalidRulesetError } from "./errors.js";
import { parseCustomFormatLabel } from "./format-label.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

export interface EditDeckMetadataInput {
  readonly currentWindow: FormatWindowDoc | null;
  readonly deck: Deck;
  readonly format: string;
  readonly ruleset: RulesetWriteInput;
}

export const resolveEditDeckMetadata = (
  input: EditDeckMetadataInput,
): Effect.Effect<
  DeckMetadata,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError
> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(input.ruleset);
    const previousId = input.deck.ruleset.id.toLowerCase();
    const rulesetChanged = ruleset.id !== previousId;
    const raw = input.format.trim();
    const knownNonStandard = isKnownRulesetId(ruleset.id) && ruleset.id !== "standard";

    if (knownNonStandard) {
      if (!rulesetChanged && raw !== "") {
        return yield* new FormatNotAllowedError({
          field: "format",
          format: raw,
          message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
          ruleset,
        });
      }
      return { format: null, ruleset };
    }

    if (raw === "") return { format: null, ruleset };
    if (raw === input.currentWindow?.label || raw === input.deck.format) {
      return { format: raw, ruleset };
    }
    return { format: yield* parseCustomFormatLabel(raw), ruleset };
  });
```

Export from `deck-metadata/index.ts`; tests for every §5 edit rule.

## Task 3: Metadata-aware save

`apps/web/app/features/workshop/mutations.ts`

- `SaveDeckInput` gains optional `metadata`:
  ```ts
  readonly metadata?: {
    readonly currentWindow: FormatWindowDoc | null;
    readonly format: string;
    readonly ruleset: RulesetWriteInput;
  };
  ```
- `saveDeck` resolves metadata when present, otherwise preserves the previous deck metadata.
- Parse the incoming decklist once.
- Load the current version; compare against the parser's round trip of the stored decklist so unrepresentable stored lines do not look like edits; `decklistsEqual` decides:
  - equal: keep `currentVersionId`, update deck metadata/name/notes/archetype/updatedAt;
  - different: mint one version, save it, point the deck at it.
- Return type gains `FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError`.

Tests: equal decklist no version; changed decklist exactly one; metadata changes persist; invalid metadata writes nothing.

## Task 4: Deck detail loader/action

- Loader: `candidateFormats = detail?.currentVersion ? formatCandidates(detail.currentVersion.decklist) : []`.
- `SaveDeckSchema` gains `format`, `customFormat`, `ruleset`, `rulesetId`, `rulesetLabel`.
- Action: reject an empty Custom… input with a field-level 400; resolve the ruleset input; fetch current window only when metadata is present; pass metadata to `saveDeck`; map metadata errors to field-level 400s.
- Tests: metadata-only save / one-version save; ruleset change clearing; unchanged non-Standard rejection; catalog-lag existing/current; custom unknown; loader candidate labels.

## Task 5: Header and list UI

- Pass `currentFormatWindow` + `candidateFormats` through `DeckDetail` → `DeckEditor` → `DeckForm`.
- Reuse `DeckMetadataFields` in the header with:
  - `currentWindow`, `candidateFormats`, `defaultRuleset`, `defaultFormat`, `existingFormat`, `fieldErrors`
- Add compact saved `Ruleset · Format` line near the deck name.
- Index `DeckRow`: compact `Ruleset · Format` line.
- General error Callout only when the action error has no field slot.

## Task 6: Verification

- `pnpm lint && pnpm typecheck && pnpm test`
- `bash scripts/e2e-local.sh --project=workshop` (add/extend metadata-only flow if practical)
- Emulator suites
- `pnpm --filter web build` + client bundle catalog check
- Fresh code review; PR with `## Verification`.
