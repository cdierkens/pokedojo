# Fix Ingest Stuck Runs — Implementation Plan

## Task 1: Fixing queue routing map in cloud-dispatcher

**Files:** `apps/ingest/src/services/cloud-dispatcher.ts`

### Edit 1.1: Replace queue mapping with correct source names and remove fallback

**File:** `apps/ingest/src/services/cloud-dispatcher.ts`

old_str:
```
/**
 * Maps a source name to the upstream-website queue that should handle its work.
 * Grouped by the actual website being hit (rate limit boundary).
 */
const SOURCE_TO_QUEUE_KEY: Record<string, string> = {
  "limitless-decklists": "QUEUE_LIMITLESS",
  "limitless-meta": "QUEUE_LIMITLESS",
  "limitless-tournaments": "QUEUE_LIMITLESS",
  "pokebeach-articles": "QUEUE_POKEBEACH",
  "pokemon-com-news": "QUEUE_BROWSER",
  "pokemon-com-rules": "QUEUE_BROWSER",
  "reddit-posts": "QUEUE_REDDIT",
  "tcgdex-cards": "QUEUE_TCGDEX",
  "tcgdex-sets": "QUEUE_TCGDEX",
  "twitter-pokemon": "QUEUE_BROWSER",
  "youtube-community": "QUEUE_YOUTUBE",
  "youtube-vods": "QUEUE_YOUTUBE",
};
```

new_str:
```
/**
 * Maps a source name to the upstream-website queue that should handle its work.
 * Grouped by the actual website being hit (rate limit boundary).
 *
 * IMPORTANT: Every registered source MUST have an entry here.
 * Unknown sources fail loudly at dispatch time — no silent fallback.
 */
const SOURCE_TO_QUEUE_KEY: Record<string, string> = {
  "limitless-decklists": "QUEUE_LIMITLESS",
  "limitless-meta": "QUEUE_LIMITLESS",
  "limitless-tournaments": "QUEUE_LIMITLESS",
  "pokebeach-articles": "QUEUE_POKEBEACH",
  "pokemon-news": "QUEUE_BROWSER",
  "pokemon-rules": "QUEUE_BROWSER",
  "pokemoncard-articles": "QUEUE_BROWSER",
  "reddit-posts": "QUEUE_REDDIT",
  tcgdex: "QUEUE_TCGDEX",
  "tcgplayer-articles": "QUEUE_BROWSER",
  twitter: "QUEUE_BROWSER",
  "youtube-community": "QUEUE_YOUTUBE",
  "youtube-vods": "QUEUE_YOUTUBE",
};
```

### Edit 1.2: Remove silent fallback — unmapped sources fail loudly

**File:** `apps/ingest/src/services/cloud-dispatcher.ts`

old_str:
```
        const queueKey = SOURCE_TO_QUEUE_KEY[source] ?? "QUEUE_BROWSER";
        const queuePath = args.queuePaths[queueKey];
        if (!queuePath) {
          return yield* Effect.fail(
            new EnqueueError({
              cause: new Error(`No queue configured for source "${source}" (key: ${queueKey})`),
              message: `No queue path for ${queueKey}`,
              taskId: source,
            })
          );
        }
```

new_str:
```
        const queueKey = SOURCE_TO_QUEUE_KEY[source];
        if (!queueKey) {
          return yield* Effect.fail(
            new EnqueueError({
              cause: new Error(`Source "${source}" has no queue mapping in SOURCE_TO_QUEUE_KEY`),
              message: `No queue mapping for source "${source}"`,
              taskId: source,
            })
          );
        }
        const queuePath = args.queuePaths[queueKey];
        if (!queuePath) {
          return yield* Effect.fail(
            new EnqueueError({
              cause: new Error(`No queue configured for source "${source}" (key: ${queueKey})`),
              message: `No queue path for ${queueKey}`,
              taskId: source,
            })
          );
        }
```

### Test: Verify typecheck passes

```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no errors
```

### Commit

