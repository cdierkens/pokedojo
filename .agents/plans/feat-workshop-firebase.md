# Workshop Firebase Local-First — Implementation Plan

> **Spec:** `docs/specs/workshop-firebase-local-first.md`
> **ADR:** `docs/adr/0007-firebase-client-writes-for-workspaces.md`
> **Branch:** `feat/workshop-firebase`
> **Status:** Pass 2 complete — ready to execute.

Emulator-dependent tests (rules + store layer) live in `apps/web/tests/emulator/`
and run via `scripts/with-firebase-emulators.sh`, never in plain `pnpm test`.

## Task Status

| # | Task | Status |
|---|------|--------|
| 1 | Locking down Firestore security rules with rules tests | ⬜ |
| 2 | Adding Identity Platform + Firebase web app to Pulumi | ⬜ |
| 3 | Installing firebase and creating the client init module | ⬜ |
| 4 | Adding Firebase workspace store — deck methods (TDD) | ⬜ |
| 5 | Adding Firebase workspace store — version + game methods (TDD) | ⬜ |
| 6 | Adding useWorkshopAuth hook (TDD) | ⬜ |
| 7 | Adding WorkshopAuthBadge and wiring into workshop index | ⬜ |
| 8 | Swapping runWorkshop to the Firebase layer | ⬜ |
| 9 | Removing the workshop feature flag | ⬜ |
| 10 | Deleting the IndexedDB store | ⬜ |
| 11 | Repointing workshop E2E at emulators | ⬜ |
| 12 | Writing one-off FS→Firestore migration script | ⬜ |
| 13 | Deleting FS store, CLI workshop commands, migration script | ⬜ |
| 14 | Deploy wiring + docs | ⬜ |

---

## Task 1: Locking down Firestore security rules with rules tests

**Files:** `firestore.rules`, `firebase.json` (new), `scripts/with-firebase-emulators.sh` (new), `apps/web/tests/emulator/firestore-rules.test.ts` (new), `apps/web/vitest.emulator.config.ts` (new), `apps/web/package.json`, `package.json`

### Edit 1.1: Create `firebase.json` (new file, repo root)
```json
{
  "firestore": {
    "rules": "firestore.rules"
  },
  "emulators": {
    "auth": { "host": "127.0.0.1", "port": 9099 },
    "firestore": { "host": "127.0.0.1", "port": 8080 },
    "ui": { "enabled": false }
  }
}
```

### Edit 1.2: Replace `firestore.rules` (entire file — current content is one wide-open line)
old_str:
```
service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }
```
new_str:
```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /workspaces/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### Edit 1.3: Create `scripts/with-firebase-emulators.sh` (new file, `chmod +x`)
```bash
#!/usr/bin/env bash
# Starts the Firebase auth + firestore emulators (with firestore.rules
# loaded), exports emulator env, runs the given command, stops emulators.
#
# Usage: bash scripts/with-firebase-emulators.sh <command> [args...]
set -euo pipefail

EMULATOR_PID=""

cleanup() {
  if [ -n "$EMULATOR_PID" ] && kill -0 "$EMULATOR_PID" 2>/dev/null; then
    echo "Stopping Firebase emulators (PID: $EMULATOR_PID)..."
    kill "$EMULATOR_PID" 2>/dev/null || true
    wait "$EMULATOR_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "=== Starting Firebase emulators (auth + firestore) ==="
pnpm exec firebase emulators:start --only auth,firestore --project demo-pokedojo \
  > /tmp/firebase-emulators.log 2>&1 &
EMULATOR_PID=$!

echo "Waiting for firestore emulator on 8080..."
timeout 60 bash -c "while ! curl -sf http://127.0.0.1:8080; do sleep 1; done"
echo "Waiting for auth emulator on 9099..."
timeout 60 bash -c "while ! curl -sf http://127.0.0.1:9099; do sleep 1; done"
echo "Emulators ready."

export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export GOOGLE_CLOUD_PROJECT=demo-pokedojo
export GCLOUD_PROJECT=demo-pokedojo
export VITE_FIREBASE_EMULATOR=1
export VITE_FIREBASE_API_KEY=demo-api-key
export VITE_FIREBASE_AUTH_DOMAIN=demo-pokedojo.firebaseapp.com
export VITE_FIREBASE_PROJECT_ID=demo-pokedojo
export VITE_FIREBASE_APP_ID=demo-app-id

"$@"
```

### Edit 1.4: Create `apps/web/vitest.emulator.config.ts` (new file)
```ts
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["tests/emulator/**/*.test.ts"],
    testTimeout: 20000,
  },
});
```

### Edit 1.5: Create `apps/web/tests/emulator/firestore-rules.test.ts` (new file)
```ts
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    firestore: {
      rules: readFileSync(
        new URL("../../../../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
    projectId: "demo-pokedojo",
  });
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

describe("firestore security rules", () => {
  it("allows a user to write and read their own workspace", async () => {
    const db = env.authenticatedContext("alice").firestore();
    await assertSucceeds(
      db.doc("workspaces/alice/decks/d1").set({ name: "Slowking" }),
    );
    await assertSucceeds(db.doc("workspaces/alice/decks/d1").get());
  });

  it("denies reading or writing another user's workspace", async () => {
    const db = env.authenticatedContext("bob").firestore();
    await assertFails(db.doc("workspaces/alice/decks/d1").get());
    await assertFails(db.doc("workspaces/alice/decks/d1").set({ name: "x" }));
  });

  it("denies unauthenticated access to workspaces", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(db.doc("workspaces/alice/decks/d1").get());
  });

  it("denies client access to pipeline collections", async () => {
    const db = env.authenticatedContext("alice").firestore();
    await assertFails(db.doc("cards/sv03-006").get());
    await assertFails(db.doc("cards/sv03-006").set({ name: "hack" }));
    await assertFails(db.doc("scenarios/s1").get());
  });
});
```

### Edit 1.6: Add devDep + script to `apps/web/package.json`
old_str:
```
    "test": "vitest run",
    "test:e2e": "playwright test",
```
new_str:
```
    "test": "vitest run",
    "test:emulator": "vitest run --config vitest.emulator.config.ts",
    "test:e2e": "playwright test",
