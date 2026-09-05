# React Router v8 Data-Loading & Navigation Audit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the slow/stuck navigation and loading-state symptoms by aligning the web app's data loading with React Router v8 best practices — eliminate wasted loader revalidation, cache near-static data, add route-level error boundaries, and move client-side workspace data onto `clientLoader`.

**Architecture:** This is a follow-up to the v8 upgrade (PR #339). It does not change the data *sources* — server read models stay on `loader` (Firestore/Effect + filesystem MDX), and the browser-only Firebase workspace moves off `useEffect` onto `clientLoader`. It layers three framework mechanisms on top: `shouldRevalidate` (stop redundant refetches), `Cache-Control` headers (let browser/CDN serve near-static data), and route `ErrorBoundary`s (isolate failures).

**Tech Stack:** React Router v8.3.1 (framework mode, single-fetch on by default), Effect 3.21.2, `@pokedojo/db` Firestore services, Firebase client SDK (workshop), Tailwind.

**Prerequisite:** PR #339 (the v8 upgrade) must be merged first — this plan targets `loader`/`clientLoader` APIs that only exist cleanly on v8.

---

## Background: what the docs say (and what we're violating)

From the v8 data-loading docs (`start/framework/data-loading`, `how-to/client-data`):

- **`loader`** runs on the server for initial SSR *and* client navigations (via an automatic `.data` fetch). It is stripped from the client bundle — use it for anything server-only.
- **`clientLoader`** runs only in the browser. Use it for browser-only data (our Firebase workspace), or to skip the server hop / reuse cached data. Add `clientLoader.hydrate = true` + a `HydrateFallback` when it should run before first paint.
- **`shouldRevalidate`** opts a route out of re-running its loader. Single-fetch (default in v8) re-runs *reused ancestor* loaders on every GET navigation — our root loader runs on **every** navigation today.
- **`Cache-Control`** (via the `data()` helper) lets near-static loaders be served from browser/CDN cache.

Current violations found during the audit:

1. **Root loader re-runs on every navigation** (single-fetch default) — the constant "loading before transition" overhead.
2. **No `Cache-Control`** on any loader — near-static Firestore/MDX data is re-fetched every time.
3. **Workshop uses `useEffect` + `PageSpinner`** for client data — the framework-managed pending state is bypassed, which is where "stuck" comes from.
4. **Missing route `ErrorBoundary`** on the toolbelt/workshop routes that hit Firestore — a thrown `Response` bubbles to the root boundary instead of rendering inline.

---

## Phase 1 — Eliminate wasted revalidation

### Task 1: Stop the root loader re-running on every navigation

**Files:**
- Modify: `apps/web/app/root.tsx`

The root loader (`getVisibleNavItems`) reads in-memory OpenFeature flags — it never changes during a browser session. Opt out of revalidation so single-fetch doesn't refetch it on every click.

- [ ] **Step 1: Add `shouldRevalidate` to `root.tsx`**

Add this export immediately after the `loader` function (after line 113, before `meta`):

```tsx
export function shouldRevalidate() {
  return false;
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter web typecheck`
Expected: PASS (no output besides the `tsc` header).

- [ ] **Step 3: Commit**

```bash
git add apps/web/app/root.tsx
git commit -m "perf(web): stop root loader revalidating on every navigation"
```

---

## Phase 2 — Cache near-static loaders

Cache TTL conventions used throughout this phase:

| Data kind | `Cache-Control` value |
|---|---|
| Static filesystem MDX (articles, academy, home) | `public, max-age=3600, s-maxage=86400` |
| Firestore read models (glossary, newsletter) | `public, max-age=60, s-maxage=300` |

Wrap each loader's return with the `data()` helper (same pattern already used in `dojo._index.tsx`). `data()` is imported from `react-router`.

### Task 2: Cache static MDX loaders

**Files:**
- Modify: `apps/web/app/routes/_index.tsx`
- Modify: `apps/web/app/routes/articles._index.tsx`
- Modify: `apps/web/app/routes/articles.$slug.tsx`
- Modify: `apps/web/app/routes/academy._index.tsx`
- Modify: `apps/web/app/routes/academy.$guide._index.tsx`
- Modify: `apps/web/app/routes/academy.$guide.$chapter.tsx`

- [ ] **Step 1: `_index.tsx`**

Add `data` to the existing `react-router` import (line 9):

```tsx
import { data, Link, useActionData, useLoaderData, useNavigate, useNavigation } from "react-router";
```

Change the loader return (line 73):

```tsx
  return data(
    { recentArticles },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

- [ ] **Step 2: `articles._index.tsx`**

Add `data` to the import (line 6: `import { Link, useLoaderData } from "react-router";`):

```tsx
import { data, Link, useLoaderData } from "react-router";
```

Change the loader return (line 55):

```tsx
  return data(
    { articles },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

Note: the early return `return { articles: [] };` (line 36) may stay a plain object — the empty case is a cold-start edge; wrap it too if you prefer consistency.

- [ ] **Step 3: `articles.$slug.tsx`**

Add `data` to the import (line 7: `import { Link, useLoaderData } from "react-router";`):

```tsx
import { data, Link, useLoaderData } from "react-router";
```

Change the loader return (line 68):

```tsx
  return data(
    { article },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

- [ ] **Step 4: `academy._index.tsx`**

Add `data` to the import (`import { Link, useLoaderData } from "react-router";`):

```tsx
import { data, Link, useLoaderData } from "react-router";
```

Change the loader return (line 36):

```tsx
  return data(
    { guides: GUIDES },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

- [ ] **Step 5: `academy.$guide._index.tsx`**

Add `data` to the import (`import { Link, useLoaderData } from "react-router";`):

```tsx
import { data, Link, useLoaderData } from "react-router";
```

Wrap both return statements. The empty case (line 48):

```tsx
    return data(
      { chapters: [], guide: guideMeta, guideSlug: guide },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
    );
```

The populated case (line 66):

```tsx
  return data(
    { chapters, guide: guideMeta, guideSlug: guide },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

- [ ] **Step 6: `academy.$guide.$chapter.tsx`**

This loader has a local variable named `data` (line 88: `const data: ChapterData = { ... }`), which collides with the `data()` helper. Rename the local, then wrap the return.

Add `data` to the import (`import { Link, useLoaderData } from "react-router";`):

```tsx
import { data, Link, useLoaderData } from "react-router";
```

Rename the local (line 88):

```tsx
  const chapterData: ChapterData = {
```

Change the return (line 100):

```tsx
  return data(
    chapterData,
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
```

- [ ] **Step 7: Typecheck + commit**

Run: `pnpm --filter web typecheck`
Expected: PASS.

```bash
git add apps/web/app/routes/_index.tsx apps/web/app/routes/articles._index.tsx apps/web/app/routes/articles.\$slug.tsx apps/web/app/routes/academy._index.tsx apps/web/app/routes/academy.\$guide._index.tsx apps/web/app/routes/academy.\$guide.\$chapter.tsx
git commit -m "perf(web): cache static MDX route loaders"
```

### Task 3: Cache Firestore read-model loaders

**Files:**
- Modify: `apps/web/app/routes/academy.glossary.tsx`
- Modify: `apps/web/app/routes/newsletter._index.tsx`
- Modify: `apps/web/app/routes/newsletter.$editionId.tsx`

- [ ] **Step 1: `academy.glossary.tsx`**

Add `data` to the import (line 12: `import { Link, useLoaderData, useSearchParams } from "react-router";`):

```tsx
import { data, Link, useLoaderData, useSearchParams } from "react-router";
```

Change the loader return (line 76):

```tsx
  return data(
    { concepts: filteredConcepts, query },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
```

- [ ] **Step 2: `newsletter._index.tsx`**

Add `data` to the import (line 6: `import { Link, type LoaderFunctionArgs, useLoaderData } from 'react-router';`):

```tsx
import { data, Link, type LoaderFunctionArgs, useLoaderData } from 'react-router';
```

Change the loader return (line 31):

```tsx
  return data(
    { editions: visible },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
```

- [ ] **Step 3: `newsletter.$editionId.tsx`**

Add `data` to the import (`import { Link, useLoaderData } from 'react-router';`):

```tsx
import { data, Link, useLoaderData } from 'react-router';
```

Change the loader return (line 48):

```tsx
  return data(
    { edition },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
```

- [ ] **Step 4: Typecheck + commit**

Run: `pnpm --filter web typecheck`
Expected: PASS.

```bash
git add apps/web/app/routes/academy.glossary.tsx apps/web/app/routes/newsletter._index.tsx apps/web/app/routes/newsletter.\$editionId.tsx
git commit -m "perf(web): cache Firestore read-model loaders"
```

---

## Phase 3 — Route-level error boundaries

The toolbelt/workshop routes hit Firestore in `loader`/`action` but export no `ErrorBoundary`, so a thrown `Response` bubbles to the root boundary. Add the existing `RouteErrorBoundary` component.

### Task 4: Add `ErrorBoundary` to toolbelt routes

**Files:**
- Modify: `apps/web/app/routes/toolbelt.card-search.tsx`
- Modify: `apps/web/app/routes/toolbelt.deck-audit.tsx`
- Modify: `apps/web/app/routes/toolbelt.deck-check.tsx`
- Modify: `apps/web/app/routes/toolbelt._index.tsx`

- [ ] **Step 1: `toolbelt.card-search.tsx`**

Add import (near the other `~/` imports):

```tsx
import { RouteErrorBoundary } from "~/components/route-error-boundary";
```

Add export (after `meta()`, before `SOURCE_LABEL`):

```tsx
export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}
```

- [ ] **Step 2: `toolbelt.deck-audit.tsx`**

Add import:

```tsx
import { RouteErrorBoundary } from "~/components/route-error-boundary";
```

Add export (after `meta()`, before `loader` or `action`):

```tsx
export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}
```

- [ ] **Step 3: `toolbelt.deck-check.tsx`**

Add import:

```tsx
import { RouteErrorBoundary } from "~/components/route-error-boundary";
```

Add export (after `meta()`, before `resolveCardLegality`):

```tsx
export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}
```

- [ ] **Step 4: `toolbelt._index.tsx`**

Add import:

```tsx
import { RouteErrorBoundary } from "~/components/route-error-boundary";
```

Add export (after `meta()`, before `ToolbeltIndex`):

```tsx
export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}
```

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm --filter web typecheck`
Expected: PASS.

```bash
git add apps/web/app/routes/toolbelt.card-search.tsx apps/web/app/routes/toolbelt.deck-audit.tsx apps/web/app/routes/toolbelt.deck-check.tsx apps/web/app/routes/toolbelt._index.tsx
git commit -m "fix(web): add route error boundaries to toolbelt routes"
```

---

## Phase 4 — Client data via `clientLoader` (workshop)

The workshop reads browser-only Firebase data (`runWorkshop` → `WorkspaceStore`). It currently fetches in `useEffect` and renders a manual `PageSpinner`. Convert it to `clientLoader` + `HydrateFallback` so React Router owns the pending state.

### Task 5: Game review → `clientLoader`

**Files:**
- Modify: `apps/web/app/routes/toolbelt.workshop.$deckId.$gameId.tsx`

This route is fully client-side and keyed by URL params (`deckId`/`gameId`) — the cleanest `clientLoader` case. The existing `load(deckId, gameId)` function (lines 169-190) is reused unchanged.

- [ ] **Step 1: Replace the component's fetch plumbing**

Change imports (lines 9-10):

```tsx
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
```

to:

```tsx
import { useState } from "react";
import type { ClientLoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
```

- [ ] **Step 2: Add `clientLoader` + `HydrateFallback`, drop the effect**

Replace the component's `useParams`/`useEffect`/`useState` block (lines 22-49) — i.e. from `export default function GameReview()` through the `data === "loading"` / `"not-found"` guards — with:

```tsx
export async function clientLoader({ params }: ClientLoaderFunctionArgs): Promise<LoadResult | null> {
  const deckId = params.deckId ?? "";
  const gameId = params.gameId ?? "";
  return load(deckId, gameId);
}
clientLoader.hydrate = true;

export function HydrateFallback() {
  return <PageSpinner />;
}

export default function GameReview() {
  const data = useLoaderData<typeof clientLoader>();

  if (data === null) {
    return (
      <div className="container mx-auto px-6 py-12">
        <p>Game not found.</p>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  const { battleLog, deck, game, rawLog } = data;
```

Remove the now-unused `useParams` import (already handled in Step 1) and the unused `"loading"` / `"not-found"` branches.

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter web typecheck`
Expected: PASS. If `useState` is now only used by `CopyButton`, keep the `useState` import (it still is — `CopyButton` uses it).

- [ ] **Step 4: Manual smoke (optional)**

Run: `pnpm --filter web dev`, visit `/toolbelt/workshop`, open a deck, open a game. Confirm the `PageSpinner` shows during hydration and the review renders.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/routes/toolbelt.workshop.\$deckId.\$gameId.tsx
git commit -m "refactor(web): load game review via clientLoader"
```

### Task 6: Workshop index → `clientLoader` + revalidate on auth change

**Files:**
- Modify: `apps/web/app/routes/toolbelt.workshop._index.tsx`

This route's data depends on the signed-in user (`useWorkshopUid`), not the URL. Use `clientLoader` for the initial load and `useRevalidator` to reload when auth resolves/changes.

- [ ] **Step 1: Update imports**

Change (lines 5, 7, 15):

```tsx
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
```

to:

```tsx
import { useEffect, useState } from "react";
import type { ClientLoaderFunctionArgs } from "react-router";
import { Link, useNavigate, useRevalidator } from "react-router";
```

- [ ] **Step 2: Add `clientLoader` + `HydrateFallback`**

Insert before `export default function WorkshopIndex()`:

```tsx
export async function clientLoader(): Promise<readonly Deck[]> {
  return listDecksAction();
}
clientLoader.hydrate = true;

export function HydrateFallback() {
  return <PageSpinner />;
}
```

- [ ] **Step 3: Read decks from `clientLoader`, revalidate on auth change**

Replace the state/refresh plumbing (lines 28-45):

```tsx
  const [decks, setDecks] = useState<null | readonly Deck[]>(null);
  const [name, setName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const navigate = useNavigate();
  const notify = useNotify();
  const { status } = useAuth();
  // Re-read the workspace when the signed-in user changes.
  const uid = useWorkshopUid();

  const refresh = useCallback(async () => {
    const next = await listDecksAction();
    setDecks(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, uid]);
```

with:

```tsx
  const decks = useLoaderData<typeof clientLoader>();
  const [name, setName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const navigate = useNavigate();
  const notify = useNotify();
  const { status } = useAuth();
  const revalidator = useRevalidator();
  const uid = useWorkshopUid();

  // Re-read the workspace when the signed-in user changes.
  useEffect(() => {
    void revalidator.revalidate();
  }, [uid, revalidator]);
```

- [ ] **Step 4: Replace manual refresh with revalidation**

`handleCreate` (lines 47-53): drop `setName` is fine, but replace the navigation flow so a new deck is reflected on return. Keep as-is except it no longer needs `refresh`:

```tsx
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    const deck = await createDeckAction(name);
    setName("");
    void navigate(`/toolbelt/workshop/${deck.id}`);
  };
```

`handleDelete` (lines 55-59):

```tsx
  const handleDelete = async (id: string) => {
    await deleteDeckAction(id);
    notify("Deck deleted", { type: "success" });
    void revalidator.revalidate();
  };
```

`ImportExportButtons` (line 82): change `onImport={() => void refresh()}` to `onImport={() => void revalidator.revalidate()}`.

- [ ] **Step 5: Remove the `decks === null` guard**

The `decks === null ? <PageSpinner /> :` branch (lines 101-102) is now unreachable (HydrateFallback covers loading). Replace:

```tsx
      {decks.length === 0 ? (
```

i.e. delete the `decks === null ? <PageSpinner /> : ` ternary arm.

- [ ] **Step 6: Typecheck**

Run: `pnpm --filter web typecheck`
Expected: PASS. Ensure `useCallback` import is removed (Step 1) since `refresh` no longer exists.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/routes/toolbelt.workshop._index.tsx
git commit -m "refactor(web): load workshop deck list via clientLoader"
```

### Task 7 (follow-up, not blocking): Deck detail `$deckId._index`

`toolbelt.workshop.$deckId._index.tsx` mixes a server `loader` (`profiles`/`baselines`) with client `useEffect` deck loading — the "fullstack state" pattern. This is more involved (combine `serverLoader()` output with client data in a `clientLoader`, add `HydrateFallback`, and `clientLoader.hydrate = true`). Defer to a separate PR; do **not** fold into Phase 4 to keep review risk low.

---

## Phase 5 — Refresh the pattern docs

### Task 8: Correct stale data-loading guidance

**Files:**
- Modify: `AGENTS.md`
- Modify: `agent-patterns/react-router-data-loading.md`
- Modify: `docs/agents/version-baseline.md` (single-fetch note, if present)

- [ ] **Step 1: Fix AGENTS.md `### Single-Fetch` and stale bullets**

In the `## React Router v8 Best Practices` section:

- Replace `### Single-Fetch` block:

```markdown
### Single-Fetch
- Single-fetch is the default in v8 (and was since v7). Do NOT re-enable or disable it.
- `clientLoader` and `clientAction` run in the browser; use `clientLoader.hydrate = true` + `HydrateFallback` for client data.
```

- In `### Data Loading`, replace the stale `clientLoader` bullet ("v3 feature, may be incomplete in beta") with:

```markdown
- Use `clientLoader` for browser-only data (e.g. Firebase client SDK) — see `agent-patterns/react-router-data-loading.md`
```

- In `### Error Handling`, remove the `CatchBoundary` bullet (removed in v7): delete `- Export CatchBoundary for HTTP errors (4xx, 5xx)`.

- In `### Forms & Mutations`, replace `- Return json() or redirect()` with `- Return the data object directly, or use the data() helper to attach headers`.

- In `### What to Avoid`, update `- Don't use json() helper — return raw objects (v7 deprecated it)` to `- Don't use the json() helper — use data()`.

- [ ] **Step 2: Refresh `agent-patterns/react-router-data-loading.md`**

Add a "Choosing loader vs clientLoader" section and correct the single-fetch note. Specifically:

- Add at the top after the note:

```markdown
## Loader vs clientLoader

- **`loader`** — server-only data (Firestore via `@pokedojo/db`, filesystem MDX). Stripped from the client bundle.
- **`clientLoader`** — browser-only data (Firebase client SDK / `runWorkshop`). Add `clientLoader.hydrate = true` + `HydrateFallback` for pre-paint loading.
- **`shouldRevalidate`** — return `false` to keep a route's data across navigations (e.g. root loader). Single-fetch re-runs reused ancestor loaders by default, so add this to any loader whose data can't change mid-session.
- **`Cache-Control`** — wrap near-static loader returns with `data(payload, { headers: { "Cache-Control": "..." } })`.
```

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md agent-patterns/react-router-data-loading.md
git commit -m "docs(web): correct data-loading guidance for React Router v8"
```

---

## Self-Review Notes

- **Spec coverage:** Root revalidation (Task 1), caching (Tasks 2-3), error boundaries (Task 4), client data (Tasks 5-6), docs (Task 8) — all four audit findings addressed. Task 7 is explicitly deferred.
- **Dojo/gyms intentionally NOT cached:** `dojo.*` loaders return per-session progress (`Set-Cookie` + `sessionId`), and `gyms.$gymSlug.$scenarioSlug` may carry completion state — caching them would leak/cross-user data. Left alone.
- **`shouldRevalidate` risk:** root `shouldRevalidate: () => false` is safe because feature flags are in-memory and static per-deploy. If flags ever become per-user, this must be revisited.

## Execution Handoff

Plan complete. See the writing-plans skill for execution options (subagent-driven vs inline).
