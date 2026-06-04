---
name: effect-core-patterns
description: Use when Effect core patterns including Effect<A, E, R> type, succeed, fail, sync, promise, and Effect.gen for composing effects. Use for basic Effect operations.
---

# Effect Pattern Lookup

**When to load:** When implementing unfamiliar Effect patterns or designing new architecture.

This skill provides a workflow for consulting the local Effect pattern library (304 patterns).

---

## Quick Lookup Workflow

### 1. Search for patterns by keyword

```bash
pnpm ep search "retry backoff"
pnpm ep search "layer testing"
pnpm ep search "stream batch"
```

Returns up to 10 matching pattern IDs with titles.

### 2. View code example (API — good example only)

```bash
pnpm ep show <pattern-id> --json
```

Returns: title, description, category, difficulty, tags, and one TypeScript code example.

### 3. View full pattern (local MDX — includes anti-patterns + rationale)

```bash
cat vendor/effect-patterns/content/published/patterns/<category>/<id>.mdx
```

Full content includes:
- **Guideline** — when/why to use this pattern
- **Rationale** — what problems it solves
- **Good Example** — complete TypeScript code
- **Anti-Pattern** — what to avoid (core-concepts category)
- **Strategy tables** — decision matrices
- **Best Practices** — implementation tips

### 4. Browse by category

```bash
ls vendor/effect-patterns/content/published/patterns/<category>/
```

Categories:
| Category | Use When |
|----------|----------|
| `core-concepts` | Effect.gen, map, flatMap, Option, Either, Ref, Config, Layers |
| `error-management` | Tagged errors, propagation, recovery, aggregation |
| `schema` | Validation, transforms, branded types, form validation |
| `resource-management` | Scoped resources, acquire/release, pools |
| `concurrency` | Fibers, semaphores, queues, races |
| `streams` | Stream processing, chunking, backpressure |
| `building-apis` | HTTP servers, middleware, routing |
| `building-data-pipelines` | Dead letter queues, batching, retries |
| `domain-modeling` | Tagged unions, value objects, aggregates |
| `making-http-requests` | HTTP clients, DI for fetch, error mapping |
| `observability` | Logging, tracing, metrics |
| `platform` | File system, process, terminal |
| `scheduling` | Cron, intervals, scheduling patterns |
| `testing` | Property-based, mocking services, test layers |
| `tooling-and-debugging` | LSP, debugging, dev experience |
| `getting-started` | Hello world, project setup, first effects |

---

## When to Use This vs. Project Patterns

| Situation | Use |
|-----------|-----|
| Standard route loader/action | `agent-patterns/effect-core.md` (project-specific) |
| Firestore DI wiring | `agent-patterns/effect-layers.md` (project-specific) |
| New unfamiliar Effect primitive | This skill → `ep search` → full MDX |
| Designing new service architecture | This skill → browse `resource-management` or `core-concepts` |
| Complex error handling/Cause | This skill → `error-management` category |
| Data pipeline design (ingest) | This skill → `building-data-pipelines` category |

---

## Important Notes

- **Version compatibility:** Patterns target Effect 3.19+. We're on 3.21.2. Compatible.
- **Not authoritative for this repo:** Our `agent-patterns/` docs override these when they conflict (version pinning, ESLint rules, assertion ban).
- **Anti-patterns only in core-concepts:** Advanced categories have good examples only.
- **ep-cli requires bun:** Ensure `~/.bun/bin` is in PATH.