```
old_str:
```
  "devDependencies": {
    "@playwright/test": "^1.60.0",
```
new_str:
```
  "devDependencies": {
    "@firebase/rules-unit-testing": "^5.0.0",
    "@playwright/test": "^1.60.0",
```

### Edit 1.7: Add root convenience script to `package.json`
old_str:
```
    "e2e:local": "bash scripts/e2e-local.sh",
```
new_str:
```
    "e2e:local": "bash scripts/e2e-local.sh",
    "test:emulator": "bash scripts/with-firebase-emulators.sh pnpm --filter web test:emulator",
```

### Test (RED first: run 1.5 before 1.2 — pipeline-collection test fails against wide-open rules; then apply 1.2 → GREEN)
```bash
pnpm install
chmod +x scripts/with-firebase-emulators.sh
pnpm test:emulator
# Expected: 4 passed (firestore-rules.test.ts)
```

### Commit
```bash
git add firebase.json firestore.rules scripts/with-firebase-emulators.sh apps/web/vitest.emulator.config.ts apps/web/tests/emulator/firestore-rules.test.ts apps/web/package.json package.json pnpm-lock.yaml
git commit -m "feat(web): lock down firestore rules to per-uid workspaces with rules tests"
```

---

## Task 2: Adding Identity Platform + Firebase web app to Pulumi

**Files:** `infra/auth.ts` (new), `infra/index.ts`

Requires Pulumi config before `pulumi up`:
```bash
pulumi config set googleOauthClientId <oauth-client-id>
pulumi config set --secret googleOauthClientSecret <oauth-client-secret>
```

### Edit 2.1: Create `infra/auth.ts` (new file)
```ts
import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

export interface AuthArgs {
    project: string;
}

/**
 * Firebase Auth (Identity Platform) for user Workspaces.
 * Providers: anonymous (bootstrap), Google, email link.
 * See docs/adr/0007-firebase-client-writes-for-workspaces.md.
 */
export function createAuth({ project }: AuthArgs) {
    const config = new pulumi.Config();

    const identityToolkitApi = new gcp.projects.Service("identitytoolkit-api", {
        project,
        service: "identitytoolkit.googleapis.com",
        disableOnDestroy: false,
    });

    const firebaseApi = new gcp.projects.Service("firebase-api", {
        project,
        service: "firebase.googleapis.com",
        disableOnDestroy: false,
    });

    const firebaseProject = new gcp.firebase.Project("pokedojo-firebase", {
        project,
    }, { dependsOn: [firebaseApi] });

    const authConfig = new gcp.identityplatform.Config("pokedojo-auth", {
        project,
        authorizedDomains: [
            "localhost",
            "pokedojo.pro",
            "www.pokedojo.pro",
        ],
        signIn: {
            allowDuplicateEmails: false,
            anonymous: { enabled: true },
            email: { enabled: true, passwordRequired: false },
        },
    }, { dependsOn: [identityToolkitApi, firebaseProject] });

    const googleIdp = new gcp.identityplatform.DefaultSupportedIdpConfig("google-idp", {
        project,
        idpId: "google.com",
        clientId: config.require("googleOauthClientId"),
        clientSecret: config.requireSecret("googleOauthClientSecret"),
        enabled: true,
    }, { dependsOn: [authConfig] });

    const webApp = new gcp.firebase.WebApp("pokedojo-web-app", {
        project,
        displayName: "PokeDojo Web",
    }, { dependsOn: [firebaseProject] });

    const webAppConfig = webApp.appId.apply((appId) =>
        gcp.firebase.getWebAppConfig({ webAppId: appId, project }),
    );

    return { googleIdp, webApp, webAppConfig };
}
```

### Edit 2.2: Wire into `infra/index.ts` — import
old_str:
```
import { createAnalytics } from "./analytics";
import { createCiCd } from "./cicd";
```
new_str:
```
import { createAnalytics } from "./analytics";
import { createAuth } from "./auth";
import { createCiCd } from "./cicd";
```

### Edit 2.3: Wire into `infra/index.ts` — instantiate + outputs
old_str:
```
// --- Ingest Monitoring ---

createIngestMonitoring({ project });
```
new_str:
```
// --- Ingest Monitoring ---

createIngestMonitoring({ project });

// --- Auth (Firebase / Identity Platform) ---

const { webApp, webAppConfig } = createAuth({ project });
```
old_str:
```
export const analyticsDatasetId = analyticsDataset.datasetId;
```
new_str:
```
export const analyticsDatasetId = analyticsDataset.datasetId;
export const firebaseApiKey = webAppConfig.apply((c) => c.apiKey);
export const firebaseAppId = webApp.appId;
export const firebaseAuthDomain = webAppConfig.apply((c) => c.authDomain);
export const firebaseProjectId = project;
```

### Test
```bash
cd infra && pnpm exec tsc --noEmit && pulumi preview
# Expected: typecheck clean; preview shows ~6 new resources, no replacements of existing ones
```
(`pulumi up` is run by the user when ready; outputs feed `VITE_FIREBASE_*` build env for Cloud Run in `infra/web.ts` — deferred to Task 14 note.)

### Commit
```bash
git add infra/auth.ts infra/index.ts
git commit -m "feat(infra): enable identity platform auth and firebase web app via pulumi"
```

---

## Task 3: Installing firebase and creating the client init module

**Files:** `apps/web/package.json`, `apps/web/app/lib/firebase.client.ts` (new), `apps/web/app/lib/firebase-env.d.ts` (new)

### Edit 3.1: Add dependency to `apps/web/package.json`
old_str:
```
    "effect": "catalog:",
    "framer-motion": "^12.39.0",
```
new_str:
```
    "effect": "catalog:",
    "firebase": "^12.9.0",
    "framer-motion": "^12.39.0",
```

### Edit 3.2: Create `apps/web/app/lib/firebase-env.d.ts` (new file)
```ts
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_EMULATOR?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
```

### Edit 3.3: Create `apps/web/app/lib/firebase.client.ts` (new file)
```ts
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

/**
 * Client-only Firebase singletons for the Workshop.
 *
 * The `.client.ts` suffix keeps this module (and its IndexedDB-backed
 * persistent cache) out of the server bundle. Config values are public
 * by design — isolation is enforced by firestore.rules, not secrecy.
 */

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

const existing = getApps();
const app = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);

export const workshopAuth = getAuth(app);

export const workshopDb = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

if (import.meta.env.VITE_FIREBASE_EMULATOR === "1") {
  connectAuthEmulator(workshopAuth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  connectFirestoreEmulator(workshopDb, "127.0.0.1", 8080);
}
```

### Test
```bash
pnpm install && pnpm --filter web typecheck
# Expected: clean
```

### Commit
```bash
git add apps/web/package.json apps/web/app/lib/firebase.client.ts apps/web/app/lib/firebase-env.d.ts pnpm-lock.yaml
git commit -m "feat(web): add firebase client sdk with persistent local cache init"
```

---

## Task 4: Adding Firebase workspace store — deck methods (TDD)

**Files:** `apps/web/app/lib/firebase-workspace-store.ts` (new), `apps/web/tests/emulator/firebase-workspace-store.test.ts` (new)

The factory is env-free (takes `db` + a uid Effect) so emulator tests can
construct their own app; the browser Layer comes in Task 5.

### Edit 4.1: Create `apps/web/app/lib/firebase-workspace-store.ts` (new file — deck methods real, remaining methods fail with "not implemented" until Task 5)
```ts
import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import type { Firestore } from "firebase/firestore";

import { WorkspaceStoreError } from "@pokedojo/logic";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Effect, Option, Schema } from "effect";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";

const decodeDeck = Schema.decodeUnknown(DeckSchema, { onExcessProperty: "ignore" });
const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema, { onExcessProperty: "ignore" });
const decodeGame = Schema.decodeUnknown(GameSchema, { onExcessProperty: "ignore" });

