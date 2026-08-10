# Workshop: Local-First Storage on Firebase (Auth + Firestore Client Sync)

> **Status:** Implemented (see .agents/plans/feat-workshop-firebase.md)
> **ADR:** `docs/adr/0007-firebase-client-writes-for-workspaces.md`

## Problem

Workshop data (Decks, DeckVersions, Games) lives in two disconnected local
stores: the CLI writes JSON to `~/.pokedojo/workspace`
(`packages/db/src/workspace/filesystem-workspace-store.ts`) and the web UI
writes to IndexedDB (`apps/web/app/lib/indexeddb-workspace-store.ts`). Neither
is durable, neither syncs, and game entry is stuck on the CLI. The web app has
no auth, which has blocked every durable-storage option.

## Decision Summary

- **Auth:** Firebase Auth (Identity Platform), anonymous-first with account
  linking. Providers: anonymous, Google, email link. Open sign-ups.
- **Storage:** Firestore `workspaces/{uid}/…` written directly by the Firebase
  **client** SDK with `persistentLocalCache` — offline-first writes, background
  sync, multi-tab. We own zero sync code.
- **Isolation:** Firestore security rules; a user can only touch their own
  `workspaces/{uid}` subtree. All pipeline collections remain deny-all to
  clients (ingest stays their sole writer).
- **Simplification:** the IndexedDB layer, the filesystem layer, and CLI
  deck/game entry are **deleted**. One store, one Layer, one code path.
  (Sole existing user migrates via a one-off admin-SDK script.)

## Data Model

Firestore collections (document shapes are the existing schemas from
`@pokedojo/types`, unchanged):

| Path | Schema |
|---|---|
| `workspaces/{uid}/decks/{deckId}` | `DeckSchema` |
| `workspaces/{uid}/versions/{versionId}` | `DeckVersionSchema` |
| `workspaces/{uid}/games/{gameId}` | `GameSchema` |

Notes:
- `versions` and `games` are top-level-per-user (not nested under decks) to
  mirror the flat `WorkspaceStore` interface; `deckId` fields on the docs are
  the join keys, queried with `where("deckId", "==", id)`.
- IDs remain client-generated (current `deck-…`/`version-…`/`game-…` scheme).
- No schema changes to `Deck`/`DeckVersion`/`Game`.

## Security Rules

Deployed with `firebase-tools` (already a root devDep) from a new
`firestore.rules` at repo root:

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

Pipeline collections (`cards`, `sets`, `scenarios`, …) are unaffected: web
loaders read them server-side via the admin SDK, which bypasses rules.

## Auth Flow

1. Any workshop route mounts → if `auth.currentUser` is null,
   `signInAnonymously(auth)`. Every visitor gets a real uid immediately; the
   workshop works offline from first paint.
2. A sign-in affordance (workshop header) offers Google (`signInWithPopup`
   via `linkWithPopup`) and email link (`sendSignInLinkToEmail` +
   `linkWithCredential`). Linking **preserves the uid** — no data migration on
   upgrade.
3. Sign-out returns to a fresh anonymous session (new uid, empty workspace).
4. Edge case — linking fails with `credential-already-in-use` (provider
   already bound to another account): surface a "sign in instead" path via
   `signInWithCredential`; the current anonymous workspace is abandoned. With
   effectively one user this is acceptable; revisit if sign-ups grow.
5. Stale anonymous accounts: enable Identity Platform's automatic cleanup of
   anonymous accounts older than 30 days. Orphaned `workspaces/{uid}` docs are
   accepted debris at current scale.
6. The `workshop` feature flag is **removed** (`feature-flags.server.ts`);
   auth is the gate. Workshop routes remain fully client-rendered — no SSR
   session verification in this iteration.

## Module Design

### New: `apps/web/app/lib/firebase.client.ts`
- Initializes the Firebase app with public web config (env-injected via Vite),
  `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`,
  and exports `auth` / `db` singletons. Client-only module (`.client.ts`
  suffix so it never enters the server bundle).

