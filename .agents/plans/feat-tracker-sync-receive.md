# Plan — Tracker log sync, Slice 1: receive (`feat/tracker-sync-receive`)

- **Spec:** `docs/specs/2026-10-12-tracker-log-sync.md` (on branch `docs/tracker-log-sync-spec`), Rollout step 1 "Slice 1: receive".
- **ADR:** `docs/adr/0015-personal-tracker-tokens.md`.
- **Contract (fixed):** `ptcgl-battle-log-tracker/docs/specs/2026-10-12-log-sync.md`.
- **Out of scope:** Slice 2 (the Inbox route, index callout, `assignSyncedLogs`, `versionAt`, dismiss, `listPending`/`findByGameId`/`save`/`assign` store methods) and Slice 3 (`addGame` paste integration, the `duplicate` outcome, delete dismissing the record). Nothing here touches `Game`, `addGame`, or the workshop routes beyond moving `collectPlayerNames`.
- **Worktree:** `.worktrees/feat/tracker-sync-receive`. Run every command from the worktree root.

## Conventions used by every task

- Tests first (RED), then GREEN, then `eslint --fix` on the touched files, then the package typecheck. `perfectionist` sorts imports, object keys, union members and switch cases, so `eslint --fix` is part of every verify step. Re-run the test afterwards; the fix only reorders.
- Package filters: `web` (apps/web), `@pokedojo/logic`, `@pokedojo/types`, `@pokedojo/db`, `@pokedojo/ui`.
- Every commit ends with the trailer, passed as a second `-m`:
  `-m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"`.
- No `as X`, no `try`/`catch`, no `throw` (except the two existing `requireFlag`/`runLoader` sites), no `Promise.all`. Effect 3.21.2 APIs only.

## Design decisions fixed by this plan

1. **Preview builder returns `Effect<SyncedLogPreviewResult>` (error channel `never`).** Logic code in this repo returns Effects and never runs them (`parseBattleLog`, `resolvePlayers`), so the builder catches the parse failure with `Effect.either` and the caller runs it.
2. **Per-uid store via a `storeFor(uid)` layer factory, not a `SyncedLogStores` service.** This is the exact pattern `loadWorkspaceEffect`/`runMutationEffect` use with `WorkspaceStoreLive(uid)`. The receive program resolves the token, then provides `storeFor(token.uid)` to the store half of the program.
3. **Token crypto is injected.** `packages/logic` stays platform-free: the in-memory store takes `{ generateToken, hashToken }`; the Firestore store uses `node:crypto` (`generateTrackerToken`, `hashTrackerToken` exported from `@pokedojo/db`). Clocks are passed as `now: number` arguments (`mint({ uid, label, now })`, `resolve(token, now)`, `consumeRate(id, now)`).
4. **Profiles are a parameter.** `receiveBattleLog` takes `loadProfiles: Effect<readonly ArchetypeDetectionProfile[]>`; the route builds it from `ArchetypeProfileQueries` and degrades a read failure to `[]` with a warning.
5. **HTTP mapping is one exhaustive `switch` (`receiveErrorResponse`) run through `Effect.match`.** A pure function is directly testable per status and the compiler enforces that every error tag is mapped.

## Task list

| # | Task | Package |
|---|---|---|
| ✅ 1 | Adding the `tracker-sync` feature flag | web |
| ✅ 2 | Defining `SyncedLog`/`SyncedLogPreview` and `TrackerToken` schemas | types |
| ✅ 3 | Normalising battle logs | logic |
| ✅ 4a | Moving `collectPlayerNames` into logic | logic, web |
| ✅ 4b | Building the synced-log preview | logic |
| ✅ 5 | `SyncedLogStore` interface + in-memory implementation | logic |
| ✅ 6 | `TrackerTokenStore` interface + in-memory implementation | logic |
| ✅ 7 | Firestore `SyncedLogStore` | db |
| ✅ 8 | Firestore `TrackerTokenStore` | db |
| ✅ 9 | Envelope decoding + capped body reading | web |
| ✅ 10 | Bearer resolution | web |
| ✅ 11 | Receive program | web |
| ✅ 12 | `/api/battle-logs` resource route + HTTP mapping | web |
| ✅ 13 | Connect page loader/action | web |
| ✅ 14a | `CopyButton` failure feedback (`failedLabel`) | ui |
| ✅ 14 | Connect page UI + `/account` link | web |
| ✅ 15 | E2E: mint → receive → revoke | web (Playwright) |

---

## Task 1 — Adding the `tracker-sync` feature flag

**Files**
- Modify: `apps/web/app/lib/feature-flags.server.ts`
- Modify: `apps/web/app/lib/feature-flags.server.test.ts`

### RED

Edit `apps/web/app/lib/feature-flags.server.test.ts`:

old_str:
```ts
      expect(await isEnabled("academy", request)).toBe(true);
      expect(await isEnabled("card-search", request)).toBe(true);
    });
  });
```

new_str:
```ts
      expect(await isEnabled("academy", request)).toBe(true);
      expect(await isEnabled("card-search", request)).toBe(true);
    });

    it("gates tracker-sync: off in production, on for dev hosts", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled, requireFlag } = await import("./feature-flags.server");
      expect(await isEnabled("tracker-sync", new Request("https://pokedojo.com/api/battle-logs"))).toBe(false);
      expect(await isEnabled("tracker-sync", new Request("https://dev.pokedojo.pro/api/battle-logs"))).toBe(true);
      await expect(requireFlag("tracker-sync", new Request("https://pokedojo.com/account/tracker"))).rejects.toMatchObject({
        status: 404,
      });
    });
  });
```

### Verify fails

`isEnabled` already returns `false` at runtime for an unknown flag, so RED is the type error (TS2345, `"tracker-sync"` is not assignable to `FeatureFlag`):

```bash
pnpm --filter web typecheck
```
Expected: fails with `Argument of type '"tracker-sync"' is not assignable to parameter of type 'FeatureFlag'`.

### GREEN

Edit `apps/web/app/lib/feature-flags.server.ts`:

old_str:
```ts
export type FeatureFlag = "academy" | "card-search" | "deck-radar" | "dojo";
```
new_str:
```ts
export type FeatureFlag = "academy" | "card-search" | "deck-radar" | "dojo" | "tracker-sync";
```

old_str:
```ts
  "dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
};
```
new_str:
```ts
  "dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
  "tracker-sync": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
};
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/lib/feature-flags.server.test.ts
pnpm --filter web exec eslint --fix app/lib/feature-flags.server.ts app/lib/feature-flags.server.test.ts
pnpm --filter web typecheck
```
Expected: all tests pass (including the new one); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/lib/feature-flags.server.ts apps/web/app/lib/feature-flags.server.test.ts
git commit -m "feat(web): add tracker-sync feature flag" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 2 — Defining `SyncedLog`/`SyncedLogPreview` and `TrackerToken` schemas

**Files**
- Create: `packages/types/src/synced-log.ts`
- Create: `packages/types/src/synced-log.test.ts`
- Create: `packages/types/src/tracker-token.ts`
- Create: `packages/types/src/tracker-token.test.ts`
- Modify: `packages/types/src/index.ts`

### RED

Create `packages/types/src/synced-log.test.ts`:
```ts
import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { SyncedLogPreviewSchema, SyncedLogSchema } from "./synced-log.js";

const preview = {
  localPlayerName: "cdierkens",
  opponentArchetypeDetected: "Mega Greninja ex",
  opponentName: "Kingofslowbros",
  players: ["cdierkens", "Kingofslowbros"],
  winner: "opponent",
};

const log = {
  appVersion: "1.4.0",
  gameId: null,
  id: "a".repeat(64),
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview,
  rawLog: "Setup\n",
  receivedAt: 1_760_000_000_000,
  savedAt: 1_759_999_000_000,
  status: "pending",
  tokenId: "b".repeat(64),
};

describe("SyncedLogSchema", () => {
  it("round-trips a pending tracker log", () => {
    expect(S.decodeUnknownSync(SyncedLogSchema)(log)).toEqual(log);
  });

  it("accepts an unreadable log with a null preview and a parse error", () => {
    const unreadable = { ...log, parseError: "line 2: nope", preview: null };
    expect(S.decodeUnknownSync(SyncedLogSchema)(unreadable)).toEqual(unreadable);
  });

  it("accepts an assigned paste log whose raw text was dropped", () => {
    const assigned = { ...log, appVersion: null, gameId: "game-1", origin: "paste", rawLog: null, status: "assigned", tokenId: null };
    expect(S.decodeUnknownSync(SyncedLogSchema)(assigned)).toEqual(assigned);
  });

  it("rejects an unknown status or origin", () => {
    expect(() => S.decodeUnknownSync(SyncedLogSchema)({ ...log, status: "archived" })).toThrow();
    expect(() => S.decodeUnknownSync(SyncedLogSchema)({ ...log, origin: "email" })).toThrow();
  });
});

describe("SyncedLogPreviewSchema", () => {
  it("allows an ambiguous side with no winner", () => {
    const ambiguous = { localPlayerName: null, opponentArchetypeDetected: null, opponentName: null, players: ["a", "b"], winner: null };
    expect(S.decodeUnknownSync(SyncedLogPreviewSchema)(ambiguous)).toEqual(ambiguous);
  });

  it("rejects a winner outside local/opponent", () => {
    expect(() => S.decodeUnknownSync(SyncedLogPreviewSchema)({ ...preview, winner: "self" })).toThrow();
  });
});
```

Create `packages/types/src/tracker-token.test.ts`:
```ts
import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { TRACKER_TOKEN_SCOPE, TrackerTokenLabelSchema, TrackerTokenSchema } from "./tracker-token.js";

const record = {
  createdAt: 1_760_000_000_000,
  id: "c".repeat(64),
  label: "Gaming PC",
  lastUsedAt: null,
  scope: TRACKER_TOKEN_SCOPE,
  uid: "user-1",
};

describe("TrackerTokenSchema", () => {
  it("round-trips a never-used token record", () => {
    expect(S.decodeUnknownSync(TrackerTokenSchema)(record)).toEqual(record);
  });

  it("round-trips a used token record", () => {
    const used = { ...record, lastUsedAt: 1_760_000_360_000 };
    expect(S.decodeUnknownSync(TrackerTokenSchema)(used)).toEqual(used);
  });

  it("rejects any other scope", () => {
    expect(() => S.decodeUnknownSync(TrackerTokenSchema)({ ...record, scope: "admin" })).toThrow();
  });

  it("uses the battle-logs:write scope", () => {
    expect(TRACKER_TOKEN_SCOPE).toBe("battle-logs:write");
  });
});

describe("TrackerTokenLabelSchema", () => {
  it("trims the label", () => {
    expect(S.decodeUnknownSync(TrackerTokenLabelSchema)("  Gaming PC  ")).toBe("Gaming PC");
  });

  it("accepts 40 characters and rejects 41", () => {
    expect(S.decodeUnknownSync(TrackerTokenLabelSchema)("x".repeat(40))).toBe("x".repeat(40));
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("x".repeat(41))).toThrow();
  });

  it("rejects empty and whitespace-only labels", () => {
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("")).toThrow();
    expect(() => S.decodeUnknownSync(TrackerTokenLabelSchema)("   ")).toThrow();
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/types exec vitest run src/synced-log.test.ts src/tracker-token.test.ts
```
Expected: both files fail with `Failed to resolve import "./synced-log.js"` / `"./tracker-token.js"`.

### GREEN

Create `packages/types/src/synced-log.ts`:
```ts
import { Schema as S } from "effect";

/**
 * A battle log delivered by PTCGL Tracker (or pasted), keyed by
 * sha256(normalizeBattleLog(rawLog)). `rawLog` is the only copy until the
 * log is assigned to a Game; after that it is null.
 */

export const SyncedLogPreviewSchema = S.Struct({
  localPlayerName: S.NullOr(S.String),
  opponentArchetypeDetected: S.NullOr(S.String),
  opponentName: S.NullOr(S.String),
  players: S.Array(S.String),
  winner: S.NullOr(S.Literal("local", "opponent")),
});

export type SyncedLogPreview = S.Schema.Type<typeof SyncedLogPreviewSchema>;

export const SyncedLogSchema = S.Struct({
  appVersion: S.NullOr(S.String),
  gameId: S.NullOr(S.String),
  id: S.String,
  origin: S.Literal("paste", "tracker"),
  parseError: S.NullOr(S.String),
  playerName: S.NullOr(S.String),
  preview: S.NullOr(SyncedLogPreviewSchema),
  rawLog: S.NullOr(S.String),
  receivedAt: S.Number,
  savedAt: S.Number,
  status: S.Literal("assigned", "dismissed", "pending"),
  tokenId: S.NullOr(S.String),
});

export type SyncedLog = S.Schema.Type<typeof SyncedLogSchema>;
```

Create `packages/types/src/tracker-token.ts`:
```ts
import { Schema as S } from "effect";

/**
 * A personal PTCGL Tracker token record at `trackerTokens/{id}`. `id` is the
 * sha256 hex of the plaintext token; the plaintext is never stored.
 */

export const TRACKER_TOKEN_SCOPE = "battle-logs:write";

export const TrackerTokenSchema = S.Struct({
  createdAt: S.Number,
  id: S.String,
  label: S.String,
  lastUsedAt: S.NullOr(S.Number),
  scope: S.Literal(TRACKER_TOKEN_SCOPE),
  uid: S.String,
});

export type TrackerToken = S.Schema.Type<typeof TrackerTokenSchema>;

export const TrackerTokenLabelSchema = S.Trim.pipe(S.minLength(1), S.maxLength(40));
```

Edit `packages/types/src/index.ts`:

old_str:
```ts
  ProReplayScenario,
  ReplayBoardState,
  SourceMatch,
} from "./pro-replay.js";
```
new_str:
```ts
  ProReplayScenario,
  ReplayBoardState,
  SourceMatch,
} from "./pro-replay.js";

export { SyncedLogPreviewSchema, SyncedLogSchema } from "./synced-log.js";
export type { SyncedLog, SyncedLogPreview } from "./synced-log.js";

export { TRACKER_TOKEN_SCOPE, TrackerTokenLabelSchema, TrackerTokenSchema } from "./tracker-token.js";
export type { TrackerToken } from "./tracker-token.js";
```

### Verify passes

```bash
pnpm --filter @pokedojo/types exec vitest run src/synced-log.test.ts src/tracker-token.test.ts
pnpm --filter @pokedojo/types exec eslint --fix src/synced-log.ts src/synced-log.test.ts src/tracker-token.ts src/tracker-token.test.ts src/index.ts
pnpm --filter @pokedojo/types typecheck
```
Expected: 13 tests pass; eslint and typecheck exit 0.

### Commit

```bash
git add packages/types/src/synced-log.ts packages/types/src/synced-log.test.ts packages/types/src/tracker-token.ts packages/types/src/tracker-token.test.ts packages/types/src/index.ts
git commit -m "feat(types): add synced log and tracker token schemas" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 3 — Normalising battle logs

`parseBattleLog` (`@dierkens.dev/ptcgl-battle-log-parser@1.1.0`) splits on `/\r?\n/u`, strips each line's trailing whitespace and skips blank lines. Leading whitespace is significant (`"- "` sub-entries, `"   • "` sub-strings), so normalisation strips trailing whitespace only and never trims the whole string.

**Files**
- Create: `packages/logic/src/game-log/normalize-battle-log.ts`
- Create: `packages/logic/src/game-log/normalize-battle-log.test.ts`
- Modify: `packages/logic/src/index.ts`

### RED

Create `packages/logic/src/game-log/normalize-battle-log.test.ts`:
```ts
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { normalizeBattleLog } from "./normalize-battle-log.js";
import { parseBattleLog } from "./npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

const FIXTURE_NAMES = [
  "slowking-vs-beedrill.log",
  "slowking-vs-froslass-mill.log",
  "slowking-vs-greninja.log",
  "dipplin-vs-mega-excadrill.log",
];

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