function fail(message: string, cause?: unknown) {
  return new WorkspaceStoreError({ cause, message });
}

function wrap<A>(run: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => fail(message, cause),
    try: run,
  });
}

/**
 * Firestore-backed `WorkspaceStore` implementation.
 *
 * Documents live at `workspaces/{uid}/{decks|versions|games}/{id}` and
 * are decoded on read so shape drift surfaces as `WorkspaceStoreError`.
 * Offline behaviour comes from the Firestore client cache configured in
 * `firebase.client.ts` — this module owns no sync logic.
 */
export function makeFirebaseWorkspaceStore(
  db: Firestore,
  uid: Effect.Effect<string, WorkspaceStoreError>,
): WorkspaceStoreService {
  const notImplemented = (name: string) =>
    Effect.fail(fail(`${name}: not implemented`));

  return {
    deleteDeck: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "decks", id)),
          "deleteDeck failed",
        );
      }),

    deleteDeckVersion: () => notImplemented("deleteDeckVersion"),
    deleteGame: () => notImplemented("deleteGame"),

    getDeck: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "decks", id)),
          "getDeck failed",
        );
        if (!snap.exists()) return Option.none<Deck>();
        const decoded = yield* decodeDeck(snap.data()).pipe(
          Effect.mapError((cause) => fail("getDeck: decode failed", cause)),
        );
        return Option.some(decoded);
      }),

    getDeckVersion: () => notImplemented("getDeckVersion"),
    getGame: () => notImplemented("getGame"),

    listDecks: Effect.gen(function* () {
      const owner = yield* uid;
      const snaps = yield* wrap(
        () => getDocs(collection(db, "workspaces", owner, "decks")),
        "listDecks failed",
      );
      const decoded = yield* Effect.all(
        snaps.docs.map((d) =>
          decodeDeck(d.data()).pipe(
            Effect.mapError((cause) => fail("listDecks: decode failed", cause)),
          ),
        ),
      );
      return [...decoded].sort((a, b) => b.updatedAt - a.updatedAt);
    }),

    listGamesForDeck: () => notImplemented("listGamesForDeck"),
    listVersionsForDeck: () => notImplemented("listVersionsForDeck"),

    saveDeck: (deck) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => setDoc(doc(db, "workspaces", owner, "decks", deck.id), deck),
          "saveDeck failed",
        );
      }),

    saveDeckVersion: () => notImplemented("saveDeckVersion"),
    saveGame: () => notImplemented("saveGame"),
  };
}

// Referenced by Task 5 list/get implementations; exported here so Task 4
// compiles without unused-import errors.
export const workspaceDecoders = { decodeDeckVersion, decodeGame, query, where };
```

**Note:** the `workspaceDecoders` export exists solely to keep
`query`/`where`/decoder imports referenced until Task 5 uses them; Task 5
deletes it.

### Edit 4.2: Create `apps/web/tests/emulator/firebase-workspace-store.test.ts` (new file — deck coverage now; Task 5 appends the rest)
```ts
import type { Deck } from "@pokedojo/types";

import { Effect, Option } from "effect";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { beforeAll, describe, expect, it } from "vitest";

import { makeFirebaseWorkspaceStore } from "../../app/lib/firebase-workspace-store";

const app = initializeApp(
  { apiKey: "demo-api-key", projectId: "demo-pokedojo" },
  "workspace-store-test",
);
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(db, "127.0.0.1", 8080);

let uid = "";

beforeAll(async () => {
  const credential = await signInAnonymously(auth);
  uid = credential.user.uid;
});

function makeStore() {
  return makeFirebaseWorkspaceStore(db, Effect.succeed(uid));
}

function sampleDeck(id: string, updatedAt: number): Deck {
  return {
    archetype: null,
    createdAt: updatedAt,
    currentVersionId: `${id}-v1`,
    format: "standard",
    id,
    name: `Deck ${id}`,
    notes: "",
    parentDeckId: null,
    updatedAt,
  };
}

describe("firebase workspace store — decks", () => {
  it("round-trips a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d1", 100)));
    const loaded = await Effect.runPromise(store.getDeck("d1"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isSome(loaded)) {
      expect(loaded.value.name).toBe("Deck d1");
    }
  });

  it("returns none for a missing deck", async () => {
    const store = makeStore();
    const loaded = await Effect.runPromise(store.getDeck("missing"));
    expect(Option.isNone(loaded)).toBe(true);
  });

  it("lists decks newest-updated first", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("older", 200)));
    await Effect.runPromise(store.saveDeck(sampleDeck("newer", 300)));
    const decks = await Effect.runPromise(store.listDecks);
    const ids = decks.map((d) => d.id);
    expect(ids.indexOf("newer")).toBeLessThan(ids.indexOf("older"));
  });

  it("deletes a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("doomed", 100)));
    await Effect.runPromise(store.deleteDeck("doomed"));
    const loaded = await Effect.runPromise(store.getDeck("doomed"));
    expect(Option.isNone(loaded)).toBe(true);
  });

  it("fails with WorkspaceStoreError when unauthenticated uid effect fails", async () => {
    const store = makeFirebaseWorkspaceStore(
      db,
      Effect.fail(new (await import("@pokedojo/logic")).WorkspaceStoreError({ message: "not signed in" })),
    );
    const result = await Effect.runPromise(Effect.either(store.listDecks));
    expect(result._tag).toBe("Left");
  });
});
```

### Test (RED: create 4.2 first, watch it fail to import; then 4.1 → GREEN)
```bash
pnpm test:emulator
# Expected: firestore-rules 4 passed + firebase-workspace-store 5 passed
```

### Commit
```bash
git add apps/web/app/lib/firebase-workspace-store.ts apps/web/tests/emulator/firebase-workspace-store.test.ts
git commit -m "feat(web): add firestore-backed workspace store deck methods"
```

---

## Task 5: Adding Firebase workspace store — version + game methods (TDD)

**Files:** `apps/web/app/lib/firebase-workspace-store.ts`, `apps/web/app/lib/firebase-workspace-store.client.ts` (new), `apps/web/tests/emulator/firebase-workspace-store.test.ts`

### Edit 5.1: Append version/game tests to `apps/web/tests/emulator/firebase-workspace-store.test.ts`
old_str:
```
  it("fails with WorkspaceStoreError when unauthenticated uid effect fails", async () => {
```
new_str (insert new describe block before, keeping the failing-uid test at the end of the deck block):
```
  it("round-trips versions and games for a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d2", 100)));
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "first",
        createdAt: 100,
        deckId: "d2",
        decklistText: "4 Slowpoke SSP 1",
        id: "d2-v1",
      }),
    );
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "second",
        createdAt: 200,
        deckId: "d2",
        decklistText: "4 Slowpoke SSP 1\n1 Slowking SSP 2",
        id: "d2-v2",
      }),
    );
    await Effect.runPromise(
      store.saveGame({
        createdAt: 300,
        deckId: "d2",
        deckVersionId: "d2-v2",
        id: "d2-g1",
        opponentName: "TestOpponent",
        rawLog: "Setup",
        summary: (await Effect.runPromise(store.getGame("nonexistent"))) === undefined
          ? { actors: [], outcome: "unknown", turnCount: 0 }
          : { actors: [], outcome: "unknown", turnCount: 0 },
      }),
    );

    const versions = await Effect.runPromise(store.listVersionsForDeck("d2"));
    expect(versions.map((v) => v.id)).toEqual(["d2-v1", "d2-v2"]);

    const version = await Effect.runPromise(store.getDeckVersion("d2-v1"));
    expect(Option.isSome(version)).toBe(true);

    const games = await Effect.runPromise(store.listGamesForDeck("d2"));
    expect(games.map((g) => g.id)).toEqual(["d2-g1"]);

    const game = await Effect.runPromise(store.getGame("d2-g1"));
    expect(Option.isSome(game)).toBe(true);

    await Effect.runPromise(store.deleteGame("d2-g1"));
    await Effect.runPromise(store.deleteDeckVersion("d2-v1"));
    expect(
      Option.isNone(await Effect.runPromise(store.getGame("d2-g1"))),
    ).toBe(true);
    expect(
      Option.isNone(await Effect.runPromise(store.getDeckVersion("d2-v1"))),
    ).toBe(true);
  });

  it("fails with WorkspaceStoreError when unauthenticated uid effect fails", async () => {
```
**Implementer note:** before running, replace the `summary:` value above with a
valid `GameSummary` literal that satisfies `GameSummarySchema`
(`packages/types/src/game-summary.ts`) — read that file and use its exact
required fields. This is the ONLY permitted lookup in this plan; the schema
shape was not needed elsewhere.

### Edit 5.2: Implement remaining methods in `apps/web/app/lib/firebase-workspace-store.ts`

Replace each stub. Full replacement pairs:

old_str:
```
    deleteDeckVersion: () => notImplemented("deleteDeckVersion"),
    deleteGame: () => notImplemented("deleteGame"),
```
new_str:
```
    deleteDeckVersion: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "versions", id)),
          "deleteDeckVersion failed",
        );
      }),

    deleteGame: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "games", id)),
          "deleteGame failed",
        );
      }),