```bash
git commit -m "fix(ingest): correct queue routing map for all registered sources

Replace stale source names (tcgdex-cards, pokemon-com-news, etc.) with
actual registered names. Remove silent QUEUE_BROWSER fallback so unmapped
sources fail loudly at dispatch time.

This was the primary cause of tcgdex flooding the shared browser queue
and blocking pokemoncard-articles, tcgplayer-articles, and twitter."
```

---

## Task 2: Parallelizing Cloud Tasks enqueueing

**Files:** `apps/ingest/src/services/cloud-dispatcher.ts`

### Edit 2.1: Replace serial for-loop with Effect.all at concurrency 100

**File:** `apps/ingest/src/services/cloud-dispatcher.ts`

old_str:
```
        const client = new CloudTasksClient();
        const errors: string[] = [];
        let dispatched = 0;
        let failed = 0;

        // Enqueue each unit as a separate Cloud Task
        for (const unit of units) {
          const result = yield* Effect.tryPromise({
            catch: (cause) =>
              new EnqueueError({
                cause,
                message: `Failed to enqueue ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
                taskId: unit.id,
              }),
            try: () =>
              client.createTask({
                parent: queuePath,
                task: {
                  httpRequest: {
                    body: Buffer.from(
                      JSON.stringify({ runId, source, unit })
                    ).toString("base64"),
                    headers: { "Content-Type": "application/json" },
                    httpMethod: "POST",
                    oidcToken: {
                      audience: args.serviceUrl,
                      serviceAccountEmail: args.serviceAccountEmail,
                    },
                    url: `${args.serviceUrl}/work`,
                  },
                },
              }),
          }).pipe(Effect.either);

          if (result._tag === "Right") {
            dispatched++;
          } else {
            failed++;
            errors.push(result.left.message);
          }
        }

        yield* Effect.log(
          `[${source}] Cloud dispatch complete: ${dispatched} enqueued, ${failed} failed (queue: ${queueKey})`
        );

        return { dispatched, errors, failed } satisfies DispatchResult;
```

new_str:
```
        const client = new CloudTasksClient();

        const enqueueUnit = (unit: WorkUnit) =>
          Effect.tryPromise({
            catch: (cause) =>
              new EnqueueError({
                cause,
                message: `Failed to enqueue ${unit.id}: ${cause instanceof Error ? cause.message : String(cause)}`,
                taskId: unit.id,
              }),
            try: () =>
              client.createTask({
                parent: queuePath,
                task: {
                  httpRequest: {
                    body: Buffer.from(
                      JSON.stringify({ runId, source, unit })
                    ).toString("base64"),
                    headers: { "Content-Type": "application/json" },
                    httpMethod: "POST",
                    oidcToken: {
                      audience: args.serviceUrl,
                      serviceAccountEmail: args.serviceAccountEmail,
                    },
                    url: `${args.serviceUrl}/work`,
                  },
                },
              }),
          }).pipe(Effect.either);

        const results = yield* Effect.all(
          units.map(enqueueUnit),
          { concurrency: 100 },
        );

        const errors: string[] = [];
        let dispatched = 0;
        let failed = 0;
        for (const result of results) {
          if (result._tag === "Right") {
            dispatched++;
          } else {
            failed++;
            errors.push(result.left.message);
          }
        }

        yield* Effect.log(
          `[${source}] Cloud dispatch complete: ${dispatched} enqueued, ${failed} failed (queue: ${queueKey})`
        );

        return { dispatched, errors, failed } satisfies DispatchResult;
```

### Test: Verify typecheck passes

```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no errors
```

### Commit

```bash
git commit -m "perf(ingest): parallelize Cloud Tasks enqueueing with concurrency 100

Replace serial for-loop with Effect.all at bounded concurrency.
Dispatching 20k units now takes ~20s instead of potentially timing out
the 300s Cloud Run request."
```

---

## Task 3: Sweeping stale pending units

**Files:** `packages/ingest-framework/src/stale-unit-sweeper.ts`

### Edit 3.1: Add pending unit threshold constant

**File:** `packages/ingest-framework/src/stale-unit-sweeper.ts`

old_str:
```
/**
 * Only sweep runs that have been inactive for this long.
 * Prevents sweeping runs that are actively processing units.
 */