describe("normalizeBattleLog", () => {
  it("treats CRLF and LF line endings the same", () => {
    expect(normalizeBattleLog("Setup\r\nA drew a card.\r\n")).toBe(normalizeBattleLog("Setup\nA drew a card.\n"));
    expect(normalizeBattleLog("Setup\r\nA drew a card.\r\n")).toBe("Setup\nA drew a card.");
  });

  it("strips trailing spaces and tabs from every line", () => {
    expect(normalizeBattleLog("Setup  \nA drew a card.\t \n")).toBe("Setup\nA drew a card.");
  });

  it("drops blank and whitespace-only lines", () => {
    expect(normalizeBattleLog("\n\nSetup\n\n   \nA's Turn\n\t\nA drew a card.\n\n")).toBe("Setup\nA's Turn\nA drew a card.");
  });

  it("keeps leading whitespace, which marks sub-entries", () => {
    const raw = "A drew 7 cards for the opening hand.\n- 7 drawn cards.\n   • Slowpoke, Slowking\n";
    expect(normalizeBattleLog(raw)).toBe("A drew 7 cards for the opening hand.\n- 7 drawn cards.\n   • Slowpoke, Slowking");
  });

  it("is idempotent", () => {
    const once = normalizeBattleLog(load("slowking-vs-greninja.log"));
    expect(normalizeBattleLog(once)).toBe(once);
  });

  it.each(FIXTURE_NAMES)("parses %s identically after normalisation, even from CRLF", (name) => {
    const raw = load(name);
    const crlf = raw.replace(/\n/gu, "\r\n");
    const expected = Effect.runSync(parseBattleLog(raw));
    expect(Effect.runSync(parseBattleLog(normalizeBattleLog(raw)))).toEqual(expected);
    expect(Effect.runSync(parseBattleLog(normalizeBattleLog(crlf)))).toEqual(expected);
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/normalize-battle-log.test.ts
```
Expected: fails with `Failed to resolve import "./normalize-battle-log.js"`.

### GREEN

Create `packages/logic/src/game-log/normalize-battle-log.ts`:
```ts
/**
 * Canonical form of a battle log for identity (the Synced log key). Mirrors
 * exactly what `parseBattleLog` ignores: line endings, trailing whitespace and
 * blank lines. Two logs with the same normal form parse to the same AST.
 */
export const normalizeBattleLog = (raw: string): string =>
  raw
    .split(/\r?\n/u)
    .map((line) => line.replace(/\s+$/u, ""))
    .filter((line) => line !== "")
    // No whole-string trim: leading whitespace marks sub-entries and is significant to the parser.
    .join("\n");
```

Edit `packages/logic/src/index.ts`:

old_str:
```ts
export * from "./game-log/detect-archetype.js";
export * from "./game-log/npm-adapter.js";
```
new_str:
```ts
export * from "./game-log/detect-archetype.js";
export * from "./game-log/normalize-battle-log.js";
export * from "./game-log/npm-adapter.js";
```

### Verify passes

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/normalize-battle-log.test.ts
pnpm --filter @pokedojo/logic exec eslint --fix src/game-log/normalize-battle-log.ts src/game-log/normalize-battle-log.test.ts src/index.ts
pnpm --filter @pokedojo/logic typecheck
```
Expected: 9 tests pass (5 + 4 fixtures); eslint and typecheck exit 0.

### Commit

```bash
git add packages/logic/src/game-log/normalize-battle-log.ts packages/logic/src/game-log/normalize-battle-log.test.ts packages/logic/src/index.ts
git commit -m "feat(logic): add normalizeBattleLog for synced log identity" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 4a — Moving `collectPlayerNames` into logic

The preview builder needs the same player-name collection `resolvePlayers` uses. Move the private function out of `apps/web/app/features/workshop/mutations.ts` unchanged.

**Files**
- Create: `packages/logic/src/game-log/collect-player-names.ts`
- Create: `packages/logic/src/game-log/collect-player-names.test.ts`
- Modify: `packages/logic/src/index.ts`
- Modify: `apps/web/app/features/workshop/mutations.ts`

### RED

Create `packages/logic/src/game-log/collect-player-names.test.ts`:
```ts
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { collectPlayerNames } from "./collect-player-names.js";
import { parseBattleLog } from "./npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

describe("collectPlayerNames", () => {
  it("collects both players from a real log, sorted", () => {
    const parsed = Effect.runSync(parseBattleLog(readFileSync(join(FIXTURES, "slowking-vs-greninja.log"), "utf8")));
    expect(collectPlayerNames(parsed)).toEqual(["cdierkens", "Kingofslowbros"]);
  });

  it("collects both players when neither hand was revealed", () => {
    expect(collectPlayerNames(Effect.runSync(parseBattleLog(AMBIGUOUS_LOG)))).toEqual(["cdierkens", "Izunzun"]);
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/collect-player-names.test.ts
```
Expected: fails with `Failed to resolve import "./collect-player-names.js"`.

### GREEN

Create `packages/logic/src/game-log/collect-player-names.ts`:
```ts
import type { BattleLog } from "@pokedojo/types";

/** Every player name a parsed log mentions (turn titles and event actors), sorted. */
export function collectPlayerNames(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}
```

Edit `packages/logic/src/index.ts`:

old_str:
```ts
export * from "./game-log/detect-archetype.js";
```
new_str:
```ts
export * from "./game-log/collect-player-names.js";
export * from "./game-log/detect-archetype.js";
```

Edit `apps/web/app/features/workshop/mutations.ts` (three edits):

old_str:
```ts
import type { BattleLog, Deck, DeckVersion, Game } from "@pokedojo/types";
```
new_str:
```ts
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
```

old_str:
```ts
import {
  collectOpponentCardNames,
  deriveGameSummary,
```
new_str:
```ts
import {
  collectOpponentCardNames,
  collectPlayerNames,
  deriveGameSummary,
```

old_str:
```ts
function collectPlayerNames(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

const resolvePlayers = (
```
new_str:
```ts
const resolvePlayers = (
```

### Verify passes

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/collect-player-names.test.ts
pnpm --filter web exec vitest run app/features/workshop
pnpm --filter @pokedojo/logic exec eslint --fix src/game-log/collect-player-names.ts src/game-log/collect-player-names.test.ts src/index.ts
pnpm --filter web exec eslint --fix app/features/workshop/mutations.ts
pnpm --filter @pokedojo/logic typecheck
pnpm --filter web typecheck
```
Expected: 2 new logic tests pass; every workshop test still passes (behaviour unchanged); eslint and both typechecks exit 0.

### Commit

```bash
git add packages/logic/src/game-log/collect-player-names.ts packages/logic/src/game-log/collect-player-names.test.ts packages/logic/src/index.ts apps/web/app/features/workshop/mutations.ts
git commit -m "refactor(logic): move collectPlayerNames from workshop mutations into logic" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 4b — Building the synced-log preview

Returns `Effect.Effect<SyncedLogPreviewResult>` (error channel `never`): logic code here returns Effects and never runs them, so the parse failure is folded in with `Effect.either` and the caller runs the program.

**Files**
- Create: `packages/logic/src/game-log/synced-log-preview.ts`
- Create: `packages/logic/src/game-log/synced-log-preview.test.ts`
- Modify: `packages/logic/src/index.ts`

### RED

Create `packages/logic/src/game-log/synced-log-preview.test.ts`:
```ts
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { ArchetypeDetectionProfile } from "./detect-archetype.js";

import { buildSyncedLogPreview } from "./synced-log-preview.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

const GRENINJA: ArchetypeDetectionProfile = {
  archetype: "Mega Greninja ex",
  coreCards: [],
  signatureCards: ["Mega Greninja ex"],
};

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const build = (rawLog: string, playerName: null | string, profiles: readonly ArchetypeDetectionProfile[] = []) =>
  Effect.runSync(buildSyncedLogPreview({ playerName, profiles, rawLog }));

describe("buildSyncedLogPreview", () => {
  it("trusts a playerName that appears in the log", () => {
    expect(build(load("slowking-vs-greninja.log"), "Kingofslowbros")).toEqual({
      parseError: null,
      preview: {
        localPlayerName: "Kingofslowbros",
        opponentArchetypeDetected: null,
        opponentName: "cdierkens",
        players: ["cdierkens", "Kingofslowbros"],
        winner: "local",
      },
    });
  });

  it("falls back to detection when playerName is not in the log", () => {
    expect(build(load("slowking-vs-greninja.log"), "SomeoneElse")).toEqual({
      parseError: null,
      preview: {
        localPlayerName: "cdierkens",
        opponentArchetypeDetected: null,
        opponentName: "Kingofslowbros",
        players: ["cdierkens", "Kingofslowbros"],
        winner: "opponent",
      },
    });
  });

  it("falls back to detection when no playerName was sent", () => {
    expect(build(load("dipplin-vs-mega-excadrill.log"), null).preview).toEqual({
      localPlayerName: "cdierkens",
      opponentArchetypeDetected: null,
      opponentName: "Flyfrod",
      players: ["cdierkens", "Flyfrod"],
      winner: "local",
    });
  });

  it("detects the opponent archetype from the profiles once the side is known", () => {
    expect(build(load("slowking-vs-greninja.log"), "cdierkens", [GRENINJA]).preview?.opponentArchetypeDetected).toBe(
      "Mega Greninja ex",
    );
  });

  it("leaves the side unresolved when detection is ambiguous", () => {
    expect(build(AMBIGUOUS_LOG, null, [GRENINJA])).toEqual({
      parseError: null,
      preview: {
        localPlayerName: null,
        opponentArchetypeDetected: null,
        opponentName: null,
        players: ["cdierkens", "Izunzun"],
        winner: null,
      },
    });
  });

  it("returns no preview and the failing line for an unparseable log", () => {
    expect(build("Setup\nthis is not a battle log line\n", "cdierkens")).toEqual({
      parseError: "line 2: this is not a battle log line",
      preview: null,
    });
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/synced-log-preview.test.ts
```
Expected: fails with `Failed to resolve import "./synced-log-preview.js"`.

### GREEN

Create `packages/logic/src/game-log/synced-log-preview.ts`:
```ts
import type { BattleLog, SyncedLogPreview } from "@pokedojo/types";

import { Effect, Either } from "effect";

import type { ArchetypeDetectionProfile } from "./detect-archetype.js";

import { collectPlayerNames } from "./collect-player-names.js";
import { collectOpponentCardNames, detectOpponentArchetype } from "./detect-archetype.js";
import { deriveGameSummary, detectPlayers, parseBattleLog } from "./npm-adapter.js";

export interface BuildSyncedLogPreviewArgs {
  /** Envelope hint from the tracker; trusted only when the log names this player. */
  readonly playerName: null | string;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly rawLog: string;
}

export interface SyncedLogPreviewResult {
  readonly parseError: null | string;
  readonly preview: null | SyncedLogPreview;
}

const WINNER = { opponent: "opponent", self: "local" } as const;

const resolveLocalPlayer = (parsed: BattleLog, players: readonly string[], hint: null | string): null | string => {
  if (hint !== null && players.includes(hint)) return hint;
  return Either.match(detectPlayers(parsed), {
    onLeft: () => null,
    onRight: (detected) => detected.localPlayerName,
  });
};

/**
 * Read-time summary of a Synced log: players, side, winner and opponent
 * archetype. Never fails — an unparseable log yields `preview: null` plus the
 * offending line, an unresolvable side yields `localPlayerName: null`.
 */
export const buildSyncedLogPreview = (args: BuildSyncedLogPreviewArgs): Effect.Effect<SyncedLogPreviewResult> =>
  Effect.gen(function* () {
    const parsed = yield* Effect.either(parseBattleLog(args.rawLog));
    if (Either.isLeft(parsed)) {
      return { parseError: `line ${parsed.left.lineNumber}: ${parsed.left.line}`, preview: null };
    }

    const players = collectPlayerNames(parsed.right);
    const localPlayerName = resolveLocalPlayer(parsed.right, players, args.playerName);
    if (localPlayerName === null) {
      return {
        parseError: null,
        preview: { localPlayerName: null, opponentArchetypeDetected: null, opponentName: null, players, winner: null },
      };
    }

    const opponentName = players.find((name) => name !== localPlayerName) ?? null;
    // Re-parse with the side fixed, as addGame does; keep the side-less parse if that fails.
    const sided = yield* Effect.either(parseBattleLog(args.rawLog, { localPlayerName }));
    const log = Either.getOrElse(sided, () => parsed.right);
    const summary = deriveGameSummary(log, { localPlayerName });
    const opponentArchetypeDetected =
      opponentName === null
        ? null
        : (detectOpponentArchetype({
            opponentCardNames: collectOpponentCardNames(log, opponentName),
            profiles: args.profiles,
          })[0]?.archetype ?? null);

    return {
      parseError: null,
      preview: {
        localPlayerName,
        opponentArchetypeDetected,
        opponentName,
        players,
        winner: summary.winner === null ? null : WINNER[summary.winner],
      },
    };
  });
```

Edit `packages/logic/src/index.ts`:

old_str:
```ts
export * from "./game-log/npm-adapter.js";
```
new_str:
```ts
export * from "./game-log/npm-adapter.js";
export * from "./game-log/synced-log-preview.js";
```

### Verify passes

```bash
pnpm --filter @pokedojo/logic exec vitest run src/game-log/synced-log-preview.test.ts
pnpm --filter @pokedojo/logic exec eslint --fix src/game-log/synced-log-preview.ts src/game-log/synced-log-preview.test.ts src/index.ts
pnpm --filter @pokedojo/logic typecheck
```
Expected: 6 tests pass; eslint and typecheck exit 0.

### Commit

```bash
git add packages/logic/src/game-log/synced-log-preview.ts packages/logic/src/game-log/synced-log-preview.test.ts packages/logic/src/index.ts
git commit -m "feat(logic): build synced log previews from raw battle logs" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 5 — `SyncedLogStore` interface + in-memory implementation

Slice 1 needs only `get`, `create` and `countPending`. `listPending`, `findByGameId`, `save` and `assign` belong to Slices 2–3 and are **not** added here.

**DI decision:** the store stays uid-bound at construction, exactly like `WorkspaceStore`. The receive program takes a `storeFor: (uid) => Layer<SyncedLogStore, SyncedLogStoreError>` factory and provides it once the token has resolved the uid (task 11). The route passes `SyncedLogStoreLive`, mirroring `WorkspaceStoreLive(uid)` in `apps/web/app/lib/workshop.server.ts`. No extra `SyncedLogStores` service is needed.

**Files**
- Create: `packages/logic/src/tracker-sync/synced-log-store.ts`
- Create: `packages/logic/src/tracker-sync/in-memory-synced-log-store.ts`
- Create: `packages/logic/src/tracker-sync/in-memory-synced-log-store.test.ts`
- Create: `packages/logic/src/tracker-sync/index.ts`
- Modify: `packages/logic/src/index.ts`

### RED

Create `packages/logic/src/tracker-sync/in-memory-synced-log-store.test.ts`:
```ts
import type { SyncedLog } from "@pokedojo/types";

import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { makeInMemorySyncedLogStore } from "./in-memory-synced-log-store.js";
import { MAX_PENDING_SYNCED_LOGS } from "./synced-log-store.js";

const sampleLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
  appVersion: "1.4.0",
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: null,
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt: 1_000,
  status,
  tokenId: "token-1",
});

describe("InMemorySyncedLogStore", () => {
  it("creates once and reports exists on the second create", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    expect(await Effect.runPromise(store.create(sampleLog("k1")))).toBe("created");
    expect(await Effect.runPromise(store.create({ ...sampleLog("k1"), playerName: "other" }))).toBe("exists");
    const stored = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(stored)?.playerName).toBe("cdierkens");
  });

  it("returns none for an unknown key", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("counts only pending logs", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("builds an independent store per run", async () => {
    const first = await Effect.runPromise(makeInMemorySyncedLogStore);
    const second = await Effect.runPromise(makeInMemorySyncedLogStore);
    await Effect.runPromise(first.create(sampleLog("k1")));
    expect(Option.isNone(await Effect.runPromise(second.get("k1")))).toBe(true);
  });

  it("caps the Inbox at 500 pending logs", () => {
    expect(MAX_PENDING_SYNCED_LOGS).toBe(500);
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/logic exec vitest run src/tracker-sync/in-memory-synced-log-store.test.ts
```
Expected: fails with `Failed to resolve import "./in-memory-synced-log-store.js"`.

### GREEN

Create `packages/logic/src/tracker-sync/synced-log-store.ts`:
```ts
import type { SyncedLog } from "@pokedojo/types";

import { Context, Data, type Effect, type Option } from "effect";

/**
 * Uid-bound store for Synced logs (`workspaces/{uid}/syncedLogs/{logKey}`).
 * Implementations live outside `packages/logic`; `create` is the idempotency
 * point and must be atomic ("exists" when the key is already stored).
 */

export type SyncedLogCreateResult = "created" | "exists";

export interface SyncedLogStoreService {
  readonly countPending: Effect.Effect<number, SyncedLogStoreError>;
  readonly create: (log: SyncedLog) => Effect.Effect<SyncedLogCreateResult, SyncedLogStoreError>;
  readonly get: (logKey: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
}

export class SyncedLogStore extends Context.Tag("SyncedLogStore")<SyncedLogStore, SyncedLogStoreService>() {}

export class SyncedLogStoreError extends Data.TaggedError("SyncedLogStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Soft cap on pending Synced logs per uid; `countPending` is not transactional. */
export const MAX_PENDING_SYNCED_LOGS = 500;
```

Create `packages/logic/src/tracker-sync/in-memory-synced-log-store.ts`:
```ts
import type { SyncedLog } from "@pokedojo/types";

import { Effect, Layer, Option, Ref } from "effect";

import type { SyncedLogCreateResult, SyncedLogStoreService } from "./synced-log-store.js";

import { SyncedLogStore } from "./synced-log-store.js";

/** Pure in-memory `SyncedLogStore` for tests. Each run builds a fresh, empty store. */
export const makeInMemorySyncedLogStore: Effect.Effect<SyncedLogStoreService> = Effect.gen(function* () {
  const logsRef = yield* Ref.make(new Map<string, SyncedLog>());

  const service: SyncedLogStoreService = {
    countPending: Ref.get(logsRef).pipe(
      Effect.map((logs) => [...logs.values()].filter((log) => log.status === "pending").length),
    ),

    create: (log) =>
      Ref.modify(logsRef, (logs): readonly [SyncedLogCreateResult, Map<string, SyncedLog>] =>
        logs.has(log.id) ? ["exists", logs] : ["created", new Map(logs).set(log.id, log)],
      ),

    get: (logKey) => Ref.get(logsRef).pipe(Effect.map((logs) => Option.fromNullable(logs.get(logKey)))),
  };

  return service;
});

export const InMemorySyncedLogStoreLayer = Layer.effect(SyncedLogStore, makeInMemorySyncedLogStore);
```

Create `packages/logic/src/tracker-sync/index.ts`:
```ts
export * from "./in-memory-synced-log-store.js";
export * from "./synced-log-store.js";
```

Edit `packages/logic/src/index.ts`:

old_str:
```ts
export * from "./terms/frequency.js";
```
new_str:
```ts
export * from "./terms/frequency.js";
export * from "./tracker-sync/index.js";
```

### Verify passes

```bash
pnpm --filter @pokedojo/logic exec vitest run src/tracker-sync/in-memory-synced-log-store.test.ts
pnpm --filter @pokedojo/logic exec eslint --fix src/tracker-sync src/index.ts
pnpm --filter @pokedojo/logic typecheck
```
Expected: 5 tests pass; eslint and typecheck exit 0.

### Commit

```bash
git add packages/logic/src/tracker-sync packages/logic/src/index.ts
git commit -m "feat(logic): add SyncedLogStore service and in-memory store" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 6 — `TrackerTokenStore` interface + in-memory implementation

`packages/logic` stays platform-free: token generation and hashing are injected (`TrackerTokenCrypto`), and every clock-dependent method takes `now: number` (ms epoch).

**Files**
- Create: `packages/logic/src/tracker-sync/tracker-token-store.ts`
- Create: `packages/logic/src/tracker-sync/tracker-token-store.test.ts`
- Create: `packages/logic/src/tracker-sync/in-memory-tracker-token-store.ts`
- Create: `packages/logic/src/tracker-sync/in-memory-tracker-token-store.test.ts`
- Modify: `packages/logic/src/tracker-sync/index.ts`

### RED

Create `packages/logic/src/tracker-sync/tracker-token-store.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  isWellFormedTrackerToken,
  rateWindowKey,
  secondsUntilWindowEnd,
  shouldTouchLastUsed,
} from "./tracker-token-store.js";

const HOUR = 3_600_000;

describe("tracker token helpers", () => {
  it("accepts only pdj_ + 43 base64url characters", () => {
    expect(isWellFormedTrackerToken(`pdj_${"A".repeat(21)}_-${"9".repeat(20)}`)).toBe(true);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(42)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(44)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdk_${"a".repeat(43)}`)).toBe(false);
    expect(isWellFormedTrackerToken(`pdj_${"a".repeat(42)}=`)).toBe(false);
    expect(isWellFormedTrackerToken("")).toBe(false);
  });

  it("keys rate windows by UTC hour as yyyymmddhh", () => {
    expect(rateWindowKey(Date.UTC(2026, 9, 12, 14, 30))).toBe("2026101214");
    expect(rateWindowKey(Date.UTC(2026, 0, 2, 3, 59, 59))).toBe("2026010203");
  });

  it("counts seconds to the end of the current hour window", () => {
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 30))).toBe(1800);
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 0))).toBe(3600);
    expect(secondsUntilWindowEnd(Date.UTC(2026, 9, 12, 14, 59, 59, 500))).toBe(1);
  });

  it("touches lastUsedAt only when never used or more than an hour old", () => {
    const now = Date.UTC(2026, 9, 12, 14, 30);
    expect(shouldTouchLastUsed(null, now)).toBe(true);
    expect(shouldTouchLastUsed(now - HOUR, now)).toBe(false);
    expect(shouldTouchLastUsed(now - HOUR - 1, now)).toBe(true);
    expect(shouldTouchLastUsed(now - 60_000, now)).toBe(false);
  });
});
```

Create `packages/logic/src/tracker-sync/in-memory-tracker-token-store.test.ts`:
```ts
import { Effect, Either } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { TrackerTokenCrypto } from "./in-memory-tracker-token-store.js";

import { makeInMemoryTrackerTokenStore } from "./in-memory-tracker-token-store.js";
import { MAX_TRACKER_TOKENS_PER_UID, TRACKER_RATE_LIMIT_PER_HOUR } from "./tracker-token-store.js";

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const MINUTE = 60_000;

const fakeCrypto = (): TrackerTokenCrypto => {
  let counter = 0;
  return {
    generateToken: () => {
      counter += 1;
      return `pdj_${String(counter).padStart(43, "a")}`;
    },
    hashToken: vi.fn((token: string) => `hash-${token}`),
  };
};

const setup = async () => {
  const crypto = fakeCrypto();
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(crypto));
  return { crypto, store };
};

describe("InMemoryTrackerTokenStore", () => {
  it("mints a well-formed token and stores only its hash record", async () => {
    const { store } = await setup();
    const { record, token } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid: "alice" }));
    expect(token).toMatch(/^pdj_[A-Za-z0-9_-]{43}$/u);
    expect(record).toEqual({
      createdAt: NOW,
      id: `hash-${token}`,
      label: "Gaming PC",
      lastUsedAt: null,
      scope: "battle-logs:write",
      uid: "alice",
    });
  });

  it("refuses the 11th token for a uid without affecting other uids", async () => {
    const { store } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: MAX_TRACKER_TOKENS_PER_UID }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW + i, uid: "alice" }),
      ),
    );
    const eleventh = await Effect.runPromise(Effect.either(store.mint({ label: "One more", now: NOW, uid: "alice" })));
    expect(eleventh).toMatchObject({ _tag: "Left", left: { _tag: "TokenLimitError", limit: 10 } });
    const other = await Effect.runPromise(Effect.either(store.mint({ label: "Bob PC", now: NOW, uid: "bob" })));
    expect(Either.isRight(other)).toBe(true);
  });

  it("lists only the uid's own tokens, oldest first", async () => {
    const { store } = await setup();
    await Effect.runPromise(store.mint({ label: "Laptop", now: NOW + 5, uid: "alice" }));
    await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    await Effect.runPromise(store.mint({ label: "Desktop", now: NOW, uid: "alice" }));
    const listed = await Effect.runPromise(store.listForUid("alice"));
    expect(listed.map((token) => token.label)).toEqual(["Desktop", "Laptop"]);
  });

  it("revokes only for the owner; anyone else gets not-found", async () => {
    const { store } = await setup();
    const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    const stranger = await Effect.runPromise(Effect.either(store.revoke("bob", record.id)));
    expect(stranger).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError", id: record.id } });
    await Effect.runPromise(store.revoke("alice", record.id));
    const resolved = await Effect.runPromise(Effect.either(store.resolve(token, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
    expect(await Effect.runPromise(store.listForUid("alice"))).toEqual([]);
  });

  it("rejects a malformed token without hashing or reading it", async () => {
    const { crypto, store } = await setup();
    const resolved = await Effect.runPromise(Effect.either(store.resolve("pdj_short", NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "malformed" } });
    expect(crypto.hashToken).not.toHaveBeenCalled();
  });

  it("reports an unknown well-formed token", async () => {
    const { store } = await setup();
    const resolved = await Effect.runPromise(Effect.either(store.resolve(`pdj_${"z".repeat(43)}`, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("touches lastUsedAt on first use and then at most hourly", async () => {
    const { store } = await setup();
    const { token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    const lastUsed = async () => (await Effect.runPromise(store.listForUid("alice")))[0]?.lastUsedAt;

    await Effect.runPromise(store.resolve(token, NOW));
    expect(await lastUsed()).toBe(NOW);
    await Effect.runPromise(store.resolve(token, NOW + 30 * MINUTE));
    expect(await lastUsed()).toBe(NOW);
    await Effect.runPromise(store.resolve(token, NOW + 61 * MINUTE));
    expect(await lastUsed()).toBe(NOW + 61 * MINUTE);
  });

  it("allows 120 posts per hour window, then fails with the seconds left in the window", async () => {
    const { store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    const over = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(over).toMatchObject({ _tag: "Left", left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
    const nextHour = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW + 30 * MINUTE)));
    expect(Either.isRight(nextHour)).toBe(true);
  });

  it("drops a revoked token's rate windows", async () => {
    const { store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    await Effect.runPromise(store.revoke("alice", record.id));
    expect(Either.isRight(await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW))))).toBe(true);
  });
});
```

Note: `NOW + 30 * MINUTE` is 15:00 UTC, the next window.

### Verify fails

```bash
pnpm --filter @pokedojo/logic exec vitest run src/tracker-sync/tracker-token-store.test.ts src/tracker-sync/in-memory-tracker-token-store.test.ts
```
Expected: both files fail with `Failed to resolve import "./tracker-token-store.js"` / `"./in-memory-tracker-token-store.js"`.

### GREEN

Create `packages/logic/src/tracker-sync/tracker-token-store.ts`:
```ts
import type { TrackerToken } from "@pokedojo/types";

import { Context, Data, type Effect } from "effect";

/**
 * Global store of personal PTCGL Tracker tokens (`trackerTokens/{sha256}`).
 * Implementations live outside `packages/logic`. Clocks are passed in as
 * `now` (ms epoch) so the policy below stays pure and testable.
 */

export const TRACKER_TOKEN_PATTERN = /^pdj_[A-Za-z0-9_-]{43}$/u;
export const MAX_TRACKER_TOKENS_PER_UID = 10;
export const TRACKER_RATE_LIMIT_PER_HOUR = 120;

const HOUR_MS = 3_600_000;

export const isWellFormedTrackerToken = (token: string): boolean => TRACKER_TOKEN_PATTERN.test(token);

/** UTC hour bucket, `yyyymmddhh`. */
export const rateWindowKey = (now: number): string => new Date(now).toISOString().slice(0, 13).replace(/[-T]/gu, "");

export const secondsUntilWindowEnd = (now: number): number => Math.ceil((HOUR_MS - (now % HOUR_MS)) / 1000);

export const shouldTouchLastUsed = (lastUsedAt: null | number, now: number): boolean =>
  lastUsedAt === null || now - lastUsedAt > HOUR_MS;

export interface MintTrackerTokenArgs {
  readonly label: string;
  readonly now: number;
  readonly uid: string;
}

export interface MintedTrackerToken {
  readonly record: TrackerToken;
  /** Plaintext token; returned only from `mint`, never stored. */
  readonly token: string;
}

export interface TrackerTokenStoreService {
  readonly consumeRate: (id: string, now: number) => Effect.Effect<void, RateLimitedError | TrackerTokenStoreError>;
  readonly listForUid: (uid: string) => Effect.Effect<readonly TrackerToken[], TrackerTokenStoreError>;
  readonly mint: (args: MintTrackerTokenArgs) => Effect.Effect<MintedTrackerToken, TokenLimitError | TrackerTokenStoreError>;
  readonly resolve: (token: string, now: number) => Effect.Effect<TrackerToken, TrackerTokenError | TrackerTokenStoreError>;
  readonly revoke: (uid: string, id: string) => Effect.Effect<void, TrackerTokenNotFoundError | TrackerTokenStoreError>;
}

export class TrackerTokenStore extends Context.Tag("TrackerTokenStore")<TrackerTokenStore, TrackerTokenStoreService>() {}

/** 401: no bearer token, a token that fails the shape check, or one with no record (incl. revoked). */
export class TrackerTokenError extends Data.TaggedError("TrackerTokenError")<{
  readonly reason: "malformed" | "missing" | "unknown";
}> {}

export class TokenLimitError extends Data.TaggedError("TokenLimitError")<{
  readonly limit: number;
}> {}

export class RateLimitedError extends Data.TaggedError("RateLimitedError")<{
  readonly retryAfterSeconds: number;
}> {}

export class TrackerTokenNotFoundError extends Data.TaggedError("TrackerTokenNotFoundError")<{
  readonly id: string;
}> {}

export class TrackerTokenStoreError extends Data.TaggedError("TrackerTokenStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
```

Create `packages/logic/src/tracker-sync/in-memory-tracker-token-store.ts`:
```ts
import type { TrackerToken } from "@pokedojo/types";

import { TRACKER_TOKEN_SCOPE } from "@pokedojo/types";
import { Effect, Layer, Ref } from "effect";

import type { TrackerTokenStoreService } from "./tracker-token-store.js";

import {
  isWellFormedTrackerToken,
  MAX_TRACKER_TOKENS_PER_UID,
  RateLimitedError,
  rateWindowKey,
  secondsUntilWindowEnd,
  shouldTouchLastUsed,
  TokenLimitError,
  TRACKER_RATE_LIMIT_PER_HOUR,
  TrackerTokenError,
  TrackerTokenNotFoundError,
  TrackerTokenStore,
} from "./tracker-token-store.js";

/** Platform crypto, injected so `packages/logic` never imports `node:crypto`. */
export interface TrackerTokenCrypto {
  readonly generateToken: () => string;
  readonly hashToken: (token: string) => string;
}

/** Pure in-memory `TrackerTokenStore` for tests. Rate windows are keyed `${id}/${yyyymmddhh}`. */
export const makeInMemoryTrackerTokenStore = (crypto: TrackerTokenCrypto): Effect.Effect<TrackerTokenStoreService> =>
  Effect.gen(function* () {
    const recordsRef = yield* Ref.make(new Map<string, TrackerToken>());
    const windowsRef = yield* Ref.make(new Map<string, number>());

    const service: TrackerTokenStoreService = {
      consumeRate: (id, now) =>
        Effect.gen(function* () {
          const key = `${id}/${rateWindowKey(now)}`;
          const allowed = yield* Ref.modify(windowsRef, (windows): readonly [boolean, Map<string, number>] => {
            const count = windows.get(key) ?? 0;
            if (count >= TRACKER_RATE_LIMIT_PER_HOUR) return [false, windows];
            return [true, new Map(windows).set(key, count + 1)];
          });
          if (!allowed) {
            return yield* Effect.fail(new RateLimitedError({ retryAfterSeconds: secondsUntilWindowEnd(now) }));
          }
        }),

      listForUid: (uid) =>
        Ref.get(recordsRef).pipe(
          Effect.map((records) =>
            [...records.values()].filter((record) => record.uid === uid).sort((a, b) => a.createdAt - b.createdAt),
          ),
        ),

      mint: ({ label, now, uid }) =>
        Effect.gen(function* () {
          const token = crypto.generateToken();
          const record: TrackerToken = {
            createdAt: now,
            id: crypto.hashToken(token),
            label,
            lastUsedAt: null,
            scope: TRACKER_TOKEN_SCOPE,
            uid,
          };
          const created = yield* Ref.modify(recordsRef, (records): readonly [boolean, Map<string, TrackerToken>] => {
            const owned = [...records.values()].filter((existing) => existing.uid === uid).length;
            if (owned >= MAX_TRACKER_TOKENS_PER_UID) return [false, records];
            return [true, new Map(records).set(record.id, record)];
          });
          if (!created) return yield* Effect.fail(new TokenLimitError({ limit: MAX_TRACKER_TOKENS_PER_UID }));
          return { record, token };
        }),

      resolve: (token, now) =>
        Effect.gen(function* () {
          if (!isWellFormedTrackerToken(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "malformed" }));
          const id = crypto.hashToken(token);
          const record = (yield* Ref.get(recordsRef)).get(id);
          if (record === undefined) return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
          if (shouldTouchLastUsed(record.lastUsedAt, now)) {
            yield* Ref.update(recordsRef, (records) => new Map(records).set(id, { ...record, lastUsedAt: now }));
          }
          return record;
        }),

      revoke: (uid, id) =>
        Effect.gen(function* () {
          const record = (yield* Ref.get(recordsRef)).get(id);
          if (record === undefined || record.uid !== uid) {
            return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
          }
          yield* Ref.update(recordsRef, (records) => {
            const next = new Map(records);
            next.delete(id);
            return next;
          });
          yield* Ref.update(
            windowsRef,
            (windows) => new Map([...windows].filter(([key]) => !key.startsWith(`${id}/`))),
          );
        }),
    };

    return service;
  });

export const InMemoryTrackerTokenStoreLayer = (crypto: TrackerTokenCrypto) =>
  Layer.effect(TrackerTokenStore, makeInMemoryTrackerTokenStore(crypto));
```

Edit `packages/logic/src/tracker-sync/index.ts`:

old_str:
```ts
export * from "./in-memory-synced-log-store.js";
export * from "./synced-log-store.js";
```
new_str:
```ts
export * from "./in-memory-synced-log-store.js";
export * from "./in-memory-tracker-token-store.js";
export * from "./synced-log-store.js";
export * from "./tracker-token-store.js";
```

### Verify passes

```bash
pnpm --filter @pokedojo/logic exec vitest run src/tracker-sync
pnpm --filter @pokedojo/logic exec eslint --fix src/tracker-sync
pnpm --filter @pokedojo/logic typecheck
```
Expected: 18 tests pass (5 synced-log store + 4 helpers + 9 token store); eslint and typecheck exit 0.

### Commit

```bash
git add packages/logic/src/tracker-sync
git commit -m "feat(logic): add TrackerTokenStore service, policy helpers and in-memory store" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 7 — Firestore `SyncedLogStore`

Mirrors `packages/db/src/workspace/workspace-store-firestore.ts`: uid-bound at construction (`isValidWorkspaceUid`), `fail`/`wrap` helpers, `decodeFirestoreDocOrFail` for the single read, spans per operation, `Layer`/`Live` pair. `create` uses `DocumentReference.create()`; gRPC `ALREADY_EXISTS` (code 6) becomes `"exists"`. No composite index is needed: `countPending` is a single-field equality inside one uid's subcollection (`firestore.indexes.json` doesn't exist and isn't added).

**Files**
- Create: `packages/db/src/tracker-sync/synced-log-store-firestore.ts`
- Create: `packages/db/src/tracker-sync/synced-log-store-firestore.emulator.test.ts`
- Modify: `packages/db/src/index.ts`

### RED

Create `packages/db/src/tracker-sync/synced-log-store-firestore.emulator.test.ts`:
```ts
/**
 * Integration test: the Firestore SyncedLogStore writes under
 * `workspaces/{uid}/syncedLogs/{logKey}`, creates exactly once under
 * concurrent posts, counts only pending logs and never crosses uids.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import type { SyncedLog } from "@pokedojo/types";

import { SyncedLogStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { FirestoreClient } from "../firestore-client.js";
import { getDb } from "../firestore.js";
import { makeFirestoreSyncedLogStore, SyncedLogStoreLayer } from "./synced-log-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const suffix = randomUUID().slice(0, 8);
const uidFor = (name: string) => `${name}-${suffix}`;

const sampleLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
  appVersion: "1.4.0",
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: {
    localPlayerName: "cdierkens",
    opponentArchetypeDetected: null,
    opponentName: "Kingofslowbros",
    players: ["cdierkens", "Kingofslowbros"],
    winner: "opponent",
  },
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt: 1_000,
  status,
  tokenId: "token-1",
});

describeEmulator("Firestore SyncedLogStore (emulator)", () => {
  it("creates exactly once when the same log is posted concurrently", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("race"));
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: 5 }, () => store.create(sampleLog("race-key"))),
        { concurrency: "unbounded" },
      ),
    );
    expect(results.filter((result) => result === "created")).toHaveLength(1);
    expect(results.filter((result) => result === "exists")).toHaveLength(4);
  });

  it("round-trips a log under the workspace path and returns none for a missing key", async () => {
    const uid = uidFor("roundtrip");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    const loaded = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(loaded)).toEqual(sampleLog("k1"));
    const raw = await db.collection("workspaces").doc(uid).collection("syncedLogs").doc("k1").get();
    expect(raw.exists).toBe(true);
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("counts only pending logs", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("count"));
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("never reads another uid's logs", async () => {
    await Effect.runPromise(makeFirestoreSyncedLogStore(db, uidFor("owner")).create(sampleLog("private")));
    const stranger = makeFirestoreSyncedLogStore(db, uidFor("stranger"));
    expect(Option.isNone(await Effect.runPromise(stranger.get("private")))).toBe(true);
    expect(await Effect.runPromise(stranger.countPending)).toBe(0);
  });

  it("fails every operation for a uid that is not a single path segment", async () => {
    const store = makeFirestoreSyncedLogStore(db, "a/b");
    const write = await Effect.runPromise(Effect.either(store.create(sampleLog("x"))));
    expect(write).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
    const layer = SyncedLogStoreLayer("a/b").pipe(Layer.provide(Layer.succeed(FirestoreClient, { db })));
    const viaLayer = await Effect.runPromise(
      Effect.either(Effect.flatMap(SyncedLogStore, (store) => store.countPending).pipe(Effect.provide(layer))),
    );
    expect(viaLayer).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
  });
});
```

### Verify fails

```bash
bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db exec vitest run --config vitest.emulator.config.ts src/tracker-sync/synced-log-store-firestore.emulator.test.ts
```
Expected: fails with `Failed to resolve import "./synced-log-store-firestore.js"`.

### GREEN

Create `packages/db/src/tracker-sync/synced-log-store-firestore.ts`:
```ts
/**
 * Server-side `SyncedLogStore` backed by the admin Firestore client.
 *
 * Documents live at `workspaces/{uid}/syncedLogs/{logKey}`. The adapter is
 * bound to one uid at construction, like `WorkspaceStore`, so a store for one
 * user cannot address another user's subtree. `create` is the idempotency
 * point: Firestore `create()` fails with ALREADY_EXISTS, mapped to "exists".
 */
import type { Firestore } from "@google-cloud/firestore";
import type { SyncedLogCreateResult, SyncedLogStoreService } from "@pokedojo/logic";
import type { SyncedLog } from "@pokedojo/types";

import { SyncedLogStore, SyncedLogStoreError } from "@pokedojo/logic";
import { SyncedLogSchema } from "@pokedojo/types";
import { Data, Effect, Layer, Option } from "effect";

import { decodeFirestoreDocOrFail } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { isValidWorkspaceUid } from "../workspace/workspace-store-firestore.js";

const WORKSPACES = "workspaces";
const SYNCED_LOGS = "syncedLogs";
const ALREADY_EXISTS = 6;

const decodeSyncedLogOrFail = decodeFirestoreDocOrFail(SyncedLogSchema);

const fail = (message: string, cause?: unknown) => new SyncedLogStoreError({ cause, message });

const wrap = <A>(run: () => Promise<A>, message: string) =>
  Effect.tryPromise({ catch: (cause) => fail(message, cause), try: run });

const invalidUid = (uid: string) =>
  fail(`Invalid workspace uid: ${JSON.stringify(uid)} is not a single path segment`);

/** Internal signal: the doc already exists. Never escapes `create`. */
class SyncedLogExistsError extends Data.TaggedError("SyncedLogExistsError")<{
  readonly id: string;
}> {}

const isAlreadyExists = (cause: unknown): boolean =>
  typeof cause === "object" && cause !== null && "code" in cause && cause.code === ALREADY_EXISTS;

const rejectedStore = (uid: string): SyncedLogStoreService => {
  const rejected = Effect.fail(invalidUid(uid));
  return {
    countPending: rejected,
    create: () => rejected,
    get: () => rejected,
  };
};

export function makeFirestoreSyncedLogStore(db: Firestore, uid: string): SyncedLogStoreService {
  if (!isValidWorkspaceUid(uid)) return rejectedStore(uid);

  const col = db.collection(WORKSPACES).doc(uid).collection(SYNCED_LOGS);
  const span = (op: string, id?: string) =>
    Effect.withSpan(`db.syncedLog.${op}`, { attributes: id === undefined ? {} : { "db.syncedLog.id": id } });

  return {
    countPending: wrap(() => col.where("status", "==", "pending").count().get(), "countPending failed").pipe(
      Effect.map((snapshot) => snapshot.data().count),
      span("countPending"),
    ),

    create: (log) =>
      Effect.tryPromise({
        catch: (cause) => (isAlreadyExists(cause) ? new SyncedLogExistsError({ id: log.id }) : fail("create failed", cause)),
        try: () => col.doc(log.id).create(log),
      }).pipe(
        Effect.as<SyncedLogCreateResult>("created"),
        Effect.catchTag("SyncedLogExistsError", () => Effect.succeed<SyncedLogCreateResult>("exists")),
        span("create", log.id),
      ),

    get: (logKey) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.doc(logKey).get(), "get failed");
        if (!snap.exists) return Option.none<SyncedLog>();
        const log = yield* decodeSyncedLogOrFail({
          collection: SYNCED_LOGS,
          docId: snap.id,
          operation: "get",
          raw: snap.data(),
        }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
        return Option.some(log);
      }).pipe(span("get", logKey)),
  };
}

/**
 * Request-scoped Layer: build one per request from the uid the tracker token
 * resolved to. Fails construction with `SyncedLogStoreError` on an invalid uid.
 */
export const SyncedLogStoreLayer = (uid: string) =>
  Layer.effect(
    SyncedLogStore,
    Effect.gen(function* () {
      if (!isValidWorkspaceUid(uid)) return yield* Effect.fail(invalidUid(uid));
      const { db } = yield* FirestoreClient;
      return makeFirestoreSyncedLogStore(db, uid);
    }),
  );

export const SyncedLogStoreLive = (uid: string) => SyncedLogStoreLayer(uid).pipe(Layer.provide(FirestoreClientLive));
```

Edit `packages/db/src/index.ts`:

old_str:
```ts
export { makeFirestoreWorkspaceStore, WorkspaceStoreLayer, WorkspaceStoreLive } from './workspace/workspace-store-firestore.js';
```
new_str:
```ts
export { makeFirestoreSyncedLogStore, SyncedLogStoreLayer, SyncedLogStoreLive } from './tracker-sync/synced-log-store-firestore.js';
export { makeFirestoreWorkspaceStore, WorkspaceStoreLayer, WorkspaceStoreLive } from './workspace/workspace-store-firestore.js';
```

### Verify passes

```bash
bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db exec vitest run --config vitest.emulator.config.ts src/tracker-sync/synced-log-store-firestore.emulator.test.ts
pnpm --filter @pokedojo/db exec eslint --fix src/tracker-sync src/index.ts
pnpm --filter @pokedojo/db typecheck
pnpm --filter @pokedojo/db test
```
Expected: 5 emulator tests pass; eslint and typecheck exit 0; the default (non-emulator) suite is unchanged and green.

### Commit

```bash
git add packages/db/src/tracker-sync/synced-log-store-firestore.ts packages/db/src/tracker-sync/synced-log-store-firestore.emulator.test.ts packages/db/src/index.ts
git commit -m "feat(db): add Firestore SyncedLogStore with idempotent create" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 8 — Firestore `TrackerTokenStore`

Top-level `trackerTokens/{sha256hex}`; rate windows at `trackerTokens/{id}/windows/{yyyymmddhh}` `{ count }`, incremented in a transaction. `mint` counts the uid's tokens inside the same transaction that creates the record. `listForUid` is a single-field equality (`uid`), so no composite index. `revoke` checks ownership, then `recursiveDelete` removes the windows and the doc. The `lastUsedAt` touch is awaited but can never fail `resolve`: a write failure is logged with `Effect.logWarning` (the repo's recover-and-log pattern in `identity.server.ts`).

**Files**
- Create: `packages/db/src/tracker-sync/tracker-token-store-firestore.ts`
- Create: `packages/db/src/tracker-sync/tracker-token-store-firestore.emulator.test.ts`
- Modify: `packages/db/src/index.ts`

### RED

Create `packages/db/src/tracker-sync/tracker-token-store-firestore.emulator.test.ts`:
```ts
/**
 * Integration test: the Firestore TrackerTokenStore mints hash-keyed records,
 * enforces the per-uid cap and the hourly rate window transactionally, and
 * revoke deletes the windows subcollection with the token.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import { MAX_TRACKER_TOKENS_PER_UID, TRACKER_RATE_LIMIT_PER_HOUR } from "@pokedojo/logic";
import { Effect, Either } from "effect";
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import {
  generateTrackerToken,
  hashTrackerToken,
  makeFirestoreTrackerTokenStore,
} from "./tracker-token-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const store = makeFirestoreTrackerTokenStore(db);
const suffix = randomUUID().slice(0, 8);
const uidFor = (name: string) => `${name}-${suffix}`;

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const HOUR = 3_600_000;

describe("tracker token crypto", () => {
  it("generates pdj_ + 43 base64url characters, unique per call", () => {
    const first = generateTrackerToken();
    expect(first).toMatch(/^pdj_[A-Za-z0-9_-]{43}$/u);
    expect(generateTrackerToken()).not.toBe(first);
  });

  it("hashes with sha256 hex", () => {
    expect(hashTrackerToken("pdj_x")).toBe(createHash("sha256").update("pdj_x").digest("hex"));
    expect(hashTrackerToken("pdj_x")).toMatch(/^[0-9a-f]{64}$/u);
  });
});

describeEmulator("Firestore TrackerTokenStore (emulator)", () => {
  it("mints, resolves and touches lastUsedAt", async () => {
    const uid = uidFor("mint");
    const { record, token } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid }));
    expect(record.id).toBe(hashTrackerToken(token));
    const raw = await db.collection("trackerTokens").doc(record.id).get();
    expect(raw.get("uid")).toBe(uid);
    expect(JSON.stringify(raw.data())).not.toContain(token);

    const resolved = await Effect.runPromise(store.resolve(token, NOW + 1000));
    expect(resolved.uid).toBe(uid);
    const listed = await Effect.runPromise(store.listForUid(uid));
    expect(listed.map((token) => token.lastUsedAt)).toEqual([NOW + 1000]);
  });

  it("refuses the 11th token for a uid", async () => {
    const uid = uidFor("cap");
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: MAX_TRACKER_TOKENS_PER_UID }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW + i, uid }),
      ),
    );
    const eleventh = await Effect.runPromise(Effect.either(store.mint({ label: "One more", now: NOW, uid })));
    expect(eleventh).toMatchObject({ _tag: "Left", left: { _tag: "TokenLimitError", limit: 10 } });
    expect(await Effect.runPromise(store.listForUid(uid))).toHaveLength(10);
  }, 30_000);

  it("allows 120 posts per hour window, then fails until the next hour", async () => {
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: uidFor("rate") }));
    await Effect.runPromise(Effect.repeatN(store.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    const over = await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW)));
    expect(over).toMatchObject({ _tag: "Left", left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
    const window = await db.collection("trackerTokens").doc(record.id).collection("windows").doc("2026101214").get();
    expect(window.get("count")).toBe(120);
    expect(Either.isRight(await Effect.runPromise(Effect.either(store.consumeRate(record.id, NOW + HOUR))))).toBe(true);
  }, 30_000);

  it("revokes for the owner only and deletes the token's windows", async () => {
    const uid = uidFor("revoke");
    const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid }));
    await Effect.runPromise(store.consumeRate(record.id, NOW));

    const stranger = await Effect.runPromise(Effect.either(store.revoke(uidFor("stranger"), record.id)));
    expect(stranger).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError" } });

    await Effect.runPromise(store.revoke(uid, record.id));
    const windows = await db.collection("trackerTokens").doc(record.id).collection("windows").get();
    expect(windows.size).toBe(0);
    const resolved = await Effect.runPromise(Effect.either(store.resolve(token, NOW)));
    expect(resolved).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("reports malformed tokens and malformed ids without reading", async () => {
    const malformed = await Effect.runPromise(Effect.either(store.resolve("pdj_short", NOW)));
    expect(malformed).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenError", reason: "malformed" } });
    const badId = await Effect.runPromise(Effect.either(store.revoke(uidFor("x"), "../escape")));
    expect(badId).toMatchObject({ _tag: "Left", left: { _tag: "TrackerTokenNotFoundError" } });
  });
});
```

### Verify fails

```bash
bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db exec vitest run --config vitest.emulator.config.ts src/tracker-sync/tracker-token-store-firestore.emulator.test.ts
```
Expected: fails with `Failed to resolve import "./tracker-token-store-firestore.js"`.

### GREEN

Create `packages/db/src/tracker-sync/tracker-token-store-firestore.ts`:
```ts
/**
 * Server-side `TrackerTokenStore` backed by the admin Firestore client.
 *
 * Records live at `trackerTokens/{sha256(token) hex}`; the plaintext token is
 * never stored. Hourly rate windows live at
 * `trackerTokens/{id}/windows/{yyyymmddhh}` as `{ count }`.
 */
import type { Firestore } from "@google-cloud/firestore";
import type { TrackerTokenStoreService } from "@pokedojo/logic";
import type { TrackerToken } from "@pokedojo/types";

import {
  isWellFormedTrackerToken,
  MAX_TRACKER_TOKENS_PER_UID,
  RateLimitedError,
  rateWindowKey,
  secondsUntilWindowEnd,
  shouldTouchLastUsed,
  TokenLimitError,
  TRACKER_RATE_LIMIT_PER_HOUR,
  TrackerTokenError,
  TrackerTokenNotFoundError,
  TrackerTokenStore,
  TrackerTokenStoreError,
} from "@pokedojo/logic";
import { TRACKER_TOKEN_SCOPE, TrackerTokenSchema } from "@pokedojo/types";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

const TRACKER_TOKENS = "trackerTokens";
const WINDOWS = "windows";
const TOKEN_ID = /^[0-9a-f]{64}$/u;

const decodeTokenOrFail = decodeFirestoreDocOrFail(TrackerTokenSchema);
const decodeTokens = decodeFirestoreDocs(TrackerTokenSchema);

/** `pdj_` + 32 random bytes as base64url (43 chars, no padding). */
export const generateTrackerToken = (): string => `pdj_${randomBytes(32).toString("base64url")}`;

export const hashTrackerToken = (token: string): string => createHash("sha256").update(token).digest("hex");

const fail = (message: string, cause?: unknown) => new TrackerTokenStoreError({ cause, message });

const wrap = <A>(run: () => Promise<A>, message: string) =>
  Effect.tryPromise({ catch: (cause) => fail(message, cause), try: run });

export function makeFirestoreTrackerTokenStore(db: Firestore): TrackerTokenStoreService {
  const col = db.collection(TRACKER_TOKENS);
  const span = (op: string) => Effect.withSpan(`db.trackerToken.${op}`);

  const getRecord = (id: string, operation: string): Effect.Effect<Option.Option<TrackerToken>, TrackerTokenStoreError> =>
    Effect.gen(function* () {
      const snap = yield* wrap(() => col.doc(id).get(), `${operation} failed`);
      if (!snap.exists) return Option.none<TrackerToken>();
      const record = yield* decodeTokenOrFail({
        collection: TRACKER_TOKENS,
        docId: snap.id,
        operation,
        raw: snap.data(),
      }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
      return Option.some(record);
    });

  return {
    consumeRate: (id, now) =>
      Effect.gen(function* () {
        const window = col.doc(id).collection(WINDOWS).doc(rateWindowKey(now));
        const allowed = yield* wrap(
          () =>
            db.runTransaction(async (tx) => {
              const snapshot = await tx.get(window);
              const current: unknown = snapshot.get("count");
              const count = typeof current === "number" ? current : 0;
              if (count >= TRACKER_RATE_LIMIT_PER_HOUR) return false;
              tx.set(window, { count: count + 1 });
              return true;
            }),
          "consumeRate failed",
        );
        if (!allowed) {
          return yield* Effect.fail(new RateLimitedError({ retryAfterSeconds: secondsUntilWindowEnd(now) }));
        }
      }).pipe(span("consumeRate")),

    listForUid: (uid) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.where("uid", "==", uid).get(), "listForUid failed");
        const tokens = yield* decodeTokens({
          collection: TRACKER_TOKENS,
          docs: snap.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
          operation: "listForUid",
        });
        return [...tokens].sort((a, b) => a.createdAt - b.createdAt);
      }).pipe(span("listForUid")),

    mint: ({ label, now, uid }) =>
      Effect.gen(function* () {
        const token = generateTrackerToken();
        const record: TrackerToken = {
          createdAt: now,
          id: hashTrackerToken(token),
          label,
          lastUsedAt: null,
          scope: TRACKER_TOKEN_SCOPE,
          uid,
        };
        const created = yield* wrap(
          () =>
            db.runTransaction(async (tx) => {
              const existing = await tx.get(col.where("uid", "==", uid));
              if (existing.size >= MAX_TRACKER_TOKENS_PER_UID) return false;
              tx.create(col.doc(record.id), record);
              return true;
            }),
          "mint failed",
        );
        if (!created) return yield* Effect.fail(new TokenLimitError({ limit: MAX_TRACKER_TOKENS_PER_UID }));
        return { record, token };
      }).pipe(span("mint")),

    resolve: (token, now) =>
      Effect.gen(function* () {
        if (!isWellFormedTrackerToken(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "malformed" }));
        const record = yield* getRecord(hashTrackerToken(token), "resolve");
        if (Option.isNone(record)) return yield* Effect.fail(new TrackerTokenError({ reason: "unknown" }));
        if (shouldTouchLastUsed(record.value.lastUsedAt, now)) {
          yield* wrap(() => col.doc(record.value.id).update({ lastUsedAt: now }), "resolve: lastUsedAt touch failed").pipe(
            Effect.catchTag("TrackerTokenStoreError", (error) => Effect.logWarning(`tracker-token: ${error.message}`)),
          );
        }
        return record.value;
      }).pipe(span("resolve")),

    revoke: (uid, id) =>
      Effect.gen(function* () {
        if (!TOKEN_ID.test(id)) return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
        const record = yield* getRecord(id, "revoke");
        if (Option.isNone(record) || record.value.uid !== uid) {
          return yield* Effect.fail(new TrackerTokenNotFoundError({ id }));
        }
        yield* wrap(() => db.recursiveDelete(col.doc(id)), "revoke failed");
      }).pipe(span("revoke")),
  };
}

export const TrackerTokenStoreLayer = Layer.effect(
  TrackerTokenStore,
  Effect.map(FirestoreClient, ({ db }) => makeFirestoreTrackerTokenStore(db)),
);

export const TrackerTokenStoreLive = TrackerTokenStoreLayer.pipe(Layer.provide(FirestoreClientLive));
```

Edit `packages/db/src/index.ts`:

old_str:
```ts
export { makeFirestoreSyncedLogStore, SyncedLogStoreLayer, SyncedLogStoreLive } from './tracker-sync/synced-log-store-firestore.js';
```
new_str:
```ts
export { makeFirestoreSyncedLogStore, SyncedLogStoreLayer, SyncedLogStoreLive } from './tracker-sync/synced-log-store-firestore.js';
export { generateTrackerToken, hashTrackerToken, makeFirestoreTrackerTokenStore, TrackerTokenStoreLayer, TrackerTokenStoreLive } from './tracker-sync/tracker-token-store-firestore.js';
```

### Verify passes

```bash
bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db exec vitest run --config vitest.emulator.config.ts src/tracker-sync
pnpm --filter @pokedojo/db exec eslint --fix src/tracker-sync src/index.ts
pnpm --filter @pokedojo/db typecheck
```
Expected: 12 emulator tests pass (5 synced-log + 2 crypto + 5 token store); eslint and typecheck exit 0.

### Commit

```bash
git add packages/db/src/tracker-sync/tracker-token-store-firestore.ts packages/db/src/tracker-sync/tracker-token-store-firestore.emulator.test.ts packages/db/src/index.ts
git commit -m "feat(db): add Firestore TrackerTokenStore with hourly rate windows" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 9 — Envelope decoding + capped body reading

`readCappedBody` takes `Pick<Request, "body" | "headers">`, so tests can pass plain objects whose `body` comes from `new Response(text).body` (same `Body` type as `Request`) and whose `Content-Length` header lies.

**Files**
- Create: `apps/web/app/features/tracker-sync/envelope.ts`
- Create: `apps/web/app/features/tracker-sync/envelope.test.ts`

### RED

Create `apps/web/app/features/tracker-sync/envelope.test.ts`:
```ts
// @vitest-environment node
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { decodeEnvelope, MAX_BODY_BYTES, readCappedBody } from "./envelope";

const envelope = {
  appVersion: "1.4.0",
  log: "Setup\ncdierkens won the coin toss.\n",
  playerName: "cdierkens",
  savedAt: "2026-10-12T14:00:00Z",
  schemaVersion: 1,
};

const source = (text: string, headers: Record<string, string> = {}) => ({
  body: new Response(text).body,
  headers: new Headers(headers),
});

const decode = (value: unknown) =>
  Effect.runPromise(Effect.either(decodeEnvelope(typeof value === "string" ? value : JSON.stringify(value))));

describe("decodeEnvelope", () => {
  it("decodes a v1 envelope and converts savedAt to a Date", async () => {
    const result = await decode(envelope);
    expect(result).toMatchObject({
      _tag: "Right",
      right: { appVersion: "1.4.0", log: envelope.log, playerName: "cdierkens", schemaVersion: 1 },
    });
    if (result._tag === "Right") expect(result.right.savedAt.getTime()).toBe(Date.UTC(2026, 9, 12, 14));
  });

  it("ignores unknown properties and allows a missing playerName", async () => {
    const result = await decode({
      appVersion: envelope.appVersion,
      extra: true,
      log: envelope.log,
      savedAt: envelope.savedAt,
      schemaVersion: 1,
    });
    expect(result).toMatchObject({ _tag: "Right" });
    if (result._tag === "Right") expect(result.right.playerName).toBeUndefined();
  });

  it.each([
    ["not-json", "{"],
    ["unsupported-version", { ...envelope, schemaVersion: 2 }],
    ["empty-log", { ...envelope, log: "  \r\n\t" }],
    ["schema", { log: "Setup", schemaVersion: 1 }],
    ["schema", { ...envelope, savedAt: "not a date" }],
    ["schema", [1, 2]],
  ])("rejects with reason %s", async (reason, value) => {
    expect(await decode(value)).toMatchObject({ _tag: "Left", left: { _tag: "EnvelopeError", reason } });
  });
});

describe("readCappedBody", () => {
  it("reads a body under the cap", async () => {
    expect(await Effect.runPromise(readCappedBody(source("héllo"), MAX_BODY_BYTES))).toBe("héllo");
  });

  it("rejects on Content-Length before reading", async () => {
    const result = await Effect.runPromise(
      Effect.either(readCappedBody(source("tiny", { "content-length": String(MAX_BODY_BYTES + 1) }), MAX_BODY_BYTES)),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError", limit: MAX_BODY_BYTES } });
  });

  it("rejects a stream that exceeds the cap despite a small Content-Length", async () => {
    const result = await Effect.runPromise(
      Effect.either(readCappedBody(source("x".repeat(MAX_BODY_BYTES + 1), { "content-length": "10" }), MAX_BODY_BYTES)),
    );
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError" } });
  });

  it("counts bytes, not characters", async () => {
    const result = await Effect.runPromise(Effect.either(readCappedBody(source("é".repeat(3)), 5)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "PayloadTooLargeError", limit: 5 } });
  });

  it("treats a missing body as not-json", async () => {
    const result = await Effect.runPromise(Effect.either(readCappedBody({ body: null, headers: new Headers() }, 10)));
    expect(result).toMatchObject({ _tag: "Left", left: { _tag: "EnvelopeError", reason: "not-json" } });
  });

  it("caps at 256 KiB", () => {
    expect(MAX_BODY_BYTES).toBe(262_144);
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/envelope.test.ts
```
Expected: fails with `Failed to resolve import "./envelope"`.

### GREEN

Create `apps/web/app/features/tracker-sync/envelope.ts`:
```ts
import { Data, Effect, ParseResult, Schema } from "effect";

/** PTCGL Tracker log-sync envelope (contract v1) and the capped body reader. */

export const MAX_BODY_BYTES = 256 * 1024;

export class PayloadTooLargeError extends Data.TaggedError("PayloadTooLargeError")<{
  readonly limit: number;
}> {}

export class EnvelopeError extends Data.TaggedError("EnvelopeError")<{
  readonly message: string;
  readonly reason: "empty-log" | "not-json" | "schema" | "unsupported-version";
}> {}

export const EnvelopeV1Schema = Schema.Struct({
  appVersion: Schema.String,
  log: Schema.String,
  playerName: Schema.optional(Schema.String),
  savedAt: Schema.Date,
  schemaVersion: Schema.Literal(1),
});

export type EnvelopeV1 = Schema.Schema.Type<typeof EnvelopeV1Schema>;

const decodeJson = Schema.decodeUnknown(Schema.parseJson());
const decodeV1 = Schema.decodeUnknown(EnvelopeV1Schema, { onExcessProperty: "ignore" });

const hasForeignVersion = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  "schemaVersion" in value &&
  value.schemaVersion !== undefined &&
  value.schemaVersion !== 1;

export const decodeEnvelope = (text: string): Effect.Effect<EnvelopeV1, EnvelopeError> =>
  Effect.gen(function* () {
    const json = yield* decodeJson(text).pipe(
      Effect.mapError(() => new EnvelopeError({ message: "Body is not valid JSON", reason: "not-json" })),
    );
    if (hasForeignVersion(json)) {
      return yield* Effect.fail(new EnvelopeError({ message: "Only schemaVersion 1 is supported", reason: "unsupported-version" }));
    }
    const envelope = yield* decodeV1(json).pipe(
      Effect.mapError(
        (error) => new EnvelopeError({ message: ParseResult.TreeFormatter.formatErrorSync(error), reason: "schema" }),
      ),
    );
    if (envelope.log.trim() === "") {
      return yield* Effect.fail(new EnvelopeError({ message: "The log is empty", reason: "empty-log" }));
    }
    return envelope;
  });

const unreadable = () => new EnvelopeError({ message: "Request body could not be read", reason: "not-json" });

const readChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  chunks: Uint8Array[],
  total: number,
): Effect.Effect<{ readonly chunks: readonly Uint8Array[]; readonly total: number }, EnvelopeError | PayloadTooLargeError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => {
      if (chunk.done) return Effect.succeed({ chunks, total });
      const next = total + chunk.value.byteLength;
      if (next > limit) {
        return Effect.ignore(Effect.tryPromise({ catch: unreadable, try: () => reader.cancel() })).pipe(
          Effect.zipRight(Effect.fail(new PayloadTooLargeError({ limit }))),
        );
      }
      chunks.push(chunk.value);
      return readChunks(reader, limit, chunks, next);
    }),
  );

/** Reads the body as UTF-8, refusing anything over `limit` bytes by header or by stream. */
export const readCappedBody = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
): Effect.Effect<string, EnvelopeError | PayloadTooLargeError> =>
  Effect.gen(function* () {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limit) return yield* Effect.fail(new PayloadTooLargeError({ limit }));
    if (request.body === null) return yield* Effect.fail(unreadable());
    const { chunks, total } = yield* readChunks(request.body.getReader(), limit, [], 0);
    const bytes = new Uint8Array(total);
    chunks.reduce((offset, chunk) => {
      bytes.set(chunk, offset);
      return offset + chunk.byteLength;
    }, 0);
    return new TextDecoder().decode(bytes);
  });
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/envelope.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync
pnpm --filter web typecheck
```
Expected: 14 tests pass (2 decode + 6 rejection cases + 6 body); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/features/tracker-sync/envelope.ts apps/web/app/features/tracker-sync/envelope.test.ts
git commit -m "feat(web): decode tracker log-sync envelopes with a capped body reader" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 10 — Bearer resolution

Reads only the `Authorization` header (never cookies). Any non-Bearer scheme counts as `missing`.

**Files**
- Create: `apps/web/app/features/tracker-sync/require-tracker-token.ts`
- Create: `apps/web/app/features/tracker-sync/require-tracker-token.test.ts`

### RED

Create `apps/web/app/features/tracker-sync/require-tracker-token.test.ts`:
```ts
// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, TrackerTokenStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { readBearerToken, requireTrackerToken } from "./require-tracker-token";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);

const setup = async () => {
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
  const resolve = (headers: Record<string, string>) =>
    Effect.runPromise(
      Effect.either(
        requireTrackerToken({ headers: new Headers(headers) }, NOW).pipe(
          Effect.provide(Layer.succeed(TrackerTokenStore, store)),
        ),
      ),
    );
  return { record, resolve, token };
};

describe("readBearerToken", () => {
  it.each([
    ["Bearer abc", "abc"],
    ["bearer abc", "abc"],
    ["BEARER\tabc ", "abc"],
  ])("reads %j", (header, expected) => {
    expect(readBearerToken(new Headers({ authorization: header }))).toEqual(Option.some(expected));
  });

  it.each(["Basic abc", "Bearer", "Bearer a b", "abc"])("ignores %j", (header) => {
    expect(Option.isNone(readBearerToken(new Headers({ authorization: header })))).toBe(true);
  });

  it("returns none without the header", () => {
    expect(Option.isNone(readBearerToken(new Headers()))).toBe(true);
  });
});

describe("requireTrackerToken", () => {
  it("resolves a valid token to its record", async () => {
    const { record, resolve, token } = await setup();
    expect(await resolve({ authorization: `Bearer ${token}` })).toMatchObject({ _tag: "Right", right: { id: record.id, uid: "alice" } });
  });

  it("fails missing without a bearer header, even with a session cookie", async () => {
    const { resolve } = await setup();
    expect(await resolve({ cookie: "pokedojo-auth=session" })).toMatchObject({
      _tag: "Left",
      left: { _tag: "TrackerTokenError", reason: "missing" },
    });
  });

  it("fails malformed and unknown tokens", async () => {
    const { resolve } = await setup();
    expect(await resolve({ authorization: "Bearer pdj_short" })).toMatchObject({ left: { reason: "malformed" } });
    expect(await resolve({ authorization: `Bearer pdj_${"z".repeat(43)}` })).toMatchObject({ left: { reason: "unknown" } });
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/require-tracker-token.test.ts
```
Expected: fails with `Failed to resolve import "./require-tracker-token"`.

### GREEN

Create `apps/web/app/features/tracker-sync/require-tracker-token.ts`:
```ts
import type { TrackerToken } from "@pokedojo/types";

import { TrackerTokenError, TrackerTokenStore, type TrackerTokenStoreError } from "@pokedojo/logic";
import { Effect, Option } from "effect";

const BEARER = /^Bearer[ \t]+(\S+)[ \t]*$/iu;

export const readBearerToken = (headers: Headers): Option.Option<string> =>
  Option.fromNullable(headers.get("authorization")).pipe(
    Option.flatMap((header) => Option.fromNullable(BEARER.exec(header)?.[1])),
  );

/** Resolves the request's bearer token. Never reads cookies: the endpoint is token-only. */
export const requireTrackerToken = (
  request: Pick<Request, "headers">,
  now: number,
): Effect.Effect<TrackerToken, TrackerTokenError | TrackerTokenStoreError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const token = readBearerToken(request.headers);
    if (Option.isNone(token)) return yield* Effect.fail(new TrackerTokenError({ reason: "missing" }));
    const store = yield* TrackerTokenStore;
    return yield* store.resolve(token.value, now);
  });
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/require-tracker-token.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync
pnpm --filter web typecheck
```
Expected: 11 tests pass (3 read, 4 ignored, 1 absent header, 3 resolve); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/features/tracker-sync/require-tracker-token.ts apps/web/app/features/tracker-sync/require-tracker-token.test.ts
git commit -m "feat(web): resolve tracker bearer tokens" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 11 — Receive program

Steps run in the spec's order, cheapest first. A rejected request never reads the body before the token and rate checks pass, and never writes:
1. Resolve the bearer token (401).
2. `consumeRate` (429 + seconds to window end).
3. Read the capped body (413).
4. Decode the envelope (422).
5. `logKey = sha256hex(normalizeBattleLog(log))`.
6. Provide `storeFor(token.uid)`, then `get(logKey)`; if found, 200 with the current status (covers dismissed and assigned).
7. `countPending ≥ 500` → `InboxFullError` (429).
8. Build the preview (an unparseable log still stores, with `parseError`).
9. `create`. `"created"` → 201; `"exists"` (lost a race) → re-read → 200.

`savedAt = min(envelope.savedAt, now)`. `rawLog` keeps the original text; only the key uses the normalised form.

**Files**
- Create: `apps/web/app/features/tracker-sync/receive-battle-log.ts`
- Create: `apps/web/app/features/tracker-sync/receive-battle-log.test.ts`

### RED

Create `apps/web/app/features/tracker-sync/receive-battle-log.test.ts`:
```ts
// @vitest-environment node
import type { SyncedLog } from "@pokedojo/types";

import {
  makeInMemorySyncedLogStore,
  makeInMemoryTrackerTokenStore,
  SyncedLogStore,
  SyncedLogStoreError,
  type SyncedLogStoreService,
  TRACKER_RATE_LIMIT_PER_HOUR,
  type TrackerTokenCrypto,
  TrackerTokenStore,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { MAX_BODY_BYTES } from "./envelope";
import { receiveBattleLog, syncedLogKey } from "./receive-battle-log";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const LOG = readFileSync(
  new URL("../../../../../packages/logic/src/game-log/__tests__/fixtures/slowking-vs-greninja.log", import.meta.url),
  "utf8",
);

const envelopeFor = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    appVersion: "1.4.0",
    log: LOG,
    playerName: "Kingofslowbros",
    savedAt: "2026-10-12T14:00:00Z",
    schemaVersion: 1,
    ...overrides,
  });

const brokenStore: SyncedLogStoreService = {
  countPending: Effect.fail(new SyncedLogStoreError({ message: "down" })),
  create: () => Effect.fail(new SyncedLogStoreError({ message: "down" })),
  get: () => Effect.fail(new SyncedLogStoreError({ message: "down" })),
};

const setup = async () => {
  const tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const logs = await Effect.runPromise(makeInMemorySyncedLogStore);
  const { record, token } = await Effect.runPromise(tokens.mint({ label: "PC", now: NOW, uid: "alice" }));
  const storeFor = vi.fn((_uid: string) => Layer.succeed(SyncedLogStore, logs));

  const request = (body: string, options: { readonly auth?: null | string; readonly headers?: Record<string, string> } = {}) => {
    const auth = options.auth === undefined ? `Bearer ${token}` : options.auth;
    return {
      body: new Response(body).body,
      headers: new Headers({ ...(auth === null ? {} : { authorization: auth }), ...options.headers }),
    };
  };

  const receive = (
    body: string,
    options: {
      readonly auth?: null | string;
      readonly headers?: Record<string, string>;
      readonly now?: number;
      readonly store?: SyncedLogStoreService;
    } = {},
  ) =>
    Effect.runPromise(
      Effect.either(
        receiveBattleLog({
          loadProfiles: Effect.succeed([]),
          now: options.now ?? NOW,
          request: request(body, options),
          storeFor: options.store === undefined ? storeFor : () => Layer.succeed(SyncedLogStore, options.store ?? brokenStore),
        }).pipe(Effect.provide(Layer.succeed(TrackerTokenStore, tokens))),
      ),
    );

  const stored = async (key: string) => Option.getOrNull(await Effect.runPromise(logs.get(key)));
  const pending = () => Effect.runPromise(logs.countPending);

  return { logs, pending, receive, record, storeFor, stored, token, tokens };
};

describe("syncedLogKey", () => {
  it("is the sha256 hex of the normalised log, equal across CRLF and LF", () => {
    expect(syncedLogKey(LOG)).toMatch(/^[0-9a-f]{64}$/u);
    expect(syncedLogKey(LOG.replace(/\n/gu, "\r\n"))).toBe(syncedLogKey(LOG));
  });
});

describe("receiveBattleLog", () => {
  it("401 missing: no Authorization header", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: null })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "missing" },
    });
  });

  it("401 malformed: wrong token shape", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: "Bearer pdj_short" })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "malformed" },
    });
  });

  it("401 unknown: well-formed token with no record", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: `Bearer pdj_${"z".repeat(43)}` })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "unknown" },
    });
  });

  it("401 unknown: revoked token", async () => {
    const { receive, record, tokens } = await setup();
    await Effect.runPromise(tokens.revoke("alice", record.id));
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("413 when Content-Length is over the cap", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { headers: { "content-length": String(MAX_BODY_BYTES + 1) } })).toMatchObject({
      left: { _tag: "PayloadTooLargeError" },
    });
  });

  it("413 when the streamed body is over the cap", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor({ log: "x".repeat(MAX_BODY_BYTES) }))).toMatchObject({
      left: { _tag: "PayloadTooLargeError" },
    });
  });

  it.each([
    ["not-json", "{"],
    ["unsupported-version", envelopeFor({ schemaVersion: 2 })],
    ["empty-log", envelopeFor({ log: " \n " })],
    ["schema", JSON.stringify({ log: LOG, schemaVersion: 1 })],
  ])("422 %s", async (reason, body) => {
    const { pending, receive } = await setup();
    expect(await receive(body)).toMatchObject({ left: { _tag: "EnvelopeError", reason } });
    expect(await pending()).toBe(0);
  });

  it("429 after 120 posts in the hour window, with seconds to the window end", async () => {
    const { receive, record, tokens } = await setup();
    await Effect.runPromise(Effect.repeatN(tokens.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
  });

  it("429 when the Inbox already holds 500 pending logs", async () => {
    const { logs, pending, receive } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: 500 }, (_, i) => i), (i) =>
        logs.create({
          appVersion: null,
          gameId: null,
          id: `seed-${i}`,
          origin: "tracker",
          parseError: null,
          playerName: null,
          preview: null,
          rawLog: `seed ${i}`,
          receivedAt: NOW,
          savedAt: NOW,
          status: "pending",
          tokenId: null,
        }),
      ),
    );
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "InboxFullError", limit: 500 } });
    expect(await pending()).toBe(500);
  });

  it("503 when the Synced log store fails", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { store: brokenStore })).toMatchObject({ left: { _tag: "SyncedLogStoreError" } });
  });

  it("201 on first post, then 200 with the same id on re-post", async () => {
    const { receive, record, storeFor, stored } = await setup();
    const key = syncedLogKey(LOG);
    expect(await receive(envelopeFor())).toEqual({
      _tag: "Right",
      right: { body: { id: key, status: "pending" }, status: 201 },
    });
    expect(storeFor).toHaveBeenCalledWith("alice");
    const log: null | SyncedLog = await stored(key);
    expect(log).toMatchObject({
      appVersion: "1.4.0",
      gameId: null,
      id: key,
      origin: "tracker",
      parseError: null,
      playerName: "Kingofslowbros",
      preview: { localPlayerName: "Kingofslowbros", opponentName: "cdierkens", winner: "local" },
      rawLog: LOG,
      receivedAt: NOW,
      savedAt: Date.UTC(2026, 9, 12, 14),
      status: "pending",
      tokenId: record.id,
    });
    expect(await receive(envelopeFor())).toEqual({
      _tag: "Right",
      right: { body: { id: key, status: "pending" }, status: 200 },
    });
  });

  it("200 with the current status for a log already dismissed", async () => {
    const { logs, receive } = await setup();
    const key = syncedLogKey(LOG);
    await Effect.runPromise(
      logs.create({
        appVersion: "1.4.0",
        gameId: null,
        id: key,
        origin: "tracker",
        parseError: null,
        playerName: null,
        preview: null,
        rawLog: LOG,
        receivedAt: NOW,
        savedAt: NOW,
        status: "dismissed",
        tokenId: null,
      }),
    );
    expect(await receive(envelopeFor())).toMatchObject({ right: { body: { id: key, status: "dismissed" }, status: 200 } });
  });

  it("200 for a CRLF variant of an already-received log", async () => {
    const { receive } = await setup();
    await receive(envelopeFor());
    expect(await receive(envelopeFor({ log: LOG.replace(/\n/gu, "\r\n") }))).toMatchObject({
      right: { body: { id: syncedLogKey(LOG) }, status: 200 },
    });
  });

  it("clamps a future savedAt to the receive time", async () => {
    const { receive, stored } = await setup();
    await receive(envelopeFor({ savedAt: "2027-01-01T00:00:00Z" }));
    expect((await stored(syncedLogKey(LOG)))?.savedAt).toBe(NOW);
  });

  it("201 with a parseError for a log the parser can't read", async () => {
    const { receive, stored } = await setup();
    const rawLog = "Setup\nthis is not a battle log line\n";
    expect(await receive(envelopeFor({ log: rawLog, playerName: undefined }))).toMatchObject({ right: { status: 201 } });
    expect(await stored(syncedLogKey(rawLog))).toMatchObject({
      parseError: "line 2: this is not a battle log line",
      playerName: null,
      preview: null,
    });
  });

  it("writes nothing for a rejected request", async () => {
    const { pending, receive, storeFor } = await setup();
    await receive(envelopeFor(), { auth: null });
    await receive("{");
    expect(await pending()).toBe(0);
    expect(storeFor).not.toHaveBeenCalled();
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/receive-battle-log.test.ts
```
Expected: fails with `Failed to resolve import "./receive-battle-log"`.

### GREEN

Create `apps/web/app/features/tracker-sync/receive-battle-log.ts`:
```ts
import type { ArchetypeDetectionProfile } from "@pokedojo/logic";
import type { SyncedLog } from "@pokedojo/types";

import {
  buildSyncedLogPreview,
  MAX_PENDING_SYNCED_LOGS,
  normalizeBattleLog,
  type RateLimitedError,
  SyncedLogStore,
  type SyncedLogStoreError,
  type TrackerTokenError,
  TrackerTokenStore,
  type TrackerTokenStoreError,
} from "@pokedojo/logic";
import { Data, Effect, type Layer, Option } from "effect";
import { createHash } from "node:crypto";

import { decodeEnvelope, type EnvelopeError, type EnvelopeV1, MAX_BODY_BYTES, type PayloadTooLargeError, readCappedBody } from "./envelope";
import { requireTrackerToken } from "./require-tracker-token";

export class InboxFullError extends Data.TaggedError("InboxFullError")<{
  readonly limit: number;
}> {}

export interface ReceiveResult {
  readonly body: { readonly id: string; readonly status: SyncedLog["status"] };
  readonly status: 200 | 201;
}

export type ReceiveBattleLogError =
  | EnvelopeError
  | InboxFullError
  | PayloadTooLargeError
  | RateLimitedError
  | SyncedLogStoreError
  | TrackerTokenError
  | TrackerTokenStoreError;

export interface ReceiveBattleLogArgs {
  /** Archetype profiles for the preview; callers degrade read failures to `[]`. */
  readonly loadProfiles: Effect.Effect<readonly ArchetypeDetectionProfile[]>;
  readonly now: number;
  readonly request: Pick<Request, "body" | "headers">;
  /** Uid-bound store, built once the token has named the uid. */
  readonly storeFor: (uid: string) => Layer.Layer<SyncedLogStore, SyncedLogStoreError>;
}

/** Idempotency key: sha256 hex of the normalised log. */
export const syncedLogKey = (rawLog: string): string =>
  createHash("sha256").update(normalizeBattleLog(rawLog)).digest("hex");

const found = (log: SyncedLog): ReceiveResult => ({ body: { id: log.id, status: log.status }, status: 200 });

interface StoreLogArgs {
  readonly envelope: EnvelopeV1;
  readonly loadProfiles: ReceiveBattleLogArgs["loadProfiles"];
  readonly logKey: string;
  readonly now: number;
  readonly tokenId: string;
}

const storeLog = ({ envelope, loadProfiles, logKey, now, tokenId }: StoreLogArgs) =>
  Effect.gen(function* () {
    const store = yield* SyncedLogStore;
    const existing = yield* store.get(logKey);
    if (Option.isSome(existing)) return found(existing.value);

    const pending = yield* store.countPending;
    if (pending >= MAX_PENDING_SYNCED_LOGS) {
      return yield* Effect.fail(new InboxFullError({ limit: MAX_PENDING_SYNCED_LOGS }));
    }

    const playerName = envelope.playerName ?? null;
    const profiles = yield* loadProfiles;
    const { parseError, preview } = yield* buildSyncedLogPreview({ playerName, profiles, rawLog: envelope.log });
    const log: SyncedLog = {
      appVersion: envelope.appVersion,
      gameId: null,
      id: logKey,
      origin: "tracker",
      parseError,
      playerName,
      preview,
      rawLog: envelope.log,
      receivedAt: now,
      savedAt: Math.min(envelope.savedAt.getTime(), now),
      status: "pending",
      tokenId,
    };

    const outcome = yield* store.create(log);
    if (outcome === "created") {
      const created: ReceiveResult = { body: { id: logKey, status: log.status }, status: 201 };
      return created;
    }
    const winner = yield* store.get(logKey);
    return found(Option.getOrElse(winner, () => log));
  });

export const receiveBattleLog = ({
  loadProfiles,
  now,
  request,
  storeFor,
}: ReceiveBattleLogArgs): Effect.Effect<ReceiveResult, ReceiveBattleLogError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const token = yield* requireTrackerToken(request, now);
    const tokens = yield* TrackerTokenStore;
    yield* tokens.consumeRate(token.id, now);
    const text = yield* readCappedBody(request, MAX_BODY_BYTES);
    const envelope = yield* decodeEnvelope(text);
    const logKey = syncedLogKey(envelope.log);
    return yield* storeLog({ envelope, loadProfiles, logKey, now, tokenId: token.id }).pipe(
      Effect.provide(storeFor(token.uid)),
    );
  }).pipe(Effect.withSpan("tracker-sync.receiveBattleLog"));
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/receive-battle-log.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync
pnpm --filter web typecheck
```
Expected: 21 tests pass (1 key + 4 × 401 + 2 × 413 + 4 × 422 + 2 × 429 + 503 + 201/200 + dismissed + CRLF + clamp + parseError + no-write); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/features/tracker-sync/receive-battle-log.ts apps/web/app/features/tracker-sync/receive-battle-log.test.ts
git commit -m "feat(web): add the tracker battle-log receive program" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

> Note (impl): the two 201/200 assertions use `toMatchObject` — Effect `Either` carries an `_id` field that `toEqual` rejects. The file has 20 tests, not 21.

---

## Task 12 — Route `POST /api/battle-logs`

There are no existing `api.*` routes. `flatRoutes()` maps `app/routes/api.battle-logs.ts` to `/api/battle-logs`; with no default export it is a resource route. All error→HTTP mapping lives in one pure, exhaustive `switch` (`receiveErrorResponse`), run through `Effect.match`, so every tag is mapped at compile time and each status is unit-tested.

**Files**
- Create: `apps/web/app/features/tracker-sync/receive-response.ts`
- Create: `apps/web/app/features/tracker-sync/receive-response.test.ts`
- Create: `apps/web/app/routes/api.battle-logs.ts`
- Create: `apps/web/app/routes/api.battle-logs.test.ts`

### RED

Create `apps/web/app/features/tracker-sync/receive-response.test.ts`:
```ts
// @vitest-environment node
import { RateLimitedError, SyncedLogStoreError, TrackerTokenError, TrackerTokenStoreError } from "@pokedojo/logic";
import { describe, expect, it } from "vitest";

