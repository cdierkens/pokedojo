### Engineering Standards

- **SDLC is Mandatory:** Never jump straight to code. Every feature must follow the **PRD -> Spec -> Implementation** cycle.
- **Spec First:** Before writing any implementation code, you must produce a Technical Spec that defines the module interfaces and types.
- **Effect-TS is Mandatory:** All side-effects (API calls, DB writes, File system), complex state transitions, and asynchronous logic MUST use **Effect-TS**.
    - Use `Effect.gen` for pipelines.
    - Use `@effect/schema` for all data validation (replaces Zod).
    - Use `@effect/platform` for HTTP and FileSystem operations.
- **Explicit Error Handling:** No blanket `try/catch`. Every failure must be an explicit member of the `Effect<A, E, R>` type.
- **Dependency Injection:** Use Effect `Layers` and `Tags` to inject dependencies (like DB clients or API keys).
- **Pure Logic:** Keep `packages/logic` free of side effects. All data-fetching must be handled at the application layer (`apps/ingest`) using Effect.


