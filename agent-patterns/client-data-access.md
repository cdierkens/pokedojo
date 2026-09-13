# Client-Side Data Access — Workspace Migration In Progress

> **READ THIS FIRST** before touching `apps/web/app/lib/*.client.ts`, the
> Workshop Deck Builder, DeckVersions, or Games — i.e. any data owned by the
> signed-in visitor.
>
> **Direction of travel: OFF the client Firebase SDK, ONTO the server layer.**
> Workspaces currently read/write Firestore directly from the browser
> (`firebase-workspace-store.client.ts`, per
> `docs/adr/0007-firebase-client-writes-for-workspaces.md`). That pattern is
> being ripped out. **Do not copy it for new code, and do not extend it.**
> New workspace work should read through a server `loader` (Firestore via
> `@pokedojo/db`, admin SDK) exactly like every other collection in
> `reading-data.md` — mutations through an `action`. If you're adding a
> workspace feature and are unsure whether to touch the client store or wait
> for the server-side path, ask before writing more client Firestore code.

## Why this is changing

Direct client Firestore access was an explicit, ADR'd exception to the
"ingest/server is the sole writer" rule (ADR-0007), justified at the time by
needing offline-capable, cross-device sync without a server round trip. It's
being reversed — treat ADR-0007 as due for a superseding ADR once the
migration lands, not as standing guidance. The target is the same golden rule
`reading-data.md` already enforces everywhere else: **the browser never talks
to Firestore directly; it goes through the server.**

## What NOT to do

- **Don't write new `*.client.ts` files that call `firebase/firestore`
  directly.** That's the exact pattern being removed.
- **Don't extend `WorkspaceStore`'s Firebase-client adapter** with new methods
  for new features — it's scheduled for deletion, not growth.
- **Don't treat the current client-write pattern as a template** for other
  "needs offline/instant feel" features. It was a deliberate, narrow exception,
  not a reusable architecture.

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
- If a `WorkspaceStore`-shaped Effect Tag still makes sense as the interface
  once this migrates, that's fine — the Tag/interface in `packages/logic` can
  stay. What changes is the adapter: a server-side Firestore adapter (like
  `CardRepositoryLive`) instead of a browser one — `WorkspaceStoreLive(uid)`
  in `packages/db` is that adapter.
- When you touch this area, check whether the migration has already started
  (ADR-0008 supersedes 0007; the server-side adapter and identity helpers
  above already exist) before assuming the client path is still current.

## Testing

Existing client-adapter tests
(`apps/web/tests/emulator/firebase-workspace-store.test.ts`) are legacy for as
long as the client adapter exists. Don't invest in expanding client-side
Firestore test coverage — put new test effort behind the server-side path
once it exists, using the same fake-`Layer` pattern as `reading-data.md`.