import { EnvelopeError, PayloadTooLargeError } from "./envelope";
import { InboxFullError } from "./receive-battle-log";
import { receiveErrorResponse, receiveSuccessResponse } from "./receive-response";

describe("receiveErrorResponse", () => {
  it("401 with the token reason", async () => {
    const response = receiveErrorResponse(new TrackerTokenError({ reason: "malformed" }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "TrackerTokenError", reason: "malformed" });
  });

  it("413 for an oversized body", async () => {
    const response = receiveErrorResponse(new PayloadTooLargeError({ limit: 262_144 }));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "PayloadTooLargeError" });
  });

  it("422 with the envelope reason", async () => {
    const response = receiveErrorResponse(new EnvelopeError({ message: "bad", reason: "unsupported-version" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "EnvelopeError", reason: "unsupported-version" });
  });

  it("429 with Retry-After for the rate limit", async () => {
    const response = receiveErrorResponse(new RateLimitedError({ retryAfterSeconds: 1800 }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(await response.json()).toEqual({ error: "RateLimitedError" });
  });

  it("429 with a one-hour Retry-After when the Inbox is full", async () => {
    const response = receiveErrorResponse(new InboxFullError({ limit: 500 }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3600");
    expect(await response.json()).toEqual({ error: "InboxFullError" });
  });

  it.each([
    new SyncedLogStoreError({ message: "down" }),
    new TrackerTokenStoreError({ message: "down" }),
  ])("503 for $_tag", async (error) => {
    const response = receiveErrorResponse(error);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: error._tag });
  });
});

describe("receiveSuccessResponse", () => {
  it("returns the status and { id, status } body", async () => {
    const response = receiveSuccessResponse({ body: { id: "abc", status: "pending" }, status: 201 });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: "abc", status: "pending" });
  });
});
```

Create `apps/web/app/routes/api.battle-logs.test.ts`:
```ts
// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemorySyncedLogStore, makeInMemoryTrackerTokenStore, SyncedLogStore, TrackerTokenStore } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Route wiring: flag gate, method guard, real program with in-memory stores
 * swapped in for the Firestore layers.
 */

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
const logs = await Effect.runPromise(makeInMemorySyncedLogStore);

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ArchetypeProfileQueriesLayer: Layer.succeed(actual.ArchetypeProfileQueries, {
      listAll: () => Effect.succeed([]),
    }),
    SyncedLogStoreLive: () => Layer.succeed(SyncedLogStore, logs),
    TrackerTokenStoreLive: Layer.succeed(TrackerTokenStore, tokens),
  };
});