```
old_str:
```
    getDeckVersion: () => notImplemented("getDeckVersion"),
    getGame: () => notImplemented("getGame"),
```
new_str:
```
    getDeckVersion: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "versions", id)),
          "getDeckVersion failed",
        );
        if (!snap.exists()) return Option.none<DeckVersion>();
        const decoded = yield* decodeDeckVersion(snap.data()).pipe(
          Effect.mapError((cause) => fail("getDeckVersion: decode failed", cause)),
        );
        return Option.some(decoded);
      }),

    getGame: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "games", id)),
          "getGame failed",
        );
        if (!snap.exists()) return Option.none<Game>();
        const decoded = yield* decodeGame(snap.data()).pipe(
          Effect.mapError((cause) => fail("getGame: decode failed", cause)),
        );
        return Option.some(decoded);
      }),
```
old_str:
```
    listGamesForDeck: () => notImplemented("listGamesForDeck"),
    listVersionsForDeck: () => notImplemented("listVersionsForDeck"),
```
new_str:
```
    listGamesForDeck: (deckId) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snaps = yield* wrap(
          () =>
            getDocs(
              query(
                collection(db, "workspaces", owner, "games"),
                where("deckId", "==", deckId),
              ),
            ),
          "listGamesForDeck failed",
        );
        const decoded = yield* Effect.all(
          snaps.docs.map((d) =>
            decodeGame(d.data()).pipe(
              Effect.mapError((cause) =>
                fail("listGamesForDeck: decode failed", cause),
              ),
            ),
          ),
        );
        return [...decoded].sort((a, b) => b.createdAt - a.createdAt);
      }),

    listVersionsForDeck: (deckId) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snaps = yield* wrap(
          () =>
            getDocs(
              query(
                collection(db, "workspaces", owner, "versions"),
                where("deckId", "==", deckId),
              ),
            ),
          "listVersionsForDeck failed",
        );
        const decoded = yield* Effect.all(
          snaps.docs.map((d) =>
            decodeDeckVersion(d.data()).pipe(
              Effect.mapError((cause) =>
                fail("listVersionsForDeck: decode failed", cause),
              ),
            ),
          ),
        );
        return [...decoded].sort((a, b) => a.createdAt - b.createdAt);
      }),
```
old_str:
```
    saveDeckVersion: () => notImplemented("saveDeckVersion"),
    saveGame: () => notImplemented("saveGame"),
```
new_str:
```
    saveDeckVersion: (version) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () =>
            setDoc(doc(db, "workspaces", owner, "versions", version.id), version),
          "saveDeckVersion failed",
        );
      }),

    saveGame: (game) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => setDoc(doc(db, "workspaces", owner, "games", game.id), game),
          "saveGame failed",
        );
      }),