const RUN_INACTIVITY_THRESHOLD_MS = 15 * 60 * 1000;
```

new_str:
```
/**
 * Only sweep runs that have been inactive for this long.
 * Prevents sweeping runs that are actively processing units.
 */
const RUN_INACTIVITY_THRESHOLD_MS = 15 * 60 * 1000;

/**
 * Pending units older than this are considered abandoned by Cloud Tasks.
 * (Cloud Tasks should pick up within seconds; 30 min means it was silently dropped)
 */
const STALE_PENDING_THRESHOLD_MS = 30 * 60 * 1000;
```

### Edit 3.2: Extend sweep to also handle stale pending units

**File:** `packages/ingest-framework/src/stale-unit-sweeper.ts`

old_str:
```
                  // 2. Find stale processing units
                  const unitsCol = client.db
                    .collection(INGEST_RUNS_COLLECTION)
                    .doc(runDoc.id)
                    .collection(UNITS_SUBCOLLECTION);

                  const staleUnits = await unitsCol
                    .where("status", "==", "processing")
                    .get();

                  if (staleUnits.empty) {
                    // No stale units — check if run is actually complete already
                    const processed = Number(runData.itemsProcessed ?? 0);
                    const failed = Number(runData.itemsFailed ?? 0);
                    const total = Number(runData.totalDispatched ?? 0);

                    if (total > 0 && (processed + failed) >= total) {
                      completedRunIds.push(runDoc.id);
                      runs.push({ completed: true, runId: runDoc.id, source, staleUnitsSwept: 0 });
                    }
                    continue;
                  }

                  // Filter to units that are genuinely stale (past threshold)
                  const genuinelyStale = staleUnits.docs.filter((unitDoc: { data(): Record<string, unknown>; ref: unknown }) => {
                    const unitData = unitDoc.data();
                    const updatedAt = unitData.updatedAt
                      ? toDate(unitData.updatedAt)
                      : new Date(0);
                    return now - updatedAt.getTime() >= STALE_UNIT_THRESHOLD_MS;
                  });

                  if (genuinelyStale.length === 0) continue;

                  // 3. Batch update stale units to "failed"
                  const BATCH_LIMIT = 500;
                  for (let i = 0; i < genuinelyStale.length; i += BATCH_LIMIT) {
                    const chunk = genuinelyStale.slice(i, i + BATCH_LIMIT);
                    const batch = client.db.batch();
                    for (const unitDoc of chunk) {
                      batch.update(unitDoc.ref, {
                        error: "Cloud Tasks retries exhausted — swept by stale unit sweeper",
                        status: "failed",
                        updatedAt: new Date(),
                      });
                    }
                    await batch.commit();
                  }