const { action, loader } = await import("~/routes/api.battle-logs");

const LOG = readFileSync(
  new URL("../../../../packages/logic/src/game-log/__tests__/fixtures/slowking-vs-greninja.log", import.meta.url),
  "utf8",
);

const args = (request: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/api/battle-logs",
  request,
  url: new URL(request.url),
});

const envelope = JSON.stringify({ appVersion: "1.4.0", log: LOG, savedAt: "2026-10-12T14:00:00Z", schemaVersion: 1 });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/battle-logs", () => {
  it("answers GET with 405", async () => {
    const response = await loader(args(new Request("http://localhost/api/battle-logs")));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("answers PUT with 405", async () => {
    const response = await action(args(new Request("http://localhost/api/battle-logs", { body: envelope, method: "PUT" })));
    expect(response.status).toBe(405);
  });

  it("is 404 in production while the flag is off", async () => {
    vi.stubEnv("POKEDOJO_ENV", "prod");
    const request = new Request("https://pokedojo.pro/api/battle-logs", { body: envelope, method: "POST" });
    await expect(action(args(request))).rejects.toMatchObject({ status: 404 });
  });

  it("stores a posted log with 201, then answers 200, and 401 without a token", async () => {
    const { token } = await Effect.runPromise(tokens.mint({ label: "PC", now: Date.now(), uid: "alice" }));
    const post = (authorization: null | string) =>
      new Request("http://localhost/api/battle-logs", {
        body: envelope,
        headers: { "content-type": "application/json", ...(authorization === null ? {} : { authorization }) },
        method: "POST",
      });

    const first = await action(args(post(`Bearer ${token}`)));
    expect(first.status).toBe(201);
    const body: unknown = await first.json();
    expect(body).toMatchObject({ status: "pending" });
    expect(await Effect.runPromise(logs.countPending)).toBe(1);

    expect((await action(args(post(`Bearer ${token}`)))).status).toBe(200);

    const anonymous = await action(args(post(null)));
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: "TrackerTokenError", reason: "missing" });
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/receive-response.test.ts app/routes/api.battle-logs.test.ts
```
Expected: both files fail with `Failed to resolve import "./receive-response"` / `"~/routes/api.battle-logs"`.

### GREEN

Create `apps/web/app/features/tracker-sync/receive-response.ts`:
```ts
import type { ReceiveBattleLogError, ReceiveResult } from "./receive-battle-log";

const INBOX_FULL_RETRY_SECONDS = 3600;

/** The single place receive errors become HTTP. Exhaustive: a new error tag fails typecheck here. */
export const receiveErrorResponse = (error: ReceiveBattleLogError): Response => {
  switch (error._tag) {
    case "EnvelopeError":
      return Response.json({ error: error._tag, reason: error.reason }, { status: 422 });
    case "InboxFullError":
      return Response.json(
        { error: error._tag },
        { headers: { "Retry-After": String(INBOX_FULL_RETRY_SECONDS) }, status: 429 },
      );
    case "PayloadTooLargeError":
      return Response.json({ error: error._tag }, { status: 413 });
    case "RateLimitedError":
      return Response.json(
        { error: error._tag },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    case "SyncedLogStoreError":
    case "TrackerTokenStoreError":
      return Response.json({ error: error._tag }, { status: 503 });
    case "TrackerTokenError":
      return Response.json({ error: error._tag, reason: error.reason }, { status: 401 });
  }
};

export const receiveSuccessResponse = (result: ReceiveResult): Response =>
  Response.json(result.body, { status: result.status });
```

Create `apps/web/app/routes/api.battle-logs.ts`:
```ts
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, SyncedLogStoreLive, TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect } from "effect";

import { receiveBattleLog } from "~/features/tracker-sync/receive-battle-log";
import { receiveErrorResponse, receiveSuccessResponse } from "~/features/tracker-sync/receive-response";
import { requireFlag } from "~/lib/feature-flags.server";
import { TracingRuntime } from "~/lib/tracing.server";

/** PTCGL Tracker log-sync receiver. Bearer-token auth only; never reads the session cookie. */

const methodNotAllowed = () => new Response("Method Not Allowed", { headers: { Allow: "POST" }, status: 405 });

const loadProfiles = Effect.flatMap(ArchetypeProfileQueries, (queries) => queries.listAll()).pipe(
  Effect.provide(ArchetypeProfileQueriesLayer),
  Effect.catchAll((error) =>
    Effect.as(Effect.logWarning(`tracker-sync: archetype profiles unavailable: ${error._tag}`), []),
  ),
);

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  if (request.method !== "POST") return methodNotAllowed();
  return TracingRuntime.runPromise(
    receiveBattleLog({ loadProfiles, now: Date.now(), request, storeFor: SyncedLogStoreLive }).pipe(
      Effect.tapError((error) => Effect.logWarning(`tracker-sync: rejected ${error._tag}`)),
      Effect.match({ onFailure: receiveErrorResponse, onSuccess: receiveSuccessResponse }),
      Effect.provide(TrackerTokenStoreLive),
      Effect.withSpan("tracker-sync.receive"),
    ),
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return methodNotAllowed();
}
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/receive-response.test.ts app/routes/api.battle-logs.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync app/routes/api.battle-logs.ts app/routes/api.battle-logs.test.ts
pnpm --filter web typecheck
```
Expected: 12 tests pass (8 mapping + 4 route); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/features/tracker-sync/receive-response.ts apps/web/app/features/tracker-sync/receive-response.test.ts apps/web/app/routes/api.battle-logs.ts apps/web/app/routes/api.battle-logs.test.ts
git commit -m "feat(web): add POST /api/battle-logs behind the tracker-sync flag" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

> Note (impl): `app/routes/api.battle-logs.test.ts` was moved to `app/features/tracker-sync/api-battle-logs-route.test.ts` (found in Task 15): `flatRoutes()` registered the test file as a route and the dev server crashed on `vi.mock`.

---

## Task 13 — Connect page loader and actions

The route file is `app/routes/account_.tracker.tsx`. The trailing underscore makes the URL `/account/tracker` without nesting it under `account.tsx`, which has no `<Outlet />`. The action logic lives in `features/tracker-sync/connect-actions.ts` as Effects over `TrackerTokenStore`, so it is unit-testable with the in-memory store. The route only wires the flag, same-origin check, identity and layers, the same split as `features/workshop` + `lib/workshop.server.ts`. This task exports `loader`/`action` only; the default component and `meta` arrive in Task 14.

Only a signed-in, non-anonymous identity can list or mint. Anonymous and absent identities get `signedIn: false` from the loader and `401 unauthenticated` from the action.

**Files**
- Create: `apps/web/app/features/tracker-sync/connect-actions.ts`
- Create: `apps/web/app/features/tracker-sync/connect-actions.test.ts`
- Create: `apps/web/app/routes/account_.tracker.tsx`
- Create: `apps/web/app/routes/account_.tracker.test.ts`

### RED

Create `apps/web/app/features/tracker-sync/connect-actions.test.ts`:
```ts
// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, TrackerTokenStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  buildDestinationConfig,
  connectActionStatus,
  crossSiteRefused,
  trackerConnectAction,
  trackerConnectLoader,
} from "./connect-actions";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const ALICE = Option.some({ email: "alice@example.com", isAnonymous: false, uid: "alice" });
const ANON = Option.some({ email: null, isAnonymous: true, uid: "anon-1" });

const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
};

