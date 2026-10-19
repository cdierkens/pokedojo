# Battle Log Capture — Real UI — Technical Spec

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker). This document is history; that repo's specs and ADRs are current.

**Date:** 2026-09-28 · **Status:** Approved · **Scope:** `apps/battle-log-capture` UI (Tauri frontend) + three new backend commands
**Origin:** follow-up to PR #457 (merged as `b45fade`), which shipped the capture engine with a placeholder vanilla-TS UI.

## PRD

**Problem:** The capture engine works and is live-verified, but the app that
hosts it has no real interface. The Tauri frontend
(`apps/battle-log-capture/ui`) is a standalone vanilla-TS page that only
load/saves two settings and streams raw log lines to a `<div>`. The user cannot
see a friendly capture status, browse/read captured matches, or start/stop the
engine. Worse, the UI sits outside the pnpm workspace and hand-rolls its form
controls, violating the repo's mandated primitive-first rule
(`docs/agents/ui-guidelines.md`).

**Feature:** A real, usable companion UI, built on the shared design system
(`@pokedojo/ui` + Tailwind tokens), providing:
1. A **live capture status panel** driven by the existing `capture-status` event.
2. A **captured-logs browser + raw-text viewer** over `~/.ptcgl-battle-logs`.
3. A **start/stop capture toggle** that gates the engine loop.

**Non-goals (deferred):** parsed per-match stats (winner/knockouts/prizes),
a macOS permission panel, persisting the in-memory dedupe set across restarts,
any change to the capture detection/click logic itself.

## Architecture decisions

- **Fold the Tauri UI into the pnpm workspace** and consume `@pokedojo/ui` via
  `workspace:*`, mirroring `apps/web`. `@pokedojo/ui` ships raw source
  (`main: ./src/index.ts`), so the consumer compiles its TSX and runs Tailwind
  over `packages/ui/src` — exactly the `apps/web` pattern. This reuses the single
  design-system source of truth and satisfies the "never hand-roll" rule.