### New: `apps/web/app/lib/firebase-workspace-store.client.ts`
- `FirebaseWorkspaceStoreLayer: Layer.Layer<WorkspaceStore>` implementing the
  **unchanged** `WorkspaceStoreService` interface
  (`packages/logic/src/workshop/workspace-store.ts`).
- Every method resolves the current uid (fail with `WorkspaceStoreError` if
  somehow unauthenticated), wraps SDK calls in
  `Effect.tryPromise({ try, catch: (cause) => new WorkspaceStoreError({ message, cause }) })`.
- Reads decode with
  `Schema.decodeUnknownSync(XSchema, { onExcessProperty: "ignore" })(snap.data())`
  — zero type assertions, per repo policy.
- `runWorkshop` (`apps/web/app/lib/run-workshop.ts`) swaps its provided Layer
  from IndexedDB to this. Routes and `features/workshop/actions.ts` are
  untouched in shape.

### New: auth state hook/component
- `useWorkshopAuth()` — wraps `onAuthStateChanged`, performs the anonymous
  bootstrap, exposes `{ user, isAnonymous, linkWithGoogle, sendEmailLink, signOut }`.
- `WorkshopAuthBadge` component in the workshop layout: shows "Local guest
  workspace — sign in to keep it everywhere" for anonymous users, account
  email + sign-out otherwise.

### Deleted
- `apps/web/app/lib/indexeddb-workspace-store.ts` (+ test) and the
  `idb-keyval` dependency.
- `packages/db/src/workspace/filesystem-workspace-store.ts` (+ test).
- CLI workshop entry: `scripts/commands/workshop.ts`, its registration in
  `scripts/cli.ts`, and the `saving-pasted-workshop-input` flows that target
  it. (Skill doc updated/retired accordingly.)

### One-off migration (throwaway, then deleted)
- `scripts/` script using the **admin** SDK (ADC) reading
  `~/.pokedojo/workspace/**/*.json`, decoding with the type schemas, writing
  to `workspaces/{OWNER_UID}/…`. Owner uid passed as an argument after first
  sign-in. Run once, verified, removed in the same PR series.

## Infrastructure (Pulumi — no gcloud mutations)

- Enable Identity Platform API + config on the GCP project in `infra/`
  (`gcp.identityplatform.Config`): anonymous enabled, Google provider, email
  link sign-in enabled.
- Register a Firebase Web App / obtain web config (apiKey, authDomain,
  projectId, appId) and surface it to `apps/web` as `VITE_FIREBASE_*` env
  (public by design; security lives in the rules).
- Add authorized domains: `pokedojo.pro`, `localhost`.
- Rules deploy: `firebase deploy --only firestore:rules` wired into the
  release flow (manual step acceptable initially; note in `infra/README` or
  release script).

## Testing

- **Unit:** `FirebaseWorkspaceStoreLayer` against the Firestore emulator
  (`firebase-tools` emulator already used for local E2E) — CRUD round-trips,
  decode-on-read rejects malformed docs, uid scoping.
- **Rules tests:** `@firebase/rules-unit-testing` — user A cannot read/write
  user B's workspace; unauthenticated denied; pipeline collections denied.
- **E2E (Playwright + emulators):** anonymous bootstrap → create deck → paste
  game log → game appears; existing workshop smoke test repointed at the
  emulator-backed store.
- Existing `in-memory-workspace-store` stays as the pure test Layer for
  `packages/logic` consumers.

## Error Handling

- All store failures remain `WorkspaceStoreError` (message + cause) — the
  interface's error channel is unchanged.
- Auth failures surface as a distinct `WorkshopAuthError` tagged error in the
  auth hook layer; UI shows a retry affordance. Offline is **not** an error:
  the local cache absorbs writes and syncs later.

## Non-Goals

- SSR auth / session cookies (ADR 0005's cookie sessions for dojo progress
  stand; migrating dojo progress to accounts is future work).
- Account management UI beyond sign-in/sign-out/link.
- Multi-user sharing, workspace collaboration, or quotas.
- Any change to pipeline data flows.