const setup = async () => {
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const provide = Effect.provide(Layer.succeed(TrackerTokenStore, store));
  const act = (fields: Record<string, string>, identity = ALICE, origin = "https://pokedojo.pro") =>
    Effect.runPromise(trackerConnectAction({ form: formOf(fields), identity, now: NOW, origin }).pipe(provide));
  const load = (identity: Parameters<typeof trackerConnectLoader>[0]) =>
    Effect.runPromise(trackerConnectLoader(identity).pipe(provide));
  return { act, load, store };
};

describe("buildDestinationConfig", () => {
  it("builds the PTCGL Tracker destination config", () => {
    expect(buildDestinationConfig("https://pokedojo.pro", "pdj_x")).toEqual({
      auth: { token: "pdj_x", type: "bearer" },
      name: "PokeDojo",
      ptcglTrackerDestination: 1,
      url: "https://pokedojo.pro/api/battle-logs",
    });
  });
});

describe("trackerConnectLoader", () => {
  it("is signed out for no identity and for anonymous identities", async () => {
    const { load } = await setup();
    const signedOut = { devices: [], maxDevices: 10, signedIn: false };
    expect(await load(Option.none())).toEqual(signedOut);
    expect(await load(ANON)).toEqual(signedOut);
  });

  it("lists the signed-in user's devices without exposing anything else", async () => {
    const { load, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "Gaming PC", now: NOW, uid: "alice" }));
    await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    expect(await load(ALICE)).toEqual({
      devices: [{ createdAt: NOW, id: record.id, label: "Gaming PC", lastUsedAt: null }],
      maxDevices: 10,
      signedIn: true,
    });
  });
});

