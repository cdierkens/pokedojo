# Code Patterns — load by task

Index of the reusable code patterns for this monorepo. **Start here when writing
or modifying code** — pick your task and read the listed files in order. These are
the "how to do it right" references; `docs/agents/` holds the domain/reference facts.

## Load by task

| You are… | Read (in order) |
|---|---|
| Writing/modifying any `.ts` (Effect pipeline) | `effect-core.md` → `effect-schema.md` → `effect-layers.md` |
| Reading data from an app path (CLI, loader, transformer) | `reading-data.md` |
| Touching user workspace data (decks, versions, games) — server loaders/actions only, no client Firestore | `client-data-access.md` |
| Adding a new ingest source | `adding-ingest-source.md` (+ `docs/agents/data-sources.md`) |
| Understanding ingest dispatch / work lifecycle | `ingest-architecture.md` |
| Building a React Router route | `react-router-routes.md` |
| Building a loader / server data fetch | `react-router-data-loading.md` |
| Building a form / action / mutation | `react-router-forms.md` |
| Wiring Effect services into a React Router loader/action | `effect-react-router-integration.md` |
| Building an XState scenario / trainer state machine | `xstate-scenarios.md` |
| Understanding the overall architecture | `architecture.md` |
| Routing a skill (which SDLC skill to invoke) | `skill-routing.md` |

## The non-negotiable gates

These are enforced, not optional — load before touching code:

1. **Any `.ts` file** → load the `effect-preflight` skill first.
2. **Production code for a slice** → `test-driven-development` (RED-GREEN-REFACTOR).
3. **Any UI (`.tsx`)** → load the `ui-engineering` skill first.

## File inventory

| File | Covers |
|---|---|
| `reading-data.md` | Every `@pokedojo/db` Effect service, when to use each, anti-patterns |
| `client-data-access.md` | Workspace data goes through server loaders/actions; browser has no Firestore access — what NOT to build |
| `effect-core.md` | `Effect.gen`, error handling, retry, composition |
| `effect-schema.md` | `@effect/schema` validation, decodeUnknown, branded types |
| `effect-layers.md` | `Context.Tag`, `Layer`, dependency injection |
| `effect-react-router-integration.md` | Running Effect in loaders/actions, error → HTTP response |
| `react-router-routes.md` | File-based routing, pathless routes, `$param` segments |
| `react-router-data-loading.md` | Loaders, `useLoaderData`, parallel fetch |
| `react-router-forms.md` | `<Form>`, actions, `useNavigation` |
| `xstate-scenarios.md` | XState patterns for the training simulator |
| `ingest-architecture.md` | Pipeline dispatch/work lifecycle |
| `adding-ingest-source.md` | Registering a new source in the pipeline |
| `architecture.md` | Monorepo boundaries, data flow |
| `skill-routing.md` | Orchestrator → local skill delegation contract |