```

new_str:
```
                  // 2. Find stale processing units AND abandoned pending units
                  const unitsCol = client.db
                    .collection(INGEST_RUNS_COLLECTION)
                    .doc(runDoc.id)
                    .collection(UNITS_SUBCOLLECTION);

                  const [processingSnapshot, pendingSnapshot] = await Promise.all([
                    unitsCol.where("status", "==", "processing").get(),
                    unitsCol.where("status", "==", "pending").get(),
                  ]);

                  // Filter processing units past stale threshold
                  const staleProcessing = processingSnapshot.docs.filter((unitDoc: { data(): Record<string, unknown>; ref: unknown }) => {
                    const unitData = unitDoc.data();
                    const updatedAt = unitData.updatedAt
                      ? toDate(unitData.updatedAt)
                      : new Date(0);
                    return now - updatedAt.getTime() >= STALE_UNIT_THRESHOLD_MS;
                  });

                  // Filter pending units past abandoned threshold
                  const stalePending = pendingSnapshot.docs.filter((unitDoc: { data(): Record<string, unknown>; ref: unknown }) => {
                    const unitData = unitDoc.data();
                    const updatedAt = unitData.updatedAt
                      ? toDate(unitData.updatedAt)
                      : new Date(0);
                    return now - updatedAt.getTime() >= STALE_PENDING_THRESHOLD_MS;
                  });

                  const genuinelyStale = [...staleProcessing, ...stalePending];

                  if (genuinelyStale.length === 0) {
                    // No stale units — check if run is actually complete already
                    const processed = Number(runData.itemsProcessed ?? 0);
                    const failed = Number(runData.itemsFailed ?? 0);
                    const total = Number(runData.totalDispatched ?? 0);

                    if (total > 0 && (processed + failed) >= total) {
                      completedRunIds.push(runDoc.id);
                      runs.push({ completed: true, runId: runDoc.id, source, staleUnitsSwept: 0 });
                    }
                    continue;
                  }

                  // 3. Batch update stale units to "failed"
                  const BATCH_LIMIT = 500;
                  for (let i = 0; i < genuinelyStale.length; i += BATCH_LIMIT) {
                    const chunk = genuinelyStale.slice(i, i + BATCH_LIMIT);
                    const batch = client.db.batch();
                    for (const unitDoc of chunk) {
                      const wasPending = (unitDoc.data() as Record<string, unknown>).status === "pending";
                      batch.update(unitDoc.ref, {
                        error: wasPending
                          ? "Abandoned by Cloud Tasks — swept by stale unit sweeper"
                          : "Cloud Tasks retries exhausted — swept by stale unit sweeper",
                        status: "failed",
                        updatedAt: new Date(),
                      });
                    }
                    await batch.commit();
                  }
```

### Test: Verify typecheck passes

```bash
pnpm --filter @pokedojo/ingest-framework typecheck
# Expected: no errors
```

### Commit

```bash
git commit -m "fix(ingest-framework): sweep stale pending units abandoned by Cloud Tasks

Extend the stale unit sweeper to also fail pending units older than 30
minutes on inactive runs. Previously only processing units were swept,
leaving abandoned pending units stuck forever — preventing run completion
and blocking future dispatches via the mutex."
```

---

## Task 4: Wrapping browser in Effect.acquireRelease

**Files:** `apps/ingest/src/browser-scrape.ts`

### Edit 4.1: Replace extractPageContent with acquireRelease pattern

**File:** `apps/ingest/src/browser-scrape.ts`

old_str:
```
/**
 * Launch stealth browser, inject cookies, navigate, extract content.
 */
function extractPageContent(
  url: string,
  site: string,
  contextPath: string,
  options?: ScrapeOptions,
): Effect.Effect<{ html: string; statusCode: number }, NavigationError | StaleContextError> {
  return Effect.tryPromise({
    catch: (err) => new NavigationError(url, err),
    try: async () => {
      const browser = await chromium.launch({
        args: [
          "--disable-blink-features=AutomationControlled",
          "--window-size=1280,800",
        ],
        channel: "chrome",
        headless: true,
      });

      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
        viewport: { height: 800, width: 1280 },
      });

      // Inject saved cookies (ignore errors — proceed without cookies if unavailable)
      const cookieData = await readFile(contextPath, "utf-8").catch(() => null);
      if (cookieData) {
        const ctx = JSON.parse(cookieData);
        if (ctx.cookies?.length) {
          await context.addCookies(ctx.cookies);
        }
      }

      const page = await context.newPage();
      await page.goto(url, { timeout: 30000, waitUntil: "domcontentloaded" });

      if (options?.waitForSelector) {
        // Wait for expected content to appear (proves CF challenge resolved)
        await page.waitForSelector(options.waitForSelector, { timeout: 30000 });
        // Short settle after element appears
        await page.waitForTimeout(HYDRATION_WAIT_MS);
      } else {
        // Default: fixed wait for page to render and pass any JS challenges
        await page.waitForTimeout(PAGE_LOAD_WAIT_MS);
        await page.waitForLoadState("networkidle").catch(() => {});
      }

      // Scroll to trigger lazy loading
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(HYDRATION_WAIT_MS);

      const html = await page.content();

      // Save fresh cookies
      const state = await context.storageState();
      await writeFile(getContextPath(site), JSON.stringify(state, null, 2));

      await browser.close();
      return { html, statusCode: 200 };
    },
  }).pipe(
    Effect.flatMap(({ html, statusCode }) => {
      // Detect Imperva block (small HTML with challenge script only)
      if (html.length < 2000 && html.includes("_Incapsula_Resource")) {
        return Effect.fail(new StaleContextError(site, 403));
      }
      return Effect.succeed({ html, statusCode });
    }),
  );
}
```

new_str:
```
/**
 * Launch stealth browser, inject cookies, navigate, extract content.
 * Uses Effect.acquireRelease to guarantee browser cleanup on all exit paths.
 */