describe("trackerConnectAction", () => {
  it("mints with a trimmed label and returns the config once", async () => {
    const { act, store } = await setup();
    const result = await act({ intent: "mint", label: "  Gaming PC  " });
    expect(result).toEqual({
      config: {
        auth: { token: expect.stringMatching(/^pdj_[A-Za-z0-9_-]{43}$/u), type: "bearer" },
        name: "PokeDojo",
        ptcglTrackerDestination: 1,
        url: "https://pokedojo.pro/api/battle-logs",
      },
      httpsWarning: false,
      intent: "mint",
      label: "Gaming PC",
      ok: true,
      tokenId: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    expect(await Effect.runPromise(store.listForUid("alice"))).toHaveLength(1);
  });

  it("warns when the origin is not https", async () => {
    const { act } = await setup();
    expect(await act({ intent: "mint", label: "Laptop" }, ALICE, "http://localhost:5173")).toMatchObject({
      config: { url: "http://localhost:5173/api/battle-logs" },
      httpsWarning: true,
    });
  });

  it.each(["", "   ", "x".repeat(41)])("rejects the label %j", async (label) => {
    const { act } = await setup();
    expect(await act({ intent: "mint", label })).toEqual({
      message: "Enter a device label of 1 to 40 characters.",
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses the 11th device", async () => {
    const { act, store } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: 10 }, (_, i) => i), (i) =>
        store.mint({ label: `Device ${i}`, now: NOW, uid: "alice" }),
      ),
    );
    expect(await act({ intent: "mint", label: "One more" })).toEqual({
      message: "You can connect up to 10 devices. Revoke one to add another.",
      ok: false,
      reason: "limit",
    });
  });

  it("revokes the user's own device", async () => {
    const { act, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
    expect(await act({ id: record.id, intent: "revoke" })).toEqual({ id: record.id, intent: "revoke", ok: true });
    expect(await Effect.runPromise(store.listForUid("alice"))).toEqual([]);
  });

  it("answers not-found for someone else's device", async () => {
    const { act, store } = await setup();
    const { record } = await Effect.runPromise(store.mint({ label: "Bob PC", now: NOW, uid: "bob" }));
    expect(await act({ id: record.id, intent: "revoke" })).toMatchObject({ ok: false, reason: "not-found" });
    expect(await Effect.runPromise(store.listForUid("bob"))).toHaveLength(1);
  });

  it("rejects a malformed revoke id and an unknown intent", async () => {
    const { act } = await setup();
    expect(await act({ id: "../x", intent: "revoke" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await act({ intent: "rotate" })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses anonymous and absent identities", async () => {
    const { act, store } = await setup();
    expect(await act({ intent: "mint", label: "PC" }, ANON)).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(await act({ intent: "mint", label: "PC" }, Option.none())).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(await Effect.runPromise(store.listForUid("anon-1"))).toEqual([]);
  });
});

describe("connectActionStatus", () => {
  it.each([
    ["forbidden", 403],
    ["invalid", 400],
    ["limit", 409],
    ["not-found", 404],
    ["unauthenticated", 401],
  ] as const)("maps %s to %i", (reason, status) => {
    expect(connectActionStatus({ message: "x", ok: false, reason })).toBe(status);
  });

  it("maps success to 200 and the cross-site refusal to 403", () => {
    expect(connectActionStatus({ id: "x", intent: "revoke", ok: true })).toBe(200);
    expect(connectActionStatus(crossSiteRefused)).toBe(403);
  });
});
```

Create `apps/web/app/routes/account_.tracker.test.ts`:
```ts
// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, TrackerTokenStore } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Connect route wiring: flag gate, same-origin check, identity, and the
 * Firestore store swapped for a shared in-memory store.
 */

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return { ...actual, TrackerTokenStoreLive: Layer.succeed(TrackerTokenStore, tokens) };
});

vi.mock("~/lib/auth/identity.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/auth/identity.server")>();
  const verifySession = (cookie: string) => {
    if (cookie.startsWith("user:")) {
      return Effect.succeed({ email: "user@example.com", isAnonymous: false, uid: cookie.slice("user:".length) });
    }
    if (cookie.startsWith("anon:")) {
      return Effect.succeed({ email: null, isAnonymous: true, uid: cookie.slice("anon:".length) });
    }
    return Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" }));
  };
  return {
    ...actual,
    IdentityVerifierLive: Layer.succeed(actual.IdentityVerifier, {
      createSession: () => Effect.fail(new actual.IdentityError({ message: "unused", reason: "invalid" })),
      verifySession,
    }),
  };
});

const { action, loader } = await import("~/routes/account_.tracker");

const request = (
  options: { readonly cookie?: string; readonly fields?: Record<string, string>; readonly host?: string; readonly site?: string } = {},
) => {
  const headers = {
    ...(options.cookie === undefined ? {} : { cookie: `${AUTH_COOKIE_NAME}=${options.cookie}` }),
    "sec-fetch-site": options.site ?? "same-origin",
  };
  const url = `${options.host ?? "http://localhost"}/account/tracker`;
  if (options.fields === undefined) return new Request(url, { headers });
  const body = new FormData();
  for (const [key, value] of Object.entries(options.fields)) body.set(key, value);
  return new Request(url, { body, headers, method: "POST" });
};

const args = (req: Request) => ({
  context: new RouterContextProvider(),
  params: {},
  pattern: "/account/tracker",
  request: req,
  url: new URL(req.url),
});

const resultOf = (response: unknown): { readonly result: unknown; readonly status: number } => {
  if (response !== null && typeof response === "object" && "data" in response && "init" in response) {
    const init = response.init;
    const status = init !== null && typeof init === "object" && "status" in init && typeof init.status === "number" ? init.status : 200;
    return { result: response.data, status };
  }
  return { result: response, status: -1 };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/account/tracker", () => {
  it("lists a signed-in user's devices", async () => {
    await Effect.runPromise(tokens.mint({ label: "Gaming PC", now: Date.now(), uid: "lister" }));
    expect(await loader(args(request({ cookie: "user:lister" })))).toMatchObject({
      devices: [{ label: "Gaming PC", lastUsedAt: null }],
      signedIn: true,
    });
  });

  it("shows anonymous visitors the signed-out state", async () => {
    expect(await loader(args(request({ cookie: "anon:guest" })))).toEqual({ devices: [], maxDevices: 10, signedIn: false });
  });

  it("mints and returns the config for the request origin", async () => {
    const response = await action(args(request({ cookie: "user:minter", fields: { intent: "mint", label: "Laptop" } })));
    expect(resultOf(response)).toMatchObject({
      result: {
        config: { name: "PokeDojo", ptcglTrackerDestination: 1, url: "http://localhost/api/battle-logs" },
        httpsWarning: true,
        ok: true,
      },
      status: 200,
    });
  });

  it("refuses cross-site posts with 403", async () => {
    const response = await action(
      args(request({ cookie: "user:minter", fields: { intent: "mint", label: "Laptop" }, site: "cross-site" })),
    );
    expect(resultOf(response)).toMatchObject({ result: { ok: false, reason: "forbidden" }, status: 403 });
  });

  it("refuses anonymous posts with 401", async () => {
    const response = await action(args(request({ cookie: "anon:guest", fields: { intent: "mint", label: "Laptop" } })));
    expect(resultOf(response)).toMatchObject({ result: { ok: false, reason: "unauthenticated" }, status: 401 });
    expect(await Effect.runPromise(tokens.listForUid("guest"))).toEqual([]);
  });

  it("is 404 in production while the flag is off", async () => {
    vi.stubEnv("POKEDOJO_ENV", "prod");
    await expect(loader(args(request({ cookie: "user:x", host: "https://pokedojo.pro" })))).rejects.toMatchObject({
      status: 404,
    });
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/connect-actions.test.ts app/routes/account_.tracker.test.ts
```
Expected: both files fail with `Failed to resolve import "./connect-actions"` / `"~/routes/account_.tracker"`.

### GREEN

Create `apps/web/app/features/tracker-sync/connect-actions.ts`:
```ts
import type { TrackerToken } from "@pokedojo/types";

import { MAX_TRACKER_TOKENS_PER_UID, TrackerTokenStore, type TrackerTokenStoreError } from "@pokedojo/logic";
import { TrackerTokenLabelSchema } from "@pokedojo/types";
import { Effect, Either, Option, Schema } from "effect";

import type { VerifiedIdentity } from "~/lib/auth/identity.server";

export const TRACKER_ENDPOINT_PATH = "/api/battle-logs";

const LABEL_MESSAGE = "Enter a device label of 1 to 40 characters.";
const LIMIT_MESSAGE = `You can connect up to ${MAX_TRACKER_TOKENS_PER_UID} devices. Revoke one to add another.`;

const MintIntentSchema = Schema.Struct({
  intent: Schema.Literal("mint"),
  label: TrackerTokenLabelSchema,
});

const RevokeIntentSchema = Schema.Struct({
  id: Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/u)),
  intent: Schema.Literal("revoke"),
});

export const TrackerConnectIntentSchema = Schema.Union(MintIntentSchema, RevokeIntentSchema);

/** The JSON a user pastes into PTCGL Tracker's "Add destination". */
export interface TrackerDestinationConfig {
  readonly auth: { readonly token: string; readonly type: "bearer" };
  readonly name: "PokeDojo";
  readonly ptcglTrackerDestination: 1;
  readonly url: string;
}

export const buildDestinationConfig = (origin: string, token: string): TrackerDestinationConfig => ({
  auth: { token, type: "bearer" },
  name: "PokeDojo",
  ptcglTrackerDestination: 1,
  url: `${origin}${TRACKER_ENDPOINT_PATH}`,
});

export interface TrackerDeviceRow {
  readonly createdAt: number;
  readonly id: string;
  readonly label: string;
  readonly lastUsedAt: null | number;
}

export interface TrackerConnectLoaderData {
  readonly devices: readonly TrackerDeviceRow[];
  readonly maxDevices: number;
  readonly signedIn: boolean;
}

export interface MintSucceeded {
  readonly config: TrackerDestinationConfig;
  readonly httpsWarning: boolean;
  readonly intent: "mint";
  readonly label: string;
  readonly ok: true;
  readonly tokenId: string;
}

export interface RevokeSucceeded {
  readonly id: string;
  readonly intent: "revoke";
  readonly ok: true;
}

export interface ConnectActionFailure {
  readonly message: string;
  readonly ok: false;
  readonly reason: "forbidden" | "invalid" | "limit" | "not-found" | "unauthenticated";
}

export type ConnectActionData = ConnectActionFailure | MintSucceeded | RevokeSucceeded;

const failure = (reason: ConnectActionFailure["reason"], message: string): ConnectActionFailure => ({
  message,
  ok: false,
  reason,
});

export const crossSiteRefused = failure("forbidden", "Cross-site request refused.");

const FAILURE_STATUS: Record<ConnectActionFailure["reason"], number> = {
  forbidden: 403,
  invalid: 400,
  limit: 409,
  "not-found": 404,
  unauthenticated: 401,
};

export const connectActionStatus = (result: ConnectActionData): number =>
  result.ok ? 200 : FAILURE_STATUS[result.reason];

/** Tokens belong to real accounts only; anonymous sessions can't connect a device. */
const signedInUid = (identity: Option.Option<VerifiedIdentity>): Option.Option<string> =>
  identity.pipe(
    Option.filter((verified) => !verified.isAnonymous),
    Option.map((verified) => verified.uid),
  );

const toRow = ({ createdAt, id, label, lastUsedAt }: TrackerToken): TrackerDeviceRow => ({
  createdAt,
  id,
  label,
  lastUsedAt,
});

export const trackerConnectLoader = (
  identity: Option.Option<VerifiedIdentity>,
): Effect.Effect<TrackerConnectLoaderData, TrackerTokenStoreError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const uid = signedInUid(identity);
    if (Option.isNone(uid)) return { devices: [], maxDevices: MAX_TRACKER_TOKENS_PER_UID, signedIn: false };
    const store = yield* TrackerTokenStore;
    const tokens = yield* store.listForUid(uid.value);
    return { devices: tokens.map(toRow), maxDevices: MAX_TRACKER_TOKENS_PER_UID, signedIn: true };
  });