```
old_str:
```
// Referenced by Task 5 list/get implementations; exported here so Task 4
// compiles without unused-import errors.
export const workspaceDecoders = { decodeDeckVersion, decodeGame, query, where };
```
new_str:
```
```
Also remove the now-unused stub helper:
old_str:
```
  const notImplemented = (name: string) =>
    Effect.fail(fail(`${name}: not implemented`));

  return {
```
new_str:
```
  return {
```

### Edit 5.3: Create `apps/web/app/lib/firebase-workspace-store.client.ts` (new file — browser Layer with anonymous bootstrap)
```ts
import { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { signInAnonymously } from "firebase/auth";

import { workshopAuth, workshopDb } from "./firebase.client";
import { makeFirebaseWorkspaceStore } from "./firebase-workspace-store";

/**
 * Resolves the current uid, waiting for auth restoration and creating an
 * anonymous session if the visitor has none. Waiting on `authStateReady`
 * prevents a page-load race from minting a fresh anonymous user (and an
 * orphan workspace) while the previous session is still being restored.
 */
const liveUid: Effect.Effect<string, WorkspaceStoreError> = Effect.gen(
  function* () {
    yield* Effect.tryPromise({
      catch: (cause) =>
        new WorkspaceStoreError({ cause, message: "auth state failed to resolve" }),
      try: () => workshopAuth.authStateReady(),
    });
    const existing = workshopAuth.currentUser;
    if (existing !== null) return existing.uid;
    const credential = yield* Effect.tryPromise({
      catch: (cause) =>
        new WorkspaceStoreError({ cause, message: "anonymous sign-in failed" }),
      try: () => signInAnonymously(workshopAuth),
    });
    return credential.user.uid;
  },
);

export const FirebaseWorkspaceStoreLayer = Layer.sync(WorkspaceStore, () =>
  makeFirebaseWorkspaceStore(workshopDb, liveUid),
);
```

### Test
```bash
pnpm test:emulator && pnpm --filter web typecheck
# Expected: rules 4 passed, store 6 passed; typecheck clean
```

### Commit
```bash
git add apps/web/app/lib/firebase-workspace-store.ts apps/web/app/lib/firebase-workspace-store.client.ts apps/web/tests/emulator/firebase-workspace-store.test.ts
git commit -m "feat(web): complete firestore workspace store and browser layer with anon bootstrap"
```

---

## Task 6: Adding useWorkshopAuth hook (TDD)

**Files:** `apps/web/app/features/workshop/useWorkshopAuth.ts` (new), `apps/web/app/features/workshop/useWorkshopAuth.test.ts` (new)

### Edit 6.1: Create `apps/web/app/features/workshop/useWorkshopAuth.ts` (new file)
```ts
import type { User } from "firebase/auth";

import { Data } from "effect";
import { FirebaseError } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { useCallback, useEffect, useState } from "react";

import { workshopAuth } from "~/lib/firebase.client";

export class WorkshopAuthError extends Data.TaggedError("WorkshopAuthError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const EMAIL_FOR_LINK_KEY = "pokedojo-workshop-email-for-link";

export type WorkshopAuthStatus = "anonymous" | "loading" | "signed-in";

export interface WorkshopAuth {
  readonly emailLinkSent: boolean;
  readonly error: WorkshopAuthError | null;
  readonly linkGoogle: () => void;
  readonly sendEmailLink: (email: string) => void;
  readonly signOutUser: () => void;
  readonly status: WorkshopAuthStatus;
  readonly user: User | null;
}

/**
 * Workshop auth state. Anonymous-first: any visitor without a session gets
 * an anonymous account (same uid the workspace store writes under). Linking
 * Google or an email link upgrades the account in place — the uid, and
 * therefore the workspace, is preserved.
 */
export function useWorkshopAuth(): WorkshopAuth {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<WorkshopAuthError | null>(null);
  const [emailLinkSent, setEmailLinkSent] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(workshopAuth, (next) => {
      setUser(next);
      if (next === null) {
        void (async () => {
          try {
            await signInAnonymously(workshopAuth);
          } catch (cause) {
            setError(
              new WorkshopAuthError({ cause, message: "anonymous sign-in failed" }),
            );
          }
        })();
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isSignInWithEmailLink(workshopAuth, window.location.href)) return;
    const email = window.localStorage.getItem(EMAIL_FOR_LINK_KEY);
    if (email === null) return;
    void (async () => {
      try {
        const current = workshopAuth.currentUser;
        if (current !== null && current.isAnonymous) {
          await linkWithCredential(
            current,
            EmailAuthProvider.credentialWithLink(email, window.location.href),
          );
        } else {
          await signInWithEmailLink(workshopAuth, email, window.location.href);
        }
        window.localStorage.removeItem(EMAIL_FOR_LINK_KEY);
      } catch (cause) {
        setError(
          new WorkshopAuthError({ cause, message: "completing email sign-in failed" }),
        );
      }
    })();
  }, []);

  const linkGoogle = useCallback(() => {
    void (async () => {
      setError(null);
      const provider = new GoogleAuthProvider();
      const current = workshopAuth.currentUser;
      try {
        if (current !== null && current.isAnonymous) {
          await linkWithPopup(current, provider);
        } else {
          await signInWithPopup(workshopAuth, provider);
        }
      } catch (cause) {
        if (
          cause instanceof FirebaseError &&
          cause.code === "auth/credential-already-in-use"
        ) {
          const credential = GoogleAuthProvider.credentialFromError(cause);
          if (credential !== null) {
            try {
              await signInWithCredential(workshopAuth, credential);
              return;
            } catch (inner) {
              setError(
                new WorkshopAuthError({ cause: inner, message: "Google sign-in failed" }),
              );
              return;
            }
          }
        }
        setError(new WorkshopAuthError({ cause, message: "Google sign-in failed" }));
      }
    })();
  }, []);

  const sendEmailLink = useCallback((email: string) => {
    void (async () => {
      setError(null);
      try {
        await sendSignInLinkToEmail(workshopAuth, email, {
          handleCodeInApp: true,
          url: `${window.location.origin}/toolbelt/workshop`,
        });
        window.localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
        setEmailLinkSent(true);
      } catch (cause) {
        setError(
          new WorkshopAuthError({ cause, message: "sending sign-in link failed" }),
        );
      }
    })();
  }, []);

  const signOutUser = useCallback(() => {
    void (async () => {
      setError(null);
      try {
        await signOut(workshopAuth);
      } catch (cause) {
        setError(new WorkshopAuthError({ cause, message: "sign-out failed" }));
      }
    })();
  }, []);

  const status: WorkshopAuthStatus =
    user === null ? "loading" : user.isAnonymous ? "anonymous" : "signed-in";

  return { emailLinkSent, error, linkGoogle, sendEmailLink, signOutUser, status, user };
}
```

### Edit 6.2: Create `apps/web/app/features/workshop/useWorkshopAuth.test.ts` (new file)
```ts
import type { User } from "firebase/auth";

import { act, renderHook, waitFor } from "@testing-library/react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useWorkshopAuth } from "./useWorkshopAuth";

vi.mock("~/lib/firebase.client", () => ({
  workshopAuth: { currentUser: null },
}));

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credentialWithLink: vi.fn() },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    static credentialFromError = vi.fn(() => null);
  },
  isSignInWithEmailLink: vi.fn(() => false),
  linkWithCredential: vi.fn(),
  linkWithPopup: vi.fn(),
  onAuthStateChanged: vi.fn(() => () => undefined),
  sendSignInLinkToEmail: vi.fn(() => Promise.resolve()),
  signInAnonymously: vi.fn(() => Promise.resolve({})),
  signInWithCredential: vi.fn(),
  signInWithEmailLink: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
}));

function makeUser(isAnonymous: boolean): User {
  const raw: unknown = { isAnonymous, uid: "u1" };
  // Narrow via runtime check instead of assertion (repo bans `as`).
  if (typeof raw === "object" && raw !== null && "uid" in raw) {
    return Object.assign(Object.create(null), raw);
  }
  throw new Error("unreachable");
}

