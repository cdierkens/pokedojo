---
name: local-e2e
description: Use when running local E2E tests with Playwright and Firestore emulator before pushing changes
---

# Local E2E Testing

## When to Use
- Before pushing changes that affect UI behavior, routes, or scenario data
- After modifying `apps/web/app/routes/`, `packages/db/src/scenarios.ts`, or seed data
- When asked to "run E2E tests" or "verify the app works"

## Prerequisites
- Java 21+ installed (for Firestore emulator)
- Playwright browsers installed: `pnpm --filter web exec playwright install --with-deps chromium`
- `firebase-tools` available: `pnpm exec firebase --version`

## How to Run

```bash
# Run all E2E tests
pnpm e2e:local

# Run specific test file
pnpm e2e:local -- tests/e2e/scenario-player.spec.ts

# Run with headed browser for debugging
pnpm e2e:local -- --headed

# Run with Playwright UI (interactive)
pnpm e2e:local -- --ui
```

## What It Does
1. Starts Firestore emulator on `127.0.0.1:8080`
2. Seeds emulator with scenario data from `packages/db/src/seed/`
3. Runs Playwright tests against the dev server
4. Stops emulator on exit (via trap)

## Troubleshooting

### Port 8080 already in use
```bash
lsof -ti:8080 | xargs kill -9 2>/dev/null || true
```

### Emulator won't start
- Ensure Java 21+ is installed: `java -version`
- Check logs: `cat /tmp/firestore-emulator.log`

### Tests fail with "Failed to load scenario"
- Verify seed ran: check for "Seed complete: X created" in output
- Verify emulator is running: `curl http://127.0.0.1:8080`
- The Firestore SDK auto-detects `FIRESTORE_EMULATOR_HOST` — do NOT set `host`/`port` manually in `packages/db/src/firestore.ts`

## CI Note
E2E tests are NOT run in CI. They must pass locally before merging.