export interface TrackerConnectActionArgs {
  readonly form: FormData;
  readonly identity: Option.Option<VerifiedIdentity>;
  readonly now: number;
  /** `new URL(request.url).origin`; the config URL is built from it. */
  readonly origin: string;
}

export const trackerConnectAction = ({
  form,
  identity,
  now,
  origin,
}: TrackerConnectActionArgs): Effect.Effect<ConnectActionData, TrackerTokenStoreError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const uid = signedInUid(identity);
    if (Option.isNone(uid)) return failure("unauthenticated", "Sign in to connect PTCGL Tracker.");

    const input = yield* Effect.either(Schema.decodeUnknown(TrackerConnectIntentSchema)(Object.fromEntries(form.entries())));
    if (Either.isLeft(input)) {
      return failure("invalid", form.get("intent") === "mint" ? LABEL_MESSAGE : "That request was malformed.");
    }

    const store = yield* TrackerTokenStore;
    if (input.right.intent === "mint") {
      return yield* store.mint({ label: input.right.label, now, uid: uid.value }).pipe(
        Effect.map(
          ({ record, token }): ConnectActionData => ({
            config: buildDestinationConfig(origin, token),
            httpsWarning: !origin.startsWith("https://"),
            intent: "mint",
            label: record.label,
            ok: true,
            tokenId: record.id,
          }),
        ),
        Effect.catchTag("TokenLimitError", () => Effect.succeed(failure("limit", LIMIT_MESSAGE))),
      );
    }

    const { id } = input.right;
    return yield* store.revoke(uid.value, id).pipe(
      Effect.as<ConnectActionData>({ id, intent: "revoke", ok: true }),
      Effect.catchTag("TrackerTokenNotFoundError", () =>
        Effect.succeed(failure("not-found", "That device is no longer connected.")),
      ),
    );
  });
```

Create `apps/web/app/routes/account_.tracker.tsx`:
```tsx
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { data } from "react-router";

import {
  connectActionStatus,
  crossSiteRefused,
  trackerConnectAction,
  trackerConnectLoader,
} from "~/features/tracker-sync/connect-actions";
import { getVerifiedIdentityStrict, IdentityVerifierLive } from "~/lib/auth/identity.server";
import { isSameOrigin } from "~/lib/auth/session-handler.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { runAction, runLoader } from "~/lib/run-effect";

const ConnectLayer = Layer.merge(IdentityVerifierLive, TrackerTokenStoreLive);

export async function action({ request }: ActionFunctionArgs) {
  await requireFlag("tracker-sync", request);
  if (!isSameOrigin(request)) return data(crossSiteRefused, { status: connectActionStatus(crossSiteRefused) });
  const form = await request.formData();
  const result = await runAction(
    getVerifiedIdentityStrict(request).pipe(
      Effect.flatMap((identity) =>
        trackerConnectAction({ form, identity, now: Date.now(), origin: new URL(request.url).origin }),
      ),
      Effect.provide(ConnectLayer),
    ),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.action" },
  );
  return data(result, { status: connectActionStatus(result) });
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return runLoader(
    getVerifiedIdentityStrict(request).pipe(Effect.flatMap(trackerConnectLoader), Effect.provide(ConnectLayer)),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.loader" },
  );
}
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/connect-actions.test.ts app/routes/account_.tracker.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync app/routes/account_.tracker.tsx app/routes/account_.tracker.test.ts
pnpm --filter web typecheck
```
Expected: 25 tests pass (19 in connect-actions: 1 config + 2 loader + 1 mint + 1 https + 3 labels + limit + revoke + not-found + invalid + anonymous + 5 statuses + success/cross-site; 6 route); eslint and typecheck exit 0.

### Commit

```bash
git add apps/web/app/features/tracker-sync/connect-actions.ts apps/web/app/features/tracker-sync/connect-actions.test.ts apps/web/app/routes/account_.tracker.tsx apps/web/app/routes/account_.tracker.test.ts
git commit -m "feat(web): add tracker connect loader and mint/revoke actions" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

> Note (impl): the test's `act` helper annotates `identity: Option.Option<VerifiedIdentity>` — the inferred `ALICE` type rejected `ANON` (`email: null`).
> Note (impl): `app/routes/account_.tracker.test.ts` was moved to `app/features/tracker-sync/account-tracker-route.test.ts` for the same `flatRoutes()` reason (see Task 12 note).

---

## Task 14a — `CopyButton` failure feedback (`packages/ui`)

The connect page must show "copy failed" feedback (spec: copied/failed states). `CopyButton` currently stays idle on failure. AGENTS.md requires extending the primitive rather than hand-rolling, so this task adds an opt-in `failedLabel`: when set, a rejected write or a missing Clipboard API flashes it for 2s. Existing callers don't set it, so their behaviour is unchanged.

**Files**
- Modify: `packages/ui/src/components/CopyButton.tsx`
- Modify: `packages/ui/src/components/CopyButton.test.tsx`

### RED

Edit `packages/ui/src/components/CopyButton.test.tsx`:

old_str:
```tsx
    deferred.resolve();
    await screen.findByRole("button", { name: "Copied" });
    expect(screen.getByRole("button", { name: "Copied" })).not.toBeDisabled();
  });
});
```
new_str:
```tsx
    deferred.resolve();
    await screen.findByRole("button", { name: "Copied" });
    expect(screen.getByRole("button", { name: "Copied" })).not.toBeDisabled();
  });

  it("shows failedLabel when the write is rejected", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<CopyButton failedLabel="Copy failed" value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });

  it("shows failedLabel when the Clipboard API is absent", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    render(<CopyButton failedLabel="Copy failed" value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });
});
```

### Verify fails

```bash
pnpm --filter @pokedojo/ui exec vitest run src/components/CopyButton.test.tsx
```
Expected: the 2 new tests fail (TypeScript isn't checked by vitest; the button stays "Copy", so `findByRole("button", { name: "Copy failed" })` times out). The 4 existing tests pass.

### GREEN

Edit `packages/ui/src/components/CopyButton.tsx`:

old_str:
```tsx
import { Check, Copy } from "lucide-react";
```
new_str:
```tsx
import { AlertTriangle, Check, Copy } from "lucide-react";
```

old_str:
```tsx
  /** Feedback label shown after a successful copy. Defaults to "Copied". */
  readonly copiedLabel?: string;
```
new_str:
```tsx
  /** Feedback label shown after a successful copy. Defaults to "Copied". */
  readonly copiedLabel?: string;
  /** Feedback label shown when the copy fails. Unset keeps the idle label (silent failure). */
  readonly failedLabel?: string;
```

old_str:
```tsx
 * semantic variants come from it). Silently no-ops when the Clipboard API is
 * unavailable so a dead button never blocks the page.
 */
```
new_str:
```tsx
 * semantic variants come from it). Without `failedLabel` it silently no-ops
 * when the Clipboard API is unavailable or the write is rejected; with it, the
 * failure label flashes instead.
 */
```

old_str:
```tsx
    { className, copiedLabel = "Copied", label = "Copy", size = "sm", value, variant = "outline", ...props },
    ref,
  ) => {
    const [copied, setCopied] = useState(false);
    const [copying, setCopying] = useState(false);
```
new_str:
```tsx
    {
      className,
      copiedLabel = "Copied",
      failedLabel,
      label = "Copy",
      size = "sm",
      value,
      variant = "outline",
      ...props
    },
    ref,
  ) => {
    const [status, setStatus] = useState<CopyStatus>("idle");
    const [copying, setCopying] = useState(false);
```

old_str:
```tsx
    const handleCopy = () => {
      const write = navigator.clipboard?.writeText(value);
      if (write === undefined) return;
      setCopying(true);
      void write.then(
        () => {
          setCopying(false);
          setCopied(true);
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        },
        () => {
          setCopying(false);
        },
      );
    };

    return (
      <Button
        aria-label={copied ? copiedLabel : label}
```
new_str:
```tsx
    const flash = (next: Exclude<CopyStatus, "idle">) => {
      setStatus(next);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus("idle"), 2000);
    };

    const fail = () => {
      if (failedLabel !== undefined) flash("failed");
    };

    const handleCopy = () => {
      const write = navigator.clipboard?.writeText(value);
      if (write === undefined) {
        fail();
        return;
      }
      setCopying(true);
      void write.then(
        () => {
          setCopying(false);
          flash("copied");
        },
        () => {
          setCopying(false);
          fail();
        },
      );
    };

    const labels: Record<CopyStatus, string> = { copied: copiedLabel, failed: failedLabel ?? label, idle: label };
    const Icon = STATUS_ICONS[status];

    return (
      <Button
        aria-label={labels[status]}
```

old_str:
```tsx
        {copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
        {copied ? copiedLabel : label}
```
new_str:
```tsx
        <Icon aria-hidden="true" className="h-4 w-4" />
        {labels[status]}
```

old_str:
```tsx
interface CopyButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> {
```
new_str:
```tsx
const STATUS_ICONS = { copied: Check, failed: AlertTriangle, idle: Copy } as const;

type CopyStatus = keyof typeof STATUS_ICONS;

interface CopyButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> {
```

### Verify passes

```bash
pnpm --filter @pokedojo/ui exec vitest run src/components/CopyButton.test.tsx
pnpm --filter @pokedojo/ui exec eslint --fix src/components/CopyButton.tsx src/components/CopyButton.test.tsx
pnpm --filter @pokedojo/ui typecheck
```
Expected: 6 tests pass; eslint and typecheck exit 0.

### Commit

```bash
git add packages/ui/src/components/CopyButton.tsx packages/ui/src/components/CopyButton.test.tsx
git commit -m "feat(ui): add opt-in failure feedback to CopyButton" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

> Note (impl): also added a `WithFailedLabel` story to `CopyButton.stories.tsx` (ui-engineering: primitive changes ship with a story).

---

## Task 14 — Connect page UI + account link

The page component lives in `features/tracker-sync/TrackerConnectPage.tsx` and takes the loader data as props, so it renders in a `createRoutesStub` with a stub action and no server modules. It is composed only of `@pokedojo/ui` primitives: `Field`/`Input`, `Button isLoading`, `Callout`, `EmptyState`, `ConfirmDialog` (already exists, no new primitive needed), `CopyButton` with `failedLabel` (Task 14a), and `Panel`. It uses semantic tokens only.

`account.tsx` gains a loader exposing `trackerSyncEnabled` (via `isEnabled`), and its signed-in panel shows "Connect PTCGL Tracker →" when the flag is on. Because the page now calls `useLoaderData`, the existing account tests must give the stub route a loader and await the first render, so that test file is rewritten in full.

**Files**
- Create: `apps/web/app/features/tracker-sync/TrackerConnectPage.tsx`
- Create: `apps/web/app/features/tracker-sync/TrackerConnectPage.test.tsx`
- Modify: `apps/web/app/routes/account_.tracker.tsx`
- Modify: `apps/web/app/routes/account.tsx`
- Modify: `apps/web/app/features/auth/account.test.tsx`

### RED

Create `apps/web/app/features/tracker-sync/TrackerConnectPage.test.tsx`:
```tsx
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectActionData, MintSucceeded, TrackerConnectLoaderData } from "./connect-actions";

import { SAVE_WARNING, TrackerConnectPage } from "./TrackerConnectPage";

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const TOKEN = `pdj_${"t".repeat(43)}`;
const DEVICE = { createdAt: NOW, id: "a".repeat(64), label: "Gaming PC", lastUsedAt: null };

const MINTED: MintSucceeded = {
  config: {
    auth: { token: TOKEN, type: "bearer" },
    name: "PokeDojo",
    ptcglTrackerDestination: 1,
    url: "https://pokedojo.pro/api/battle-logs",
  },
  httpsWarning: false,
  intent: "mint",
  label: "Gaming PC",
  ok: true,
  tokenId: "b".repeat(64),
};

const renderPage = (data: Partial<TrackerConnectLoaderData> = {}, respond: ConnectActionData = MINTED) => {
  const submissions: Record<string, string>[] = [];
  const props: TrackerConnectLoaderData = { devices: [], maxDevices: 10, signedIn: true, ...data };
  function Page() {
    return <TrackerConnectPage {...props} />;
  }
  const Stub = createRoutesStub([
    {
      action: async ({ request }) => {
        submissions.push(Object.fromEntries(new URLSearchParams(await request.text())));
        return respond;
      },
      Component: Page,
      path: "/account/tracker",
    },
  ]);
  render(<Stub initialEntries={["/account/tracker"]} />);
  return { submissions };
};

const mint = async (label = "Gaming PC") => {
  fireEvent.change(await screen.findByLabelText(/device label/i), { target: { value: label } });
  fireEvent.click(screen.getByRole("button", { name: "Add device" }));
};

describe("TrackerConnectPage", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("asks signed-out visitors to sign in", async () => {
    renderPage({ signedIn: false });
    expect(await screen.findByText("Sign in to connect PTCGL Tracker")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in on your account page/i })).toHaveAttribute("href", "/account");
    expect(screen.queryByLabelText(/device label/i)).toBeNull();
  });

  it("shows an empty state with no devices", async () => {
    renderPage();
    expect(await screen.findByText("No devices connected")).toBeInTheDocument();
  });

  it("lists devices with day and hour precision", async () => {
    renderPage({ devices: [DEVICE, { ...DEVICE, id: "c".repeat(64), label: "Laptop", lastUsedAt: NOW }] });
    expect(await screen.findByText("Added 2026-10-12 · Last used never")).toBeInTheDocument();
    expect(screen.getByText("Added 2026-10-12 · Last used 2026-10-12 14:00 UTC")).toBeInTheDocument();
  });

  it("disables Add device at the cap and explains why", async () => {
    renderPage({
      devices: Array.from({ length: 10 }, (_, i) => ({ ...DEVICE, id: String(i).padStart(64, "0"), label: `Device ${i}` })),
    });
    expect(await screen.findByRole("button", { name: "Add device" })).toBeDisabled();
    expect(screen.getByText(/maximum of 10 devices/i)).toBeInTheDocument();
  });

  it("mints, warns once, and reveals the config only on Show", async () => {
    const { submissions } = renderPage();
    await mint();
    expect(await screen.findByText(SAVE_WARNING)).toBeInTheDocument();
    expect(submissions).toEqual([{ intent: "mint", label: "Gaming PC" }]);
    expect(screen.queryByTestId("tracker-config")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByTestId("tracker-config")).toHaveTextContent(TOKEN);
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
  });

  it("copies the config JSON", async () => {
    renderPage();
    await mint();
    fireEvent.click(await screen.findByRole("button", { name: "Copy config" }));
    expect(vi.mocked(navigator.clipboard.writeText)).toHaveBeenCalledWith(JSON.stringify(MINTED.config, null, 2));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("reports a failed copy", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    renderPage();
    await mint();
    fireEvent.click(await screen.findByRole("button", { name: "Copy config" }));
    expect(await screen.findByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });

  it("notes when the site isn't served over https", async () => {
    renderPage({}, { ...MINTED, httpsWarning: true });
    await mint();
    expect(await screen.findByText(/isn't served over HTTPS/i)).toBeInTheDocument();
  });

  it("shows the limit error from the action", async () => {
    renderPage({}, { message: "You can connect up to 10 devices. Revoke one to add another.", ok: false, reason: "limit" });
    await mint();
    expect(await screen.findByText("You can connect up to 10 devices. Revoke one to add another.")).toBeInTheDocument();
  });

  it("revokes a device after confirmation", async () => {
    const { submissions } = renderPage({ devices: [DEVICE] }, { id: DEVICE.id, intent: "revoke", ok: true });
    fireEvent.click(await screen.findByRole("button", { name: "Revoke Gaming PC" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(submissions).toEqual([{ id: DEVICE.id, intent: "revoke" }]));
  });
});
```

Replace `apps/web/app/features/auth/account.test.tsx` in full. Every existing test is kept and now renders through a stub loader; 2 tests are added for the tracker link:
```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Account from "~/routes/account";

const useAuthMock = vi.fn();

vi.mock("~/features/auth/useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function state(status: "anonymous" | "loading" | "signed-in", overrides?: Record<string, unknown>) {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: vi.fn(),
    pending: false,
    sendEmailLink: vi.fn(),
    signOutUser: vi.fn(),
    user: null,
    ...overrides,
  });
  if (status === "signed-in" && base.user === null) {
    base.user = Object.assign(Object.create(null), { email: "trainer@example.com" });
  }
  base.status = status;
  return base;
}

function renderAccount(trackerSyncEnabled = false) {
  const Stub = createRoutesStub([{ Component: Account, loader: () => ({ trackerSyncEnabled }), path: "/account" }]);
  render(<Stub initialEntries={["/account"]} />);
}

describe("Account page", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it("shows the guest sign-in options when anonymous", async () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    renderAccount();
    expect(await screen.findByRole("button", { name: /sign in with google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
  });

  it("shows the email and sign-out when signed in", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount();
    expect(await screen.findByText(/trainer@example.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  });

  it("surfaces a sign-in error", async () => {
    useAuthMock.mockReturnValue(
      state("anonymous", {
        error: Object.assign(Object.create(null), { message: "Google sign-in failed" }),
      }),
    );
    renderAccount();
    expect(await screen.findByText(/google sign-in failed/i)).toBeInTheDocument();
  });

  it("shows a spinner while loading", async () => {
    useAuthMock.mockReturnValue(state("loading"));
    renderAccount();
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("invokes linkGoogle when the Google button is clicked", async () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: /sign in with google/i }));
    expect(authState.linkGoogle).toHaveBeenCalledTimes(1);
  });

  it("invokes sendEmailLink with the trimmed email on submit", async () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    const input = await screen.findByLabelText<HTMLInputElement>(/email address/i);
    fireEvent.change(input, { target: { value: "  me@example.com  " } });
    const form = input.form;
    if (form === null) {
      expect(form).not.toBeNull();
      return;
    }
    fireEvent.submit(form);
    expect(authState.sendEmailLink).toHaveBeenCalledWith("me@example.com");
  });

  it("invokes signOutUser when sign out is clicked", async () => {
    const authState = state("signed-in");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));
    expect(authState.signOutUser).toHaveBeenCalledTimes(1);
  });

  it("links to Connect PTCGL Tracker when signed in and the flag is on", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount(true);
    expect(await screen.findByRole("link", { name: /connect ptcgl tracker/i })).toHaveAttribute("href", "/account/tracker");
  });

  it("hides the tracker link while the flag is off", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount(false);
    expect(await screen.findByRole("button", { name: /sign out/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /connect ptcgl tracker/i })).toBeNull();
  });
});
```

### Verify fails

```bash
pnpm --filter web exec vitest run app/features/tracker-sync/TrackerConnectPage.test.tsx app/features/auth/account.test.tsx
```
Expected: `TrackerConnectPage.test.tsx` fails with `Failed to resolve import "./TrackerConnectPage"`. In `account.test.tsx`, "links to Connect PTCGL Tracker when signed in and the flag is on" fails (`findByRole` times out); the other 8 pass.

### GREEN

Create `apps/web/app/features/tracker-sync/TrackerConnectPage.tsx`:
```tsx
import { Button, Callout, ConfirmDialog, CopyButton, EmptyState, Field, Input, Panel } from "@pokedojo/ui";
import { MonitorSmartphone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useFetcher } from "react-router";