describe("useWorkshopAuth", () => {
  beforeEach(() => {
    vi.mocked(onAuthStateChanged).mockClear();
    vi.mocked(signInAnonymously).mockClear();
  });

  it("starts in loading status", () => {
    const { result } = renderHook(() => useWorkshopAuth());
    expect(result.current.status).toBe("loading");
  });

  it("bootstraps an anonymous session when auth state is null", async () => {
    renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(null);
    });
    await waitFor(() => {
      expect(vi.mocked(signInAnonymously)).toHaveBeenCalledTimes(1);
    });
  });

  it("reports anonymous status for an anonymous user", async () => {
    const { result } = renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(true));
    });
    expect(result.current.status).toBe("anonymous");
  });

  it("reports signed-in status for a linked user", async () => {
    const { result } = renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(false));
    });
    expect(result.current.status).toBe("signed-in");
  });
});
```
**Implementer note:** if `makeUser`'s structural trick fails the `User` type
(TS may demand more members), replace its body with a mock via
`vi.mocked`-friendly partials by changing the hook test to assert on
`result.current.user?.isAnonymous` — do NOT introduce a type assertion. If
TypeScript rejects it, type `subscriber`'s argument handling with
`Parameters<typeof onAuthStateChanged>` instead.

### Test (RED: 6.2 first — fails on missing module; then 6.1 → GREEN)
```bash
pnpm --filter web test -- useWorkshopAuth
# Expected: 4 passed
```

### Commit
```bash
git add apps/web/app/features/workshop/useWorkshopAuth.ts apps/web/app/features/workshop/useWorkshopAuth.test.ts
git commit -m "feat(web): add anonymous-first workshop auth hook with account linking"
```

---

## Task 7: Adding WorkshopAuthBadge and wiring into workshop index

**Files:** `apps/web/app/features/workshop/WorkshopAuthBadge.tsx` (new), `apps/web/app/routes/toolbelt.workshop._index.tsx`

### Edit 7.1: Create `apps/web/app/features/workshop/WorkshopAuthBadge.tsx` (new file)
```tsx
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";

import { useWorkshopAuth } from "./useWorkshopAuth";

export function WorkshopAuthBadge() {
  const { emailLinkSent, error, linkGoogle, sendEmailLink, signOutUser, status, user } =
    useWorkshopAuth();
  const [email, setEmail] = useState("");
  const [showEmailForm, setShowEmailForm] = useState(false);

  if (status === "loading") {
    return <p className="text-sm text-content-subtle">Connecting…</p>;
  }

  if (status === "signed-in") {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-content-subtle">{user?.email ?? "Signed in"}</span>
        <button
          className="inline-flex items-center gap-1 rounded-lg border border-border/50 px-3 py-1.5 hover:border-brand"
          onClick={signOutUser}
          type="button"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-4 text-sm space-y-3">
      <p className="text-content-subtle">
        Guest workspace — sign in to keep your decks and games on every device.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-1.5 text-white font-medium hover:bg-brand/90"
          onClick={linkGoogle}
          type="button"
        >
          <LogIn className="h-4 w-4" />
          Sign in with Google
        </button>
        <button
          className="inline-flex items-center gap-2 rounded-lg border border-border/50 px-3 py-1.5 hover:border-brand"
          onClick={() => setShowEmailForm((v) => !v)}
          type="button"
        >
          <Mail className="h-4 w-4" />
          Email me a sign-in link
        </button>
      </div>
      {showEmailForm ? (
        emailLinkSent ? (
          <p>Link sent — check your inbox.</p>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim().length > 0) sendEmailLink(email.trim());
            }}
          >
            <input
              aria-label="Email address"
              className="flex-1 rounded-lg border border-border/50 bg-surface-raised px-3 py-1.5 focus:border-brand focus:outline-none"
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              type="email"
              value={email}
            />
            <button
              className="rounded-lg bg-brand px-3 py-1.5 text-white font-medium hover:bg-brand/90"
              type="submit"
            >
              Send
            </button>
          </form>
        )
      ) : null}
      {error !== null ? (
        <p className="text-red-500">{error.message}</p>
      ) : null}
    </div>
  );
}
```

### Edit 7.2: Wire badge into `apps/web/app/routes/toolbelt.workshop._index.tsx`
old_str:
```
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { requireFlag } from "~/lib/feature-flags.server";
```
new_str:
```
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { WorkshopAuthBadge } from "~/features/workshop/WorkshopAuthBadge";
import { requireFlag } from "~/lib/feature-flags.server";
```
old_str:
```
        <p className="mt-2 text-content-subtle text-lg">
          Save decks and review pasted PTCG Live game logs. Everything stays in this browser.
        </p>
        <div className="mt-4">
          <ImportExportButtons onImport={() => void refresh()} />
        </div>
```
new_str:
```
        <p className="mt-2 text-content-subtle text-lg">
          Save decks and review pasted PTCG Live game logs. Works offline, syncs when you're online.
        </p>
        <div className="mt-4">
          <WorkshopAuthBadge />
        </div>
        <div className="mt-4">
          <ImportExportButtons onImport={() => void refresh()} />
        </div>
```

### Test
```bash
pnpm --filter web typecheck && pnpm --filter web lint
# Expected: clean
```

### Commit
```bash
git add apps/web/app/features/workshop/WorkshopAuthBadge.tsx apps/web/app/routes/toolbelt.workshop._index.tsx
git commit -m "feat(web): add workshop auth badge with google and email-link sign-in"
```

---

## Task 8: Swapping runWorkshop to the Firebase layer

**Files:** `apps/web/app/lib/run-workshop.ts`

### Edit 8.1: Replace layer in `apps/web/app/lib/run-workshop.ts` (whole file)
old_str:
```
import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

import { IndexedDbWorkspaceStoreLayer } from "./indexeddb-workspace-store";

/**
 * Runs a workshop Effect on the client, providing the IndexedDB layer.
 * Callers write programs against the `WorkspaceStore` service and let
 * this helper wire the browser-only implementation at the edge.
 */
export function runWorkshop<A, E>(
  effect: Effect.Effect<A, E, WorkspaceStore>,
): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(IndexedDbWorkspaceStoreLayer)));
}
```
new_str:
```
import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

import { FirebaseWorkspaceStoreLayer } from "./firebase-workspace-store.client";

/**
 * Runs a workshop Effect on the client, providing the Firestore-backed
 * layer (offline-first via the Firebase client cache). Callers write
 * programs against the `WorkspaceStore` service and let this helper wire
 * the browser-only implementation at the edge.
 */
export function runWorkshop<A, E>(
  effect: Effect.Effect<A, E, WorkspaceStore>,
): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(FirebaseWorkspaceStoreLayer)));
}
```

### Test
```bash
pnpm --filter web typecheck
# Expected: clean
```

### Commit
```bash
git add apps/web/app/lib/run-workshop.ts
git commit -m "feat(web): switch workshop storage to firestore-backed layer"
```

---

## Task 9: Removing the workshop feature flag

**Files:** `apps/web/app/lib/feature-flags.server.ts`, `apps/web/app/routes/toolbelt.workshop._index.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`

### Edit 9.1: `feature-flags.server.ts`
old_str:
```
export type FeatureFlag = "academy" | "card-search" | "deck-radar" | "dojo" | "workshop";
```
new_str:
```
export type FeatureFlag = "academy" | "card-search" | "deck-radar" | "dojo";
```
old_str:
```
  "dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
  "workshop": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
};
```
new_str:
```
  "dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
};
```

### Edit 9.2: `toolbelt.workshop._index.tsx` — drop loader + import
old_str:
```
import { WorkshopAuthBadge } from "~/features/workshop/WorkshopAuthBadge";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export async function loader({ request }: { request: Request }) {
  await requireFlag("workshop", request);
  return null;
}

