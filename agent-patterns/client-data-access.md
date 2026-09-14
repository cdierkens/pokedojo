# Client-Side Data Access — Workspaces Go Through the Server

> **READ THIS FIRST** before touching `apps/web/app/lib/*.client.ts`, the
> Workshop Deck Builder, DeckVersions, or Games — i.e. any data owned by the
> signed-in visitor.
>
> **The browser never talks to Firestore.** Workspace data
> (`workspaces/{uid}/…`) is read in server `loader`s and written in server
> `action`s via `@pokedojo/db` (Admin SDK), exactly like every other
> collection in `reading-data.md`. `firestore.rules` denies *all* client
> access — a client `firebase/firestore` call can't work even if you write
> one. The only Firebase client SDK in the browser is **Auth**
> (`~/lib/firebase.client.ts`: sign-in, linking, sign-out, the ID-token →
> session-cookie exchange).

## Background

Direct client Firestore access was an explicit, ADR'd exception to the
"ingest/server is the sole writer" rule (ADR-0007), justified by offline-first
editing. ADR-0008 reversed it: identity is verified server-side from the
httpOnly `pokedojo-auth` cookie, reads and writes are server-authoritative,
and the client adapter, its Layer, the persistent local cache and the
permissive rules were deleted (#401–#404). Offline editing was dropped
deliberately; see ADR-0008 for the trade-off.

## What NOT to do

- **Don't add `firebase/firestore` imports to `apps/web`.** There is no
  client adapter to extend, and the rules reject every client read/write.
- **Don't open `firestore.rules` back up** for a "needs instant feel" feature.
  Perceived latency is handled with `useFetcher` optimistic UI, not client
  writes.
- **Don't read a uid from the client** (form field, header, `auth.currentUser`
  sent to the server). The server verifies it from the session cookie.

## Deploying `firestore.rules`

Rules deploy with the rest of the infrastructure: `infra/auth.ts` reads the
repo-root `firestore.rules` into a `gcp.firebaserules.Ruleset` and points the
`cloud.firestore` release at it, so a merge to `main` publishes them via
`pulumi up`. Never `firebase deploy --only firestore:rules` by hand.

## What TO do

- **Workspace reads** go through a server `loader`. Write the read as an
  Effect program against the `WorkspaceStore` Tag (see
  `apps/web/app/features/workshop/loaders.ts`, tested with
  `InMemoryWorkspaceStoreLayer`) and run it with `loadWorkspace(request,
  program, { guest, spanName })` from `~/lib/workshop.server`. It resolves the
  verified uid, provides `WorkspaceStoreLive(uid)`, and returns `{ data,
  sessionUid }` — `guest` with `sessionUid: null` when the request carries no
  valid session, never another user's data.
- **Pages loaded before the session cookie existed** (first visit, sign-in,
  sign-out) must revalidate once it lands: call
  `useWorkspaceSession(sessionUid)` in the route component and wrap the
  workspace content in `WorkspaceGate` with the status it returns
  (`connecting` / `failed` / `ready`) so the page never shows a false empty or
  not-found state. It listens to the `session-signal` that `syncSessionCookie`
  fires on success or failure — not `onIdTokenChanged`, which fires before the
  cookie is set.
- **Auth outage ≠ guest.** `loadWorkspace` uses `getVerifiedIdentityStrict`:
  absent/expired/invalid cookies are "no session", but an unavailable verifier
  fails the loader (503) rather than serving an empty workspace.
- **Workspace writes** go through a server `action`, never a client
  `setDoc`/`deleteDoc` call. Write the mutation as an Effect program against
  the `WorkspaceStore` Tag (see `apps/web/app/features/workshop/mutations.ts`,
  tested with `InMemoryWorkspaceStoreLayer`; ids and timestamps are minted
  there, never taken from the client). In the route `action`, **first** call
  `authorizeMutation(request)` from `~/lib/workshop.server` — before
  `request.formData()` — it refuses cross-site requests (403), oversized
  bodies (`MAX_MUTATION_BODY_BYTES`, 413) and missing sessions (401) without
  touching the body, and returns the verified uid. Then decode the form with
  `decodeForm(formData, Schema)` — one `Schema.Struct` per `intent`, in a
  `Schema.Union` — and run the program with `runMutation(uid, program, {
  onError, spanName })`, which provides `WorkspaceStoreLive(uid)` and returns
  an `ActionResult`: `{ ok: true, value }` or `{ ok: false, reason, error,
  status }`. `onError` maps the program's *expected* failures
  (`WorkshopNotFoundError`, a bad battle log, a malformed backup) to inline
  failures; return `undefined` for anything else and it propagates to the
  `ErrorBoundary`. Return `respond(result)` so the HTTP status matches, or a
  `redirect(...)` on success when the flow moves pages. Programs that act on a
  game take the page's `deckId` too and check the game belongs to that deck's
  lineage (`requireLineageGame`) — the store is uid-scoped, not deck-scoped.
  Route actions are unit-tested end to end in
  `features/workshop/route-actions.test.ts` by mocking `WorkspaceStoreLive`
  and `IdentityVerifierLive`.
- **Every mutation uses `useFetcher` with optimistic UI.** Render the
  in-flight state from `fetcher.formData` / `fetcher.state` immediately (hide
  a row whose delete is pending, show the value being confirmed, `Button
  isLoading`), let revalidation reconcile, and show `fetcher.data.error` in
  an inline `Callout` on failure — the optimistic state disappears with the
  submission, so rollback is automatic. Pass the intent as the submit
  button's `name="intent" value="…"` or in `fetcher.submit({ intent, … })`;
  no hidden inputs.
- **Gate mutations on the session.** Forms are `disabled` until
  `useWorkspaceSession` returns `ready`, so a first-visit page never posts
  before the cookie exists. If it still happens, the action returns
  `reason: "unauthenticated"` inline rather than throwing a 401 page.
- **Export** is a resource route (`toolbelt.workshop.export[.]json.ts`)
  returning a `Content-Disposition: attachment` response; the browser reads
  nothing from Firestore for it.
- **Identity in loaders/actions** comes from `~/lib/auth/identity.server`:
  `getVerifiedUid(request)` (uid or `null`) or `requireVerifiedUid(request)`
  (uid or thrown 401); workshop routes get this for free via
  `loadWorkspace`/`authorizeMutation`. The uid is verified from the httpOnly `pokedojo-auth`
  cookie via the Admin SDK — never read a uid from form data or headers. Feed
  it to `WorkspaceStoreLive(uid)` from `@pokedojo/db` to get the server-side
  workspace adapter. Anonymous Firebase users have a verified uid too.
- The `WorkspaceStore` Tag/interface lives in `packages/logic`; the only
  adapter is the server-side `WorkspaceStoreLive(uid)` in `packages/db`
  (like `CardRepositoryLive`). Tests use `InMemoryWorkspaceStoreLayer`.

## Testing

- Loader/mutation programs: unit-test against `InMemoryWorkspaceStoreLayer`
  (`features/workshop/loaders.test.ts`, `mutations.test.ts`).
- Route actions end to end: `features/workshop/route-actions.test.ts`.
- Rules: `tests/emulator/firestore-rules.test.ts` asserts every client
  read/write is denied, including a user's own workspace. Run with
  `pnpm test:emulator`.
- Browser flow: `tests/e2e/workshop.spec.ts` against the emulators.