import type { ConnectActionData, MintSucceeded, TrackerConnectLoaderData, TrackerDeviceRow } from "./connect-actions";

export const SAVE_WARNING = "You won't see this again. If you lose it, revoke and add the device again.";

const formatDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const formatHour = (ms: number) => `${new Date(ms).toISOString().slice(0, 13).replace("T", " ")}:00 UTC`;

function MintedConfig({ minted }: { readonly minted: MintSucceeded }) {
  const [shown, setShown] = useState(false);
  const json = JSON.stringify(minted.config, null, 2);

  return (
    <div className="mt-6 space-y-3">
      <Callout title={`Config for ${minted.label}`} variant="caution">
        {SAVE_WARNING}
      </Callout>
      <p className="text-sm text-content-secondary">
        In PTCGL Tracker, add a destination and paste this config.
      </p>
      <div className="flex flex-wrap gap-3">
        <CopyButton failedLabel="Copy failed" label="Copy config" value={json} />
        <Button aria-expanded={shown} onClick={() => setShown((open) => !open)} size="sm" type="button" variant="ghost">
          {shown ? "Hide" : "Show"}
        </Button>
      </div>
      {shown ? (
        <pre
          className="overflow-x-auto rounded-md border border-border bg-surface-sunken p-3 text-xs text-content-primary"
          data-testid="tracker-config"
        >
          {json}
        </pre>
      ) : null}
      {minted.httpsWarning ? (
        <Callout variant="info">
          This site isn't served over HTTPS, so the token travels unencrypted. Use this config only on a trusted network.
        </Callout>
      ) : null}
    </div>
  );
}

function AddDeviceForm({ atLimit, maxDevices }: { readonly atLimit: boolean; readonly maxDevices: number }) {
  const fetcher = useFetcher<ConnectActionData>();
  const [label, setLabel] = useState("");
  const pending = fetcher.state !== "idle";
  const result = fetcher.data;
  const minted = result?.ok === true && result.intent === "mint" ? result : null;
  const failure = result?.ok === false ? result : null;

  return (
    <Panel className="mt-6">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void fetcher.submit({ intent: "mint", label }, { method: "post" });
        }}
      >
        <Field
          description="A name you'll recognise later, like “Gaming PC”."
          error={failure?.reason === "invalid" ? failure.message : undefined}
          htmlFor="tracker-device-label"
          label="Device label"
        >
          <Input
            disabled={atLimit || pending}
            id="tracker-device-label"
            maxLength={40}
            name="label"
            onChange={(event) => setLabel(event.target.value)}
            value={label}
          />
        </Field>
        <Button disabled={atLimit} isLoading={pending} type="submit">
          <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
          Add device
        </Button>
        {atLimit ? (
          <Callout variant="info">
            You've connected the maximum of {maxDevices} devices. Revoke one to add another.
          </Callout>
        ) : null}
        {failure !== null && failure.reason !== "invalid" ? (
          <Callout title="Couldn't add the device" variant="critical">
            {failure.message}
          </Callout>
        ) : null}
      </form>
      {minted !== null ? <MintedConfig minted={minted} /> : null}
    </Panel>
  );
}

function DeviceItem({ device }: { readonly device: TrackerDeviceRow }) {
  const fetcher = useFetcher<ConnectActionData>();
  const [confirming, setConfirming] = useState(false);
  const failure = fetcher.data?.ok === false ? fetcher.data : null;
  const lastUsed = device.lastUsedAt === null ? "never" : formatHour(device.lastUsedAt);

  return (
    <li className="rounded-lg border border-border bg-surface-raised p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-medium text-content-primary">{device.label}</p>
          <p className="text-sm text-content-subtle">
            Added {formatDay(device.createdAt)} · Last used {lastUsed}
          </p>
        </div>
        <Button
          aria-label={`Revoke ${device.label}`}
          isLoading={fetcher.state !== "idle"}
          onClick={() => setConfirming(true)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />
          Revoke
        </Button>
      </div>
      {failure !== null ? (
        <Callout className="mt-3" variant="critical">
          {failure.message}
        </Callout>
      ) : null}
      <ConfirmDialog
        confirmLabel="Revoke"
        description="PTCGL Tracker on this device will stop syncing. Logs already received stay in your account."
        destructive
        onConfirm={() => {
          setConfirming(false);
          void fetcher.submit({ id: device.id, intent: "revoke" }, { method: "post" });
        }}
        onOpenChange={setConfirming}
        open={confirming}
        title={`Revoke ${device.label}?`}
      />
    </li>
  );
}

export function TrackerConnectPage({ devices, maxDevices, signedIn }: TrackerConnectLoaderData) {
  return (
    <div className="container mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Connect PTCGL Tracker</h1>
      {signedIn ? (
        <>
          <p className="mt-2 text-content-secondary">
            Add a device to get a config for PTCGL Tracker. Battle logs it sends are saved to your account.
          </p>
          <AddDeviceForm atLimit={devices.length >= maxDevices} maxDevices={maxDevices} />
          <section className="mt-8">
            <h2 className="text-xl font-semibold">Connected devices</h2>
            {devices.length === 0 ? (
              <EmptyState
                className="mt-4"
                description="Add a device above to start syncing battle logs."
                icon={<MonitorSmartphone aria-hidden="true" className="h-6 w-6" />}
                title="No devices connected"
              />
            ) : (
              <ul className="mt-4 space-y-3">
                {devices.map((device) => (
                  <DeviceItem device={device} key={device.id} />
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <Callout className="mt-6" title="Sign in to connect PTCGL Tracker" variant="info">
          Tracker tokens belong to a signed-in account.{" "}
          <Link className="text-brand hover:underline" to="/account">
            Sign in on your account page
          </Link>{" "}
          first.
        </Callout>
      )}
    </div>
  );
}
```

Edit `apps/web/app/routes/account_.tracker.tsx`:

old_str:
```tsx
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { data } from "react-router";
```
new_str:
```tsx
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { TrackerTokenStoreLive } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { data, useLoaderData } from "react-router";
```

old_str:
```tsx
import { isSameOrigin } from "~/lib/auth/session-handler.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { runAction, runLoader } from "~/lib/run-effect";
```
new_str:
```tsx
import { TrackerConnectPage } from "~/features/tracker-sync/TrackerConnectPage";
import { isSameOrigin } from "~/lib/auth/session-handler.server";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runAction, runLoader } from "~/lib/run-effect";
```

old_str:
```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return runLoader(
    getVerifiedIdentityStrict(request).pipe(Effect.flatMap(trackerConnectLoader), Effect.provide(ConnectLayer)),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.loader" },
  );
}
```
new_str:
```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("tracker-sync", request);
  return runLoader(
    getVerifiedIdentityStrict(request).pipe(Effect.flatMap(trackerConnectLoader), Effect.provide(ConnectLayer)),
    { errorMap: { TrackerTokenStoreError: 503 }, spanName: "tracker.connect.loader" },
  );
}

export default function AccountTracker() {
  const loaderData = useLoaderData<typeof loader>();
  return <TrackerConnectPage {...loaderData} />;
}

export function meta() {
  return buildMeta({
    description: "Connect PTCGL Tracker so your battle logs sync to PokeDojo.",
    title: "Connect PTCGL Tracker",
    url: `${SITE_URL}/account/tracker`,
  });
}
```

Edit `apps/web/app/routes/account.tsx`:

old_str:
```tsx
import { Button, Callout, Field, Input, PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import { buildMeta, SITE_URL } from "~/lib/meta";

export default function Account() {
  const { emailLinkSent, error, linkGoogle, pending, sendEmailLink, signOutUser, status, user } =
    useAuth();
```
new_str:
```tsx
import type { LoaderFunctionArgs } from "react-router";

import { Button, Callout, Field, Input, PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { Link, useLoaderData } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import { isEnabled } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export async function loader({ request }: LoaderFunctionArgs) {
  return { trackerSyncEnabled: await isEnabled("tracker-sync", request) };
}

export default function Account() {
  const { trackerSyncEnabled } = useLoaderData<typeof loader>();
  const { emailLinkSent, error, linkGoogle, pending, sendEmailLink, signOutUser, status, user } =
    useAuth();
```

old_str:
```tsx
            <Link className="text-sm text-brand hover:underline" to="/toolbelt/workshop">
              Open your Deck Workshop →
            </Link>
```
new_str:
```tsx
            <Link className="text-sm text-brand hover:underline" to="/toolbelt/workshop">
              Open your Deck Workshop →
            </Link>
            {trackerSyncEnabled ? (
              <Link className="text-sm text-brand hover:underline" to="/account/tracker">
                Connect PTCGL Tracker →
              </Link>
            ) : null}
```

### Verify passes

```bash
pnpm --filter web exec vitest run app/features/tracker-sync app/features/auth/account.test.tsx app/routes/account_.tracker.test.ts
pnpm --filter web exec eslint --fix app/features/tracker-sync app/features/auth/account.test.tsx app/routes/account.tsx app/routes/account_.tracker.tsx
pnpm --filter web typecheck
```
Expected: all tracker-sync tests pass, including the 10 new page tests; account.test.tsx passes 9 of 9; account_.tracker.test.ts still passes 6 of 6. eslint and typecheck exit 0.

Manual check (dev server, `pnpm dev`): sign in, open `/account`, follow "Connect PTCGL Tracker →", add a device, then use Show / Copy config / Revoke. Check the input text is legible in both themes.

### Commit

```bash
git add apps/web/app/features/tracker-sync/TrackerConnectPage.tsx apps/web/app/features/tracker-sync/TrackerConnectPage.test.tsx apps/web/app/routes/account_.tracker.tsx apps/web/app/routes/account.tsx apps/web/app/features/auth/account.test.tsx
git commit -m "feat(web): add the Connect PTCGL Tracker page and account link" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

---

## Task 15 — End-to-end: sign in, mint, post, re-post, revoke

This runs against the emulators via `pnpm e2e:local`, which wraps `scripts/with-firebase-emulators.sh` (auth on 9099, project `demo-pokedojo`). The host is `localhost`, so `isDevContext` turns the `tracker-sync` flag on.

Sign-in uses the real email-link flow:
1. Submit the account page form.
2. Read the link from the auth emulator's `oobCodes` REST endpoint.
3. Open `/account` with the link's query string. `useAuth` completes the sign-in and syncs the session cookie.

Because the cookie sync is asynchronous, the test polls `/account/tracker` with `expect(...).toPass` until the loader sees a signed-in identity.

The log is inlined, as `workshop.spec.ts` does, so Playwright never reads repo files. The spec is server-side against emulated Firestore and Auth, so it joins the `workshop` Playwright project and is ignored by `content`.

**Files**
- Create: `apps/web/tests/e2e/tracker-sync.spec.ts`
- Modify: `apps/web/playwright.config.ts`

### RED

Create `apps/web/tests/e2e/tracker-sync.spec.ts`:
```ts
import { expect, type Page, test } from "@playwright/test";

const AUTH_EMULATOR_OOB = "http://127.0.0.1:9099/emulator/v1/projects/demo-pokedojo/oobCodes";

const LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me attached Basic Psychic Energy to Slowpoke in the Active Spot.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
- me discarded Kyurem.
- me chose Trifrost
Opponent's Snorunt was Knocked Out!
me took a Prize card.
A card was added to me's hand.
All Prize cards taken. me wins.
`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const latestSignInLink = async (page: Page, email: string): Promise<string> => {
  const response = await page.request.get(AUTH_EMULATOR_OOB);
  const body: unknown = await response.json();
  const codes = isRecord(body) && Array.isArray(body.oobCodes) ? body.oobCodes : [];
  const links = codes
    .filter(isRecord)
    .filter((code) => code.email === email && code.requestType === "EMAIL_SIGNIN")
    .map((code) => code.oobLink)
    .filter((link): link is string => typeof link === "string");
  const link = links.at(-1);
  expect(link, `no sign-in link for ${email}`).toBeDefined();
  return link ?? "";
};

const signInWithEmailLink = async (page: Page, email: string) => {
  await page.goto("/account");
  await expect(page.getByLabel(/email address/i)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel(/email address/i).fill(email);
  await page.getByRole("button", { name: /send sign-in link/i }).click();
  await expect(page.getByText(/link sent/i)).toBeVisible();
  const link = new URL(await latestSignInLink(page, email));
  await page.goto(`/account?${link.searchParams.toString()}`);
  await expect(page.getByText("Signed in", { exact: true })).toBeVisible({ timeout: 15_000 });
};

const envelope = () => ({
  appVersion: "e2e",
  log: LOG,
  playerName: "me",
  savedAt: new Date().toISOString(),
  schemaVersion: 1,
});

test.describe("Tracker sync", () => {
  test("mint a device token, sync a log, re-sync it, revoke", async ({ page }) => {
    await signInWithEmailLink(page, `tracker-${Date.now()}@example.com`);

    await expect(async () => {
      await page.goto("/account/tracker");
      await expect(page.getByLabel("Device label")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });

    await page.getByLabel("Device label").fill("Gaming PC");
    await page.getByRole("button", { name: "Add device" }).click();
    await expect(page.getByText(/you won't see this again/i)).toBeVisible();

    await page.getByRole("button", { name: "Show" }).click();
    const config = await page.getByTestId("tracker-config").textContent();
    const token = /"token": "(pdj_[A-Za-z0-9_-]{43})"/u.exec(config ?? "")?.[1];
    const url = /"url": "([^"]+)"/u.exec(config ?? "")?.[1];
    expect(token).toBeDefined();
    expect(url).toMatch(/\/api\/battle-logs$/u);
    const headers = { authorization: `Bearer ${token ?? ""}` };

    const first = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(first.status()).toBe(201);
    const created: unknown = await first.json();
    expect(created).toMatchObject({ status: "pending" });

    const again = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual(created);

    await page.reload();
    await page.getByRole("button", { name: "Revoke Gaming PC" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByText("No devices connected")).toBeVisible();

    const revoked = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(revoked.status()).toBe(401);
    expect(await revoked.json()).toMatchObject({ error: "TrackerTokenError" });
  });
});
```

### Verify fails

```bash
pnpm e2e:local -- tests/e2e/tracker-sync.spec.ts --project workshop
```
Expected: `Error: No tests found`. The `workshop` project's `testMatch` only matches `workshop.spec.ts`, so the new spec is not picked up.

### GREEN

Edit `apps/web/playwright.config.ts`:

old_str:
```ts
      testMatch: /workshop\.spec\.ts/,
```
new_str:
```ts
      testMatch: /(workshop|tracker-sync)\.spec\.ts/,
```

old_str:
```ts
      testIgnore: /workshop\.spec\.ts/,
```
new_str:
```ts
      testIgnore: /(workshop|tracker-sync)\.spec\.ts/,
```

### Verify passes

```bash
pnpm e2e:local -- tests/e2e/tracker-sync.spec.ts --project workshop
pnpm --filter web exec eslint --fix tests/e2e/tracker-sync.spec.ts playwright.config.ts
```
Expected: `1 passed`. eslint exits 0.

If CI runs the workshop project with an explicit file list, add `tests/e2e/tracker-sync.spec.ts` beside `workshop.spec.ts` in that workflow step. Check with `grep -rn "workshop.spec\|--project workshop\|--project=workshop" .github/workflows`. Otherwise the regex change alone brings the spec into CI.

### Commit

```bash
git add apps/web/tests/e2e/tracker-sync.spec.ts apps/web/playwright.config.ts
git commit -m "test(web): cover tracker sync end to end" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

> Note (impl): after opening the email link, the spec waits for the header to show the email, then reloads `/account`. The header and the page each run `useAuth`'s link completion, and the loser shows a stale "Sign-in failed" (pre-existing app behaviour, out of scope here).

---

## Final verification

Run from the worktree root after Task 15:

```bash
pnpm lint && pnpm typecheck && pnpm test
bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration
pnpm e2e:local -- tests/e2e/tracker-sync.spec.ts --project workshop
pnpm e2e:local -- --project workshop
```
Expected:
- All four commands exit 0.
- The db integration suite includes the 12 new tracker-sync emulator tests.
- The workshop project runs both `workshop.spec.ts` and `tracker-sync.spec.ts`, so the playwright regex change didn't break the existing workshop E2E.

Then confirm the flag gate. With `POKEDOJO_ENV=prod pnpm --filter web dev`, `curl -i -X POST localhost:5173/api/battle-logs` must return 404, which proves the flag is off in production.

Then load the `code-review` skill before opening the PR.

---

## Deviations from spec

These are places where the code forced a change from the spec. Each one needs human approval before execution.

1. **`collectPlayerNames` moved into `packages/logic`.** It was a private function in `apps/web/app/features/workshop/mutations.ts`. Task 4a moves it to `packages/logic/src/game-log/collect-player-names.ts` so the preview builder can use it, and mutations.ts imports it from there.
2. **`SyncedLogStore` has only `get` / `create` / `countPending`.** `listPending`, `findByGameId`, `save` and `assign` are deferred to Slice 2 (Inbox) and Slice 3 (paste/delete integration).
3. **Per-uid store via a `storeFor(uid)` layer factory**, not a `SyncedLogStores` service. The uid is only known after the token resolves, so the receive program takes `storeFor: (uid) => Layer<SyncedLogStore>`. This mirrors how the workspace store is built per request.
4. **`normalizeBattleLog` encodes per-line parser classification, not text.** Each line becomes a kind tag plus its content, mirroring the parser's `contentLine`. Logs that parse the same share a key, and a sub-entry never collides with a padded main line. The output is an identity string, not a parseable log.
5. **`savedAt` is decoded with `Schema.Date`.** That accepts any `Date`-parseable string, not strictly RFC 3339. It is still clamped to `min(savedAt, now)`.
6. **The connect route is `routes/account_.tracker.tsx`** (URL `/account/tracker`), not nested. `account.tsx` has no `<Outlet>`.
7. **`CopyButton` gains an opt-in `failedLabel`** (Task 14a) so the page can show copy-failed feedback without hand-rolling a control.
8. **A profile-load failure degrades.** The log is still stored with `opponentArchetype: null`, and a warning is logged instead of failing the request with 503.
9. **`account.tsx` gains a loader** exposing `trackerSyncEnabled` so the link is flag-gated. Its existing tests now render through a stub loader.
10. **Playwright `testMatch`/`testIgnore` change.** The `workshop` project now also matches `tracker-sync.spec.ts`, and `content` ignores it.
11. **The `lastUsedAt` touch is awaited but non-failing**, not true fire-and-forget. A failure is logged with `Effect.logWarning` and `resolve` still succeeds. This avoids losing writes when Cloud Run throttles CPU after the response.
12. **Explicit clock and wider error union.** `resolve`, `mint` and `consumeRate` take `now` explicitly. `resolve`'s error union includes `TrackerTokenStoreError`, so a store outage maps to 503 rather than 401.
13. **HTTP error mapping is an exhaustive `switch` on `_tag`** inside `Effect.match` (in `receive-response.ts`), not `Effect.catchTags`. It is still in one place, and the compiler enforces every tag.
14. **`TokenLimitError` maps to 409** on the connect action and is shown inline on the page. The spec gave no status for this.
15. **Revoke uses `recursiveDelete`** on the token doc, so the `windows` subcollection is deleted with it after the owner check.
16. **Rate windows are never pruned.** Old `windows/{yyyymmddhh}` docs stay until the token is revoked.
17. **The revoke `id` is validated as 64 lowercase hex** (a sha256), so malformed ids are rejected before any lookup.
18. **The connect page component lives in `features/tracker-sync/TrackerConnectPage.tsx`** for testability. The route only wires the loader data to it.
19. **A non-`Bearer` `Authorization` header is treated as missing**, giving `401` with reason `missing`.
20. **Config JSON keys are emitted alphabetically** (`auth`, `name`, `ptcglTrackerDestination`, `url`) because perfectionist sorts object keys. They are semantically identical to the spec's order.

---

## Review fixes

1. `3546a30a` (with lint follow-up `f54b589b`). `normalizeBattleLog` now mirrors the parser's `contentLine` classification. Padded main lines and extra spaces after `- ` collide, but a kind difference (` - x` vs `- x`) never does.
2. `1978d1fd`. A connect-action `TrackerTokenStoreError` or unavailable `IdentityError` returns an `unavailable` failure with status 503, and the page shows it inline. `/account/tracker` gains an `ErrorBoundary` for loader failures.
3. `ff11d059`. The non-https note now says PTCGL Tracker only accepts https destinations, so the config is for local testing only.