export function meta() {
```
new_str:
```
import { WorkshopAuthBadge } from "~/features/workshop/WorkshopAuthBadge";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function meta() {
```

### Edit 9.3: `toolbelt.workshop.$deckId._index.tsx`
old_str:
```
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
```
new_str:
```
import { buildMeta, SITE_URL } from "~/lib/meta";
```
old_str:
```
export async function loader({ request }: { request: Request }) {
  await requireFlag("workshop", request);
  return null;
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
```
new_str:
```
export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
```

### Edit 9.4: `toolbelt.workshop.$deckId.$gameId.tsx`
old_str:
```
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
```
new_str:
```
import { buildMeta, SITE_URL } from "~/lib/meta";
```
old_str:
```
export async function loader({ request }: { request: Request }) {
  await requireFlag("workshop", request);
  return null;
}

export function meta() {
  return buildMeta({
    description: "Game review — Deck Workshop",
```
new_str:
```
export function meta() {
  return buildMeta({
    description: "Game review — Deck Workshop",
```

### Test
```bash
pnpm --filter web typecheck && pnpm --filter web lint && pnpm --filter web test
# Expected: clean; unit tests pass
```

### Commit
```bash
git add apps/web/app/lib/feature-flags.server.ts apps/web/app/routes/toolbelt.workshop._index.tsx "apps/web/app/routes/toolbelt.workshop.\$deckId._index.tsx" "apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx"
git commit -m "feat(web): remove workshop feature flag now that auth gates workspaces"
```

---

## Task 10: Deleting the IndexedDB store

**Files:** delete `apps/web/app/lib/indexeddb-workspace-store.ts`, `apps/web/app/lib/indexeddb-workspace-store.test.ts`; edit `apps/web/package.json`

### Edit 10.1: Delete files
```bash
git rm apps/web/app/lib/indexeddb-workspace-store.ts apps/web/app/lib/indexeddb-workspace-store.test.ts
```

### Edit 10.2: Drop dep from `apps/web/package.json`
old_str:
```
    "gray-matter": "^4.0.3",
    "idb-keyval": "^6.2.6",
    "isbot": "^5.1.40",
```
new_str:
```
    "gray-matter": "^4.0.3",
    "isbot": "^5.1.40",
```
Also drop `fake-indexeddb` if (and only if) `grep -r fake-indexeddb apps/web --include="*.ts" -l` returns only the deleted test — verify with that exact command; if other tests use it, leave it:
old_str:
```
    "esbuild": "0.28.0",
    "fake-indexeddb": "^6.2.5",
    "jsdom": "^29.1.1",
```
new_str:
```
    "esbuild": "0.28.0",
    "jsdom": "^29.1.1",
```

### Test
```bash
pnpm install && pnpm --filter web typecheck && pnpm --filter web test
# Expected: clean — nothing imports the deleted module
```

### Commit
```bash
git add -A apps/web pnpm-lock.yaml
git commit -m "chore(web): delete indexeddb workspace store in favor of firestore layer"
```

---

## Task 11: Repointing workshop E2E at emulators

**Files:** `scripts/e2e-local.sh` (new — currently missing though referenced by root `e2e:local`), `apps/web/tests/e2e/workshop.spec.ts`

### Edit 11.1: Create `scripts/e2e-local.sh` (new file, `chmod +x`)
```bash
#!/usr/bin/env bash
# Local E2E: firebase emulators (auth + firestore, rules loaded) + seeded
# data + Playwright. See .agents/skills/local-e2e.
set -euo pipefail

exec bash "$(dirname "$0")/with-firebase-emulators.sh" bash -c '
  set -euo pipefail
  echo "=== Seeding Firestore ==="
  pnpm --filter @pokedojo/ingest exec tsx src/seed.ts
  echo "=== Running E2E Tests ==="
  cd apps/web
  pnpm exec playwright test "$@"
' _ "$@"
```

### Edit 11.2: Update comment in `apps/web/tests/e2e/workshop.spec.ts`
old_str:
```
  test.beforeEach(async ({ context }) => {
    // Fresh browser context so IndexedDB starts empty.
    await context.clearCookies();
  });
```
new_str:
```
  test.beforeEach(async ({ context }) => {
    // Each Playwright context is a fresh browser profile, so the Firebase
    // auth emulator mints a new anonymous user (empty workspace) per test.
    await context.clearCookies();
  });
```

### Test
```bash
chmod +x scripts/e2e-local.sh
pnpm e2e:local -- tests/e2e/workshop.spec.ts
# Expected: 2 passed (create/paste/review flow + export round-trip)
```

### Commit
```bash
git add scripts/e2e-local.sh apps/web/tests/e2e/workshop.spec.ts
git commit -m "test(web): run workshop e2e against firebase auth and firestore emulators"
```

---

## Task 12: Writing one-off FS→Firestore migration script

**Files:** `scripts/migrate-workspace-to-firestore.mts` (new, deleted in Task 13)

### Edit 12.1: Create `scripts/migrate-workspace-to-firestore.mts`
```ts
#!/usr/bin/env tsx
/**
 * ONE-OFF: migrate ~/.pokedojo/workspace (filesystem WorkspaceStore JSON)
 * into Firestore `workspaces/{uid}/…` via the admin SDK (ADC).
 *
 * Usage:
 *   pnpm exec tsx scripts/migrate-workspace-to-firestore.mts <uid>
 *
 * Get <uid> from the workshop UI after signing in (Firebase console →
 * Authentication, or log workshopAuth.currentUser.uid). Delete this
 * script after running it (Task 13).
 */
import { FileSystem } from "@effect/platform";
import { NodeContext, NodeRuntime } from "@effect/platform-node";
import { getDb } from "@pokedojo/db";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

class MigrateError extends Data.TaggedError("MigrateError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const decodeDeckJson = Schema.decodeUnknown(Schema.parseJson(DeckSchema));
const decodeVersionJson = Schema.decodeUnknown(Schema.parseJson(DeckVersionSchema));
const decodeGameJson = Schema.decodeUnknown(Schema.parseJson(GameSchema));

const uid = process.argv[2];
const root = `${process.env.HOME ?? "."}/.pokedojo/workspace`;

const program = Effect.gen(function* () {
  if (uid === undefined || uid.length === 0) {
    return yield* Effect.fail(
      new MigrateError({ message: "usage: migrate-workspace-to-firestore.mts <uid>" }),
    );
  }
  const fs = yield* FileSystem.FileSystem;
  const db = getDb();

  const listJson = (dir: string) =>
    Effect.gen(function* () {
      const exists = yield* fs.exists(dir).pipe(
        Effect.mapError((cause) => new MigrateError({ cause, message: `stat ${dir}` })),
      );
      if (!exists) return [];
      const names = yield* fs.readDirectory(dir).pipe(
        Effect.mapError((cause) => new MigrateError({ cause, message: `read ${dir}` })),
      );
      return names.filter((name) => name.endsWith(".json"));
    });

  const readText = (path: string) =>
    fs.readFileString(path).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `read ${path}` })),
    );

  const write = (path: string, value: object) =>
    Effect.tryPromise({
      catch: (cause) => new MigrateError({ cause, message: `write ${path}` }),
      try: () => db.doc(path).set({ ...value }),
    });

  let migrated = 0;

  for (const name of yield* listJson(`${root}/decks`)) {
    const deck = yield* decodeDeckJson(yield* readText(`${root}/decks/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode deck ${name}` })),
    );
    yield* write(`workspaces/${uid}/decks/${deck.id}`, deck);
    migrated += 1;
  }

  for (const name of yield* listJson(`${root}/versions`)) {
    const version = yield* decodeVersionJson(yield* readText(`${root}/versions/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode version ${name}` })),
    );
    yield* write(`workspaces/${uid}/versions/${version.id}`, version);
    migrated += 1;
  }

  for (const name of yield* listJson(`${root}/games`)) {
    const game = yield* decodeGameJson(yield* readText(`${root}/games/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode game ${name}` })),
    );
    yield* write(`workspaces/${uid}/games/${game.id}`, game);
    migrated += 1;
  }

  yield* Effect.log(`Migrated ${migrated} documents to workspaces/${uid}`);
});