function extractPageContent(
  url: string,
  site: string,
  contextPath: string,
  options?: ScrapeOptions,
): Effect.Effect<{ html: string; statusCode: number }, BrowserLaunchError | NavigationError | StaleContextError> {
  const acquire = Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: () =>
      chromium.launch({
        args: [
          "--disable-blink-features=AutomationControlled",
          "--window-size=1280,800",
        ],
        channel: "chrome",
        headless: true,
      }),
  });

  const release = (browser: Awaited<ReturnType<typeof chromium.launch>>) =>
    Effect.promise(() => browser.close().catch(() => {}));

  return Effect.acquireUseRelease(
    acquire,
    (browser) =>
      Effect.gen(function* () {
        const { context, page } = yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            const ctx = await browser.newContext({
              userAgent:
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
              viewport: { height: 800, width: 1280 },
            });

            // Inject saved cookies (ignore errors — proceed without cookies if unavailable)
            const cookieData = await readFile(contextPath, "utf-8").catch(() => null);
            if (cookieData) {
              const parsed = JSON.parse(cookieData);
              if (parsed.cookies?.length) {
                await ctx.addCookies(parsed.cookies);
              }
            }

            const p = await ctx.newPage();
            return { context: ctx, page: p };
          },
        });

        yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            await page.goto(url, { timeout: 30000, waitUntil: "domcontentloaded" });

            if (options?.waitForSelector) {
              await page.waitForSelector(options.waitForSelector, { timeout: 30000 });
              await page.waitForTimeout(HYDRATION_WAIT_MS);
            } else {
              await page.waitForTimeout(PAGE_LOAD_WAIT_MS);
              await page.waitForLoadState("networkidle").catch(() => {});
            }

            // Scroll to trigger lazy loading
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await page.waitForTimeout(HYDRATION_WAIT_MS);
          },
        });

        const html = yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            const content = await page.content();

            // Save fresh cookies
            const state = await context.storageState();
            await writeFile(getContextPath(site), JSON.stringify(state, null, 2));

            return content;
          },
        });

        // Detect Imperva block (small HTML with challenge script only)
        if (html.length < 2000 && html.includes("_Incapsula_Resource")) {
          return yield* Effect.fail(new StaleContextError(site, 403));
        }

        return { html, statusCode: 200 };
      }),
    release,
  );
}
```

### Edit 4.2: Update scrapeUrl error type to include BrowserLaunchError (already present)

No change needed — `scrapeUrl` already declares `BrowserLaunchError` in its return type.

### Test: Verify typecheck passes

```bash
pnpm --filter @pokedojo/ingest typecheck
# Expected: no errors
```

### Commit

```bash
git commit -m "fix(ingest): guarantee browser cleanup with Effect.acquireRelease

Wrap Chromium lifecycle in Effect.acquireRelease so the browser is
closed on all exit paths (success, error, fiber interrupt). Previously
a navigation error or timeout would leak the browser process, causing
memory pressure and eventual Cloud Run crashes."
```