- **Gate the engine with a cooperative `Arc<AtomicBool>`** checked at the top of
  the engine loop. Stopped ⇒ the loop idles and does no capture **and no focus
  activation**. A single long-lived thread is preserved, so the timing-sensitive
  capture sequence (just stabilized in #457) is untouched. We do **not** kill and
  respawn the thread.
- **Log files are identified by filename.** The store writes
  `ptcgl-<nanos>.txt`; the browser derives a friendly created-time from the
  filename (no parsing needed for this leg).

## Modules

### 1. Workspace wiring — `apps/battle-log-capture/ui`

- Add `apps/battle-log-capture/ui` to `pnpm-workspace.yaml`.
- `ui/package.json`:
  - deps: `@pokedojo/ui: workspace:*`, `@pokedojo/config: workspace:*`,
    `@tauri-apps/api`, `react`/`react-dom` (`catalog:`), `tailwindcss`
    (`catalog:`), `postcss`, `autoprefixer`.
  - devDeps: `vite` (`catalog:`), `typescript` (`catalog:`), `@vitejs/plugin-react`,
    `@types/react`, `@types/react-dom`, `lucide-react` (`catalog:` for icons if needed).
  - scripts: `dev`, `build`, `typecheck`, `lint` (mirroring `apps/web`).
- `ui/tailwind.config.ts`: spread `baseConfig` from `@pokedojo/config/tailwind.config`;
  `content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"]`;
  plugins `typography` + `reactAria` (copy `apps/web/tailwind.config.ts`).
- `ui/postcss.config.{js,cjs}`: `tailwindcss` + `autoprefixer`.
- `ui/vite.config.ts`: add `@vitejs/plugin-react`.
- `ui/src/main.tsx` (new React entry, replaces `main.ts`): `createRoot` render +
  `import "@pokedojo/ui/globals.css"` for base layer + tokens.
- `ui/index.html`: keep the shell; point the module script at `/src/main.tsx`.
  Tauri `frontendDist: ../ui/dist` is unchanged.

### 2. Backend — `apps/battle-log-capture/src-tauri`

**New commands** (registered in `src/lib.rs` `generate_handler!`):

- `list_logs() -> Vec<LogSummary>` where
  `LogSummary { fileName: String, sizeBytes: u64, createdMs: u64 }`.
  Reads the **configured** `settings.output_dir` (not a hardcoded path), lists
  `ptcgl-*.txt`, sorts newest-first (by the timestamp in the filename), derives
  `createdMs` from that timestamp. `Err(String)` on IO failure.
- `read_log(file_name: String) -> String`. Resolves `file_name` against
  `output_dir` and **must reject anything that escapes it** (path-traversal
  guard: only accept a bare filename, reject separators/`..`, and confirm the
  resolved path stays under `output_dir`). `Err(String)` on invalid/IO.
- `set_capture_running(running: bool)` — stores into a shared
  `Arc<AtomicBool>`; also emits a `capture-status` transition so the UI reflects
  the change. Returns `()`.

**Engine change** (`src/engine.rs`): accept the `Arc<AtomicBool>` running flag;
at the top of `loop { .. }`, if not running, sleep a short interval and
`continue` (no window find, no capture, no activation, no clipboard poll).

**Events**: reuse the existing `capture-status` event (`{state, message, detail, ts}`).
Extend `CaptureState`/messages to represent running/stopped for the UI. (Exact
enum placement is an implementation detail; the UI maps known state strings to
friendly labels and falls back to the raw string for unknown states.)

**Settings**: `get_settings` / `save_settings` unchanged.

### 3. Frontend — `apps/battle-log-capture/ui/src`

React components composed **only** from `@pokedojo/ui` primitives
(`Panel`, `Switch`/`Button`, `Badge`, `Callout`, `EmptyState`, `Skeleton`,
`ResultCount`, `Field`/`Input`, `CopyButton`, `Typography`). No hand-rolled
controls; semantic Tailwind tokens only; complete loading/empty/error states
per `docs/agents/ui-guidelines.md`.

- **App shell**: header (title + start/stop control) + two `Panel`s.
- **Status panel** (`StatusPanel`): subscribes to `capture-status` via
  `listen`. Maps each `CaptureState` to a friendly label + a `status-*` token
  (e.g. `Watching` → "Watching for results", `AwaitingNextMatch` → "Resting",
  `PermissionRequired` → needs-attention callout, `Idle`/stopped → "Stopped").
  Shows a prominent current-state `Badge` + a capped recent-transitions list.
- **Logs browser** (`LogsBrowser`): `list_logs` on mount (and a refresh action);
  list rows (created date, size, `CopyButton`); selecting a row calls
  `read_log` and renders the raw text in a monospace scroll box. `Skeleton` while
  loading, `EmptyState` when no logs, inline `Callout` on error.
- **Settings form**: player name + output dir via `Field`/`Input`; `Save` uses
  `Button isLoading` while `save_settings` is in flight. Replaces the
  hand-rolled form.
- **Start/stop**: a `Switch` (or primary `Button`) toggling `set_capture_running`,
  disabled + `isLoading` while the command is in flight.

### Zero-assertion policy

The repo bans `as` type assertions in TS. Frontend data from Tauri commands
crosses a boundary: decode with a runtime check (e.g. a small guard/Schema) or
type the `invoke<T>` result via a validating helper — no `as`.

## Testing

- Rust (`src-tauri`): unit tests for the new logic — `list_logs` ordering/metadata,
  `read_log` path-traversal rejection, and the running-flag gate. Extend existing
  `cargo test` suite.
- Frontend: the Tauri UI is currently untested; at minimum the workspace
  `typecheck` + `lint` + `vite build` must pass. Add component tests only if the
  repo's test setup makes it cheap (mirror `packages/ui` test approach).
- Full gate before PR: `pnpm lint && pnpm typecheck && pnpm test` (root) and
  `cargo test && cargo build` (src-tauri).

## Risks / notes

- The engine is timing-sensitive; per #457 the last round of bugs only surfaced in
  **live** testing. The start/stop gate must not perturb the running capture path —
  re-verify against a real match after the change.
- Folding `ui/` into the workspace couples the Tauri frontend build to the root
  `pnpm install`. The app is already built from this repo, so this is acceptable.
- macOS Screen Recording / Accessibility TCC quirks apply when running via
  `cargo run` (permission is attributed to the terminal). Not addressed in this
  leg (permission panel deferred) but noted so it isn't mistaken for a bug.