program.pipe(Effect.provide(NodeContext.layer), NodeRuntime.runMain);
```

### Test (dry-run against emulator first, then prod)
```bash
# Emulator dry-run:
bash scripts/with-firebase-emulators.sh pnpm exec tsx scripts/migrate-workspace-to-firestore.mts test-uid
# Expected: "Migrated N documents to workspaces/test-uid"

# Real run (user executes, with their real uid, after `pulumi up` + first sign-in):
pnpm exec tsx scripts/migrate-workspace-to-firestore.mts <real-uid>
```

### Commit
```bash
git add scripts/migrate-workspace-to-firestore.mts
git commit -m "chore(scripts): add one-off filesystem workspace to firestore migration"
```

---

## Task 13: Deleting FS store, CLI workshop commands, migration script

**Blocked until:** the real migration run in Task 12 is verified by the user.

**Files:** delete `packages/db/src/workspace/` (2 files), `scripts/commands/workshop.ts`, `scripts/migrate-workspace-to-firestore.mts`, `.agents/skills/saving-pasted-workshop-input/`; edit `scripts/cli.ts`, `packages/db/package.json`

### Edit 13.1: Delete files
```bash
git rm -r packages/db/src/workspace scripts/commands/workshop.ts scripts/migrate-workspace-to-firestore.mts
rm -rf .agents/skills/saving-pasted-workshop-input
```

### Edit 13.2: `scripts/cli.ts` — drop workshop commands
old_str:
```
import { statusCommand } from "./commands/status.js";
import { triggerCommand } from "./commands/trigger.js";
import { deckCommand, gameCommand } from "./commands/workshop.js";

const rootCommand = Command.make("ops").pipe(
  Command.withDescription("PokeDojo operations CLI"),
  Command.withSubcommands([auditKataCommand, cardsCommand, clearStaleCommand, deckCommand, gameCommand, metaCommand, statusCommand, triggerCommand]),
);
```
new_str:
```
import { statusCommand } from "./commands/status.js";
import { triggerCommand } from "./commands/trigger.js";

const rootCommand = Command.make("ops").pipe(
  Command.withDescription("PokeDojo operations CLI"),
  Command.withSubcommands([auditKataCommand, cardsCommand, clearStaleCommand, metaCommand, statusCommand, triggerCommand]),
);
```

### Edit 13.3: `packages/db/package.json` — drop export
old_str:
```
    "./seed/types": "./src/seed/types.ts",
    "./workspace/filesystem": "./src/workspace/filesystem-workspace-store.ts"
  },
```
new_str:
```
    "./seed/types": "./src/seed/types.ts"
  },
```

### Test
```bash
pnpm typecheck && pnpm --filter @pokedojo/db test && pnpm ops --help
# Expected: typecheck clean across workspace; db tests pass; ops help shows no deck/game commands
```

### Commit
```bash
git add -A
git commit -m "chore: retire cli game entry and filesystem workspace store"
```

---

## Task 14: Deploy wiring + docs

**Files:** `package.json`, `agent-patterns/reading-data.md`, `docs/specs/workshop-firebase-local-first.md`

### Edit 14.1: Add rules deploy script to root `package.json`
old_str:
```
    "release": "bash scripts/release.sh",
```
new_str:
```
    "release": "bash scripts/release.sh",
    "deploy:rules": "firebase deploy --only firestore:rules",
```

### Edit 14.2: Append to `agent-patterns/reading-data.md`
old_str:
```
**❌ Making a script "just call Firestore directly" instead of adding it to `@pokedojo/db`.** Every consumer should be behind a service so tests can inject a fake and future backend swaps (e.g., a search service upgrade to Typesense) don't require touching every call site.
```
new_str:
```
**❌ Making a script "just call Firestore directly" instead of adding it to `@pokedojo/db`.** Every consumer should be behind a service so tests can inject a fake and future backend swaps (e.g., a search service upgrade to Typesense) don't require touching every call site.

## Exception: user Workspaces (client-written)

`workspaces/{uid}/…` (Workshop Decks, DeckVersions, Games) is the one
collection subtree NOT owned by the ingest pipeline. The web client writes
it directly via the Firebase client SDK behind the `WorkspaceStore` Effect
service (`apps/web/app/lib/firebase-workspace-store.client.ts`), isolated
per-uid by `firestore.rules`. Server code and the admin SDK must not write
user workspaces. See `docs/adr/0007-firebase-client-writes-for-workspaces.md`.
```

### Edit 14.3: Update spec status in `docs/specs/workshop-firebase-local-first.md`
old_str:
```
> **Status:** Approved (brainstorm 2026-07-31)
```
new_str:
```
> **Status:** Implemented (see .agents/plans/feat-workshop-firebase.md)
```

### Test
```bash
pnpm exec firebase deploy --only firestore:rules --project <gcp-project> --dry-run 2>/dev/null || echo "manual deploy by user after pulumi up"
```

### Commit
```bash
git add package.json agent-patterns/reading-data.md docs/specs/workshop-firebase-local-first.md
git commit -m "docs: record client-written workspace exception and rules deploy script"
```

---

## Manual steps (user, once)

1. `pulumi config set googleOauthClientId …` / `pulumi config set --secret googleOauthClientSecret …` (create the OAuth client in GCP console → Credentials if none exists), then `pulumi up`.
2. Set `VITE_FIREBASE_*` build env for Cloud Run web builds from the new Pulumi outputs (and in local `.env` for dev).
3. `pnpm deploy:rules` (first rules deploy).
4. Sign in once on prod, grab your uid, run the Task 12 migration, verify decks/games appear, then approve Task 13.
