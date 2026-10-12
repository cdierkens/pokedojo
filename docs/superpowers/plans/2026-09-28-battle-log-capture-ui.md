# Battle Log Capture — Real UI — Implementation Plan

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the battle-log-capture placeholder frontend with a real React UI on `@pokedojo/ui` (live status panel, captured-logs browser/viewer, start/stop), plus three new Tauri backend commands and an engine start/stop gate.

**Architecture:** Fold `apps/battle-log-capture/ui` into the pnpm workspace and consume `@pokedojo/ui` via `workspace:*` (mirroring `apps/web`). Add pure-Rust log-listing/reading with a path-traversal guard, and gate the engine loop with a shared `Arc<AtomicBool>`. The React UI is composed only of design-system primitives; command/event data is read via typed `invoke<T>` (no `as` assertions, per the zero-assertion policy).

**Tech Stack:** React 19, TypeScript, Vite, Tailwind 3 (`@pokedojo/config` baseConfig), `@pokedojo/ui`, `@tauri-apps/api` v2, Tauri v2 (Rust), vitest, cargo test.

**Spec:** `docs/specs/2026-09-28-battle-log-capture-ui.md`

---

## File Structure

**Backend (Rust, `apps/battle-log-capture/src-tauri/src/`)**
- `logs.rs` — **new.** Pure log-listing/reading + path guard. Single responsibility: turn a directory + filename into `LogSummary` / file text. All unit-tested here.
- `commands.rs` — **modify.** Add `list_logs`, `read_log`, `get_capture_running`, `set_capture_running` (thin Tauri wrappers over `logs.rs` + the running flag).
- `engine.rs` — **modify.** `run(app, running: Arc<AtomicBool>)`; top-of-loop gate that idles + emits Stopped/Running transitions.
- `events.rs` — **modify.** Add `CaptureStatus::custom(state, message, detail)` for non-state-machine status emits.
- `lib.rs` — **modify.** Create/manage the `Arc<AtomicBool>`, pass to engine, register new commands.

**Frontend (`apps/battle-log-capture/ui/`)**
- `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html` — **modify** (workspace + React + JSX wiring).
- `tailwind.config.ts`, `postcss.config.js` — **create.**
- `package-lock.json` — **delete** (superseded by the pnpm workspace).
- `src/main.ts` — **delete** (replaced by `main.tsx`).
- `src/main.tsx` — **create.** React entry.
- `src/App.tsx` — **create.** Shell + start/stop (stubbed in Task 1, filled in Tasks 6–8).
- `src/lib/tauri.ts` — **create.** Typed command wrappers + event types.
- `src/lib/capture-status.ts` — **create.** Pure state→label/tone map (unit-tested).
- `src/components/StatusPanel.tsx` — **create.**
- `src/components/LogsBrowser.tsx` — **create.**
- `src/components/SettingsForm.tsx` — **create.**

---

### Task 1: Wire `ui/` into the pnpm workspace + React + Tailwind

**Files:**
- Modify: `pnpm-workspace.yaml`
- Modify: `apps/battle-log-capture/ui/package.json`
- Modify: `apps/battle-log-capture/ui/vite.config.ts`
- Modify: `apps/battle-log-capture/ui/index.html`
- Create: `apps/battle-log-capture/ui/tailwind.config.ts`
- Create: `apps/battle-log-capture/ui/postcss.config.js`
- Delete: `apps/battle-log-capture/ui/package-lock.json`, `apps/battle-log-capture/ui/src/main.ts`
- Create: `apps/battle-log-capture/ui/src/main.tsx`

- [ ] **Step 1: Add `ui/` to the workspace**

Edit `pnpm-workspace.yaml`, add under `packages:`:
```yaml
  - 'apps/battle-log-capture/ui'
```

- [ ] **Step 2: Rewrite `ui/package.json`**

Replace the file with:
```json
{
  "name": "battle-log-capture-ui",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "test": "vitest run"
  },
  "dependencies": {
    "@pokedojo/config": "workspace:*",
    "@pokedojo/ui": "workspace:*",
    "@tauri-apps/api": "^2",
    "react": "catalog:",
    "react-dom": "catalog:"
  },
  "devDependencies": {
    "@pokedojo/config": "workspace:*",
    "@types/react": "catalog:",
    "@types/react-dom": "catalog:",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "catalog:",
    "typescript": "catalog:",
    "vite": "catalog:",
    "vitest": "catalog:"
  }
}
```
(`@pokedojo/config` is a devDep for the tailwind config import; listed in deps too so workspace linking is unambiguous.)

- [ ] **Step 3: Tailwind + PostCSS config**

Create `apps/battle-log-capture/ui/tailwind.config.ts`:
```ts
import type { Config } from "tailwindcss";
import { baseConfig } from "@pokedojo/config/tailwind.config";
import reactAria from "tailwindcss-react-aria-components";

const config: Config = {
  ...baseConfig,
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  plugins: [reactAria],
};

export default config;
```

Create `apps/battle-log-capture/ui/postcss.config.js`:
```js
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
```

- [ ] **Step 4: Vite React plugin**

Replace `apps/battle-log-capture/ui/vite.config.ts`:
```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: { target: "es2022" },
});
```

- [ ] **Step 5: Update `tsconfig.json` for JSX**

Add to `compilerOptions` in `apps/battle-log-capture/ui/tsconfig.json`: `"jsx": "react-jsx"`. Keep the rest as-is.

- [ ] **Step 6: Point `index.html` at `main.tsx`**

In `apps/battle-log-capture/ui/index.html`, replace `<script type="module" src="/src/main.ts"></script>` with `<script type="module" src="/src/main.tsx"></script>`.

- [ ] **Step 7: Create React entry `src/main.tsx`**

Create `apps/battle-log-capture/ui/src/main.tsx`:
```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@pokedojo/ui/globals.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (rootEl === null) {
  throw new Error("#root element not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 8: Create a temporary `src/App.tsx` so the build resolves**

Create `apps/battle-log-capture/ui/src/App.tsx`:
```tsx
import { Panel } from "@pokedojo/ui";

export function App() {
  return <Panel className="p-6">Battle Log Capture</Panel>;
}
```

- [ ] **Step 9: Delete stale standalone files**

```bash
rm apps/battle-log-capture/ui/package-lock.json apps/battle-log-capture/ui/src/main.ts
```

- [ ] **Step 10: Install**

```bash
pnpm install
```
Expected: installs `@pokedojo/ui`/`@pokedojo/config` workspace links + React. No peer errors.

- [ ] **Step 11: Verify typecheck + build**

```bash
cd apps/battle-log-capture/ui && pnpm typecheck && pnpm build
```
Expected: typecheck passes; `vite build` emits `dist/` (proves `@pokedojo/ui` TSX compiles and Tailwind is wired).

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "build(capture-ui): fold Tauri UI into workspace on React + @pokedojo/ui"
```

---

### Task 2: Pure log-listing/reading + path guard (`logs.rs`)

**Files:**
- Create: `apps/battle-log-capture/src-tauri/src/logs.rs`
- Modify: `apps/battle-log-capture/src-tauri/src/lib.rs` (add `pub mod logs;`)

- [ ] **Step 1: Write failing tests** (append to new `logs.rs`)

Create `apps/battle-log-capture/src-tauri/src/logs.rs` with tests first (the `#[cfg(test)]` block at the bottom, implementation stubs omitted — write tests that reference functions you will add):

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ptcgl-logs-{tag}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_created_ms_from_ptcgl_name() {
        assert_eq!(nanos_to_ms(1_700_000_000_000_000_000), 1_700_000_000_000);
        assert_eq!(nanos_to_name_created_ms("ptcgl-1700000000000000000.txt"), Some(1_700_000_000_000));
        assert_eq!(nanos_to_name_created_ms("other-123.txt"), None);
        assert_eq!(nanos_to_name_created_ms("ptcgl-abc.txt"), None);
    }

    #[test]
    fn list_logs_empty_when_dir_missing() {
        let dir = temp_dir("missing").join("nope");
        assert!(list_logs(&dir).unwrap().is_empty());
    }

    #[test]
    fn list_logs_sorted_newest_first() {
        let dir = temp_dir("sort");
        fs::write(dir.join("ptcgl-1000000000000000000.txt"), "old").unwrap();
        fs::write(dir.join("ptcgl-1700000000000000000.txt"), "new").unwrap();
        fs::write(dir.join("notalog.txt"), "ignore").unwrap();
        let logs = list_logs(&dir).unwrap();
        assert_eq!(logs.len(), 2, "non-ptcgl files ignored");
        assert_eq!(logs[0].file_name, "ptcgl-1700000000000000000.txt");
        assert_eq!(logs[1].file_name, "ptcgl-1000000000000000000.txt");
    }

    #[test]
    fn resolve_rejects_path_traversal() {
        let dir = temp_dir("guard");
        assert!(resolve_log_path(&dir, "../evil.txt").is_err());
        assert!(resolve_log_path(&dir, "a/b.txt").is_err());
        assert!(resolve_log_path(&dir, "..\\evil.txt").is_err());
        assert!(resolve_log_path(&dir, "ptcgl-1.txt").is_ok());
    }

    #[test]
    fn read_log_rejects_traversal_and_reads_valid() {
        let dir = temp_dir("read");
        fs::write(dir.join("ptcgl-1.txt"), "hello log").unwrap();
        assert!(read_log(&dir, "../secret.txt").is_err());
        assert_eq!(read_log(&dir, "ptcgl-1.txt").unwrap(), "hello log");
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd apps/battle-log-capture/src-tauri && cargo test logs
```
Expected: FAIL — `nanos_to_ms`, `nanos_to_name_created_ms`, `list_logs`, `resolve_log_path`, `read_log` not defined.

- [ ] **Step 3: Add the implementation** (above the `#[cfg(test)]` block)

```rust
//! Listing and reading captured battle-log files from the output directory.
//! Pure filesystem logic, kept separate from the Tauri command wrappers so it
//! is directly unit-testable.

use std::fs;
use std::path::{Path, PathBuf};

/// Metadata for one captured battle-log file, sent to the UI.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSummary {
    pub file_name: String,
    pub size_bytes: u64,
    pub created_ms: u64,
}

/// Convert a nanosecond epoch timestamp to milliseconds.
fn nanos_to_ms(nanos: u64) -> u64 {
    nanos / 1_000_000
}

/// Extract the created-time (ms) encoded in a `ptcgl-<nanos>.txt` filename.
fn nanos_to_name_created_ms(file_name: &str) -> Option<u64> {
    let stem = file_name.strip_prefix("ptcgl-")?.strip_suffix(".txt")?;
    stem.parse::<u64>().ok().map(nanos_to_ms)
}

/// List captured logs in `dir`, newest first. A missing directory yields an
/// empty list (nothing captured yet), not an error.
pub fn list_logs(dir: &Path) -> Result<Vec<LogSummary>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut logs = Vec::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Some(created_ms) = nanos_to_name_created_ms(&file_name) else {
            continue; // not a capture file
        };
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        logs.push(LogSummary { file_name, size_bytes, created_ms });
    }
    logs.sort_by(|a, b| b.created_ms.cmp(&a.created_ms)); // newest first
    Ok(logs)
}

/// Resolve a bare log filename inside `dir`, rejecting path traversal.
pub fn resolve_log_path(dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err(format!("invalid log file name: {file_name}"));
    }
    let path = dir.join(file_name);
    // Defense in depth: the joined path must stay within dir.
    if !path.starts_with(dir) {
        return Err("log path escapes the output directory".into());
    }
    Ok(path)
}

/// Read one captured log's text by bare filename.
pub fn read_log(dir: &Path, file_name: &str) -> Result<String, String> {
    let path = resolve_log_path(dir, file_name)?;
    fs::read_to_string(path).map_err(|e| e.to_string())
}
```

- [ ] **Step 4: Register the module**

In `apps/battle-log-capture/src-tauri/src/lib.rs`, add `pub mod logs;` to the module list.

- [ ] **Step 5: Run tests to verify they pass**

```bash
cd apps/battle-log-capture/src-tauri && cargo test logs
```
Expected: PASS (all 5 `logs::tests`).

- [ ] **Step 6: Commit**

```bash
git add apps/battle-log-capture/src-tauri/src/logs.rs apps/battle-log-capture/src-tauri/src/lib.rs
git commit -m "feat(capture): add log listing/reading with path-traversal guard"
```

---

### Task 3: Engine start/stop gate + status events

**Files:**
- Modify: `apps/battle-log-capture/src-tauri/src/events.rs`
- Modify: `apps/battle-log-capture/src-tauri/src/engine.rs`
- Modify: `apps/battle-log-capture/src-tauri/src/lib.rs`

- [ ] **Step 1: Add `CaptureStatus::custom`**

In `apps/battle-log-capture/src-tauri/src/events.rs`, add to the `impl CaptureStatus` block:
```rust
    /// A status emit that is not a state-machine transition (e.g. capture
    /// started/stopped), for events the UI needs but the engine state does not model.
    pub fn custom(state: &str, message: impl Into<String>, detail: Option<String>) -> Self {
        Self {
            state: state.to_string(),
            message: message.into(),
            detail,
            ts: now_millis(),
        }
    }
```

- [ ] **Step 2: Change `engine::run` to accept the running flag**

In `apps/battle-log-capture/src-tauri/src/engine.rs`:
- Add imports: `use std::sync::atomic::{AtomicBool, Ordering};` and `use std::sync::Arc;`
- Change the signature to `pub fn run(app: AppHandle, running: Arc<AtomicBool>) {`
- Add just before `loop {`:
```rust
    let mut was_running = running.load(Ordering::Relaxed);
```

- [ ] **Step 3: Add the gate at the top of the loop**

Immediately after `loop {`, insert:
```rust
        // Start/stop gate. When stopped, idle: no window lookup, no capture,
        // no focus activation, no clipboard poll. Single long-lived thread, so
        // the timing-sensitive capture path is untouched when running.
        let is_running = running.load(Ordering::Relaxed);
        if !is_running {
            if was_running {
                emit_status(&app, "Stopped", "Capture stopped", None);
                was_running = false;
            }
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }
        if !was_running {
            emit_status(&app, "Running", "Capture started", None);
            was_running = true;
        }
```

- [ ] **Step 4: Add the `emit_status` helper**

In `engine.rs`, near the existing `advance` helper, add:
```rust
/// Emit a `capture-status` event without a state-machine transition.
fn emit_status(app: &AppHandle, state: &str, message: &str, detail: Option<String>) {
    let status = CaptureStatus::custom(state, message, detail);
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, status) {
        warn!("failed to emit capture status: {e}");
    }
}
```
Ensure `CaptureStatus` is imported in `engine.rs` (`use crate::events::CaptureStatus;`).

- [ ] **Step 5: Wire the flag in `lib.rs`**

In `apps/battle-log-capture/src-tauri/src/lib.rs`:
- Add at the top: `use std::sync::atomic::AtomicBool;` and `use std::sync::Arc;`
- Replace the `setup` body:
```rust
        .setup(|app| {
            let guard = logging::init();
            app.manage(guard);
            let running = Arc::new(AtomicBool::new(true));
            app.manage(running.clone());
            let handle = app.handle().clone();
            std::thread::spawn(move || engine::run(handle, running));
            Ok(())
        })
```

- [ ] **Step 6: Build + test**

```bash
cd apps/battle-log-capture/src-tauri && cargo build 2>&1 | tail -3 && cargo test 2>&1 | grep "test result"
```
Expected: clean build (0 warnings), all existing tests still pass.

- [ ] **Step 7: Commit**

```bash
git add apps/battle-log-capture/src-tauri/src/events.rs apps/battle-log-capture/src-tauri/src/engine.rs apps/battle-log-capture/src-tauri/src/lib.rs
git commit -m "feat(capture): gate engine with a start/stop running flag"
```

---

### Task 4: Tauri commands for logs + running flag

**Files:**
- Modify: `apps/battle-log-capture/src-tauri/src/commands.rs`
- Modify: `apps/battle-log-capture/src-tauri/src/lib.rs`

- [ ] **Step 1: Add the commands**

Replace `apps/battle-log-capture/src-tauri/src/commands.rs` with:
```rust
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::State;

use crate::logs::{self, LogSummary};
use crate::settings::{self, Settings};

#[tauri::command]
pub fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(s: Settings) -> Result<(), String> {
    settings::save(&s)
}

#[tauri::command]
pub fn list_logs() -> Result<Vec<LogSummary>, String> {
    logs::list_logs(&PathBuf::from(&settings::load().output_dir))
}

#[tauri::command]
pub fn read_log(file_name: String) -> Result<String, String> {
    logs::read_log(&PathBuf::from(&settings::load().output_dir), &file_name)
}

#[tauri::command]
pub fn get_capture_running(running: State<'_, Arc<AtomicBool>>) -> bool {
    running.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn set_capture_running(running: bool, flag: State<'_, Arc<AtomicBool>>) {
    flag.store(running, Ordering::Relaxed);
}
```

- [ ] **Step 2: Register the new commands**

In `lib.rs`, extend the `generate_handler!` list to include, after `commands::save_settings`:
```rust
            commands::list_logs,
            commands::read_log,
            commands::get_capture_running,
            commands::set_capture_running,
```

- [ ] **Step 3: Build + test**

```bash
cd apps/battle-log-capture/src-tauri && cargo build 2>&1 | tail -3 && cargo test 2>&1 | grep "test result"
```
Expected: clean build, all tests pass.

- [ ] **Step 4: Commit**

```bash
git add apps/battle-log-capture/src-tauri/src/commands.rs apps/battle-log-capture/src-tauri/src/lib.rs
git commit -m "feat(capture): add list_logs/read_log/capture-running commands"
```

---

### Task 5: Frontend typed bridge + state-label map (TDD on the map)

**Files:**
- Create: `apps/battle-log-capture/ui/src/lib/tauri.ts`
- Create: `apps/battle-log-capture/ui/src/lib/capture-status.ts`
- Create: `apps/battle-log-capture/ui/src/lib/capture-status.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/battle-log-capture/ui/src/lib/capture-status.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { labelForState } from "./capture-status";

describe("labelForState", () => {
  it("maps key engine states to friendly labels", () => {
    expect(labelForState("Watching").label).toBe("Watching for results");
    expect(labelForState("AwaitingNextMatch").label).toContain("Resting");
    expect(labelForState("PermissionRequired").tone).toBe("critical");
    expect(labelForState("Captured").tone).toBe("positive");
  });
  it("maps running/stopped pseudo-states", () => {
    expect(labelForState("Running").label).toBe("Running");
    expect(labelForState("Stopped").label).toBe("Stopped");
  });
  it("falls back to the raw state for unknown values", () => {
    expect(labelForState("SomethingNew").label).toBe("SomethingNew");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd apps/battle-log-capture/ui && pnpm test
```
Expected: FAIL — `capture-status` module not found.

- [ ] **Step 3: Add vitest config + create the map**

The `test` script is already `vitest run` (Task 1). No extra config needed (vitest defaults pick up `*.test.ts`). Create `apps/battle-log-capture/ui/src/lib/capture-status.ts`:
```ts
export type Tone = "brand" | "positive" | "info" | "caution" | "critical" | "secondary" | "outline";

export interface StateLabel {
  label: string;
  tone: Tone;
}

const MAP: Record<string, StateLabel> = {
  Idle: { label: "Idle", tone: "secondary" },
  Running: { label: "Running", tone: "positive" },
  Stopped: { label: "Stopped", tone: "secondary" },
  PermissionRequired: { label: "Screen recording permission needed", tone: "critical" },
  Watching: { label: "Watching for results", tone: "info" },
  LogTabDetected: { label: "Results screen detected", tone: "info" },
  PanelOpened: { label: "Opening battle log", tone: "info" },
  ExportDetected: { label: "Exporting", tone: "info" },
  ExportPressed: { label: "Export clicked", tone: "info" },
  ConfirmDetected: { label: "Confirming", tone: "info" },
  ConfirmPressed: { label: "Confirmed", tone: "info" },
  CloseDetected: { label: "Closing drawer", tone: "info" },
  Captured: { label: "Captured", tone: "positive" },
  AwaitingNextMatch: { label: "Resting — waiting for next match", tone: "secondary" },
};

export function labelForState(state: string): StateLabel {
  return MAP[state] ?? { label: state, tone: "secondary" };
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd apps/battle-log-capture/ui && pnpm test
```
Expected: PASS (3 tests).

- [ ] **Step 5: Create the typed command bridge**

Create `apps/battle-log-capture/ui/src/lib/tauri.ts`:
```ts
import { invoke } from "@tauri-apps/api/core";

export interface Settings {
  player_name: string;
  output_dir: string;
}

export interface LogSummary {
  fileName: string;
  sizeBytes: number;
  createdMs: number;
}

export interface CaptureStatusEvent {
  state: string;
  message: string;
  detail: string | null;
  ts: number;
}

export const getSettings = () => invoke<Settings>("get_settings");
export const saveSettings = (s: Settings) => invoke<void>("save_settings", { s });
export const listLogs = () => invoke<LogSummary[]>("list_logs");
export const readLog = (fileName: string) => invoke<string>("read_log", { fileName });
export const getCaptureRunning = () => invoke<boolean>("get_capture_running");
export const setCaptureRunning = (running: boolean) => invoke<void>("set_capture_running", { running });
```

- [ ] **Step 6: Typecheck + commit**

```bash
cd apps/battle-log-capture/ui && pnpm typecheck
```
Expected: passes.
```bash
git add apps/battle-log-capture/ui/src/lib
git commit -m "feat(capture-ui): typed Tauri bridge + state-label map with tests"
```

---

### Task 6: App shell + StatusPanel + start/stop

**Files:**
- Modify: `apps/battle-log-capture/ui/src/App.tsx`
- Create: `apps/battle-log-capture/ui/src/components/StatusPanel.tsx`

- [ ] **Step 1: Create `StatusPanel.tsx`**

Create `apps/battle-log-capture/ui/src/components/StatusPanel.tsx`:
```tsx
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Badge, Callout, Panel } from "@pokedojo/ui";

import { labelForState } from "../lib/capture-status";
import type { CaptureStatusEvent } from "../lib/tauri";

export function StatusPanel() {
  const [current, setCurrent] = useState<CaptureStatusEvent | null>(null);
  const [history, setHistory] = useState<CaptureStatusEvent[]>([]);

  useEffect(() => {
    const unlisten = listen<CaptureStatusEvent>("capture-status", (event) => {
      const status = event.payload;
      setCurrent(status);
      setHistory((prev) => [status, ...prev].slice(0, 50));
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  const info = current === null ? null : labelForState(current.state);

  return (
    <Panel className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold text-content-secondary">Capture status</h2>
        {info === null ? (
          <Badge variant="secondary">Connecting…</Badge>
        ) : (
          <Badge variant={info.tone}>{info.label}</Badge>
        )}
      </div>

      {current !== null && current.state === "PermissionRequired" ? (
        <Callout variant="critical">
          Screen Recording access is required. Grant it in System Settings → Privacy
          &amp; Security → Screen Recording, then restart the app.
        </Callout>
      ) : null}

      <div className="max-h-48 overflow-y-auto rounded border border-border p-2 font-mono text-xs">
        {history.length === 0 ? (
          <p className="text-content-subtle">No capture events yet.</p>
        ) : (
          history.map((h, i) => (
            <p key={`${h.ts}-${i}`} className="text-content-secondary">
              {new Date(h.ts).toLocaleTimeString()} [{labelForState(h.state).label}]{" "}
              {h.message}
            </p>
          ))
        )}
      </div>
    </Panel>
  );
}
```

- [ ] **Step 2: Build `App.tsx` with shell + start/stop**

Replace `apps/battle-log-capture/ui/src/App.tsx`:
```tsx
import { useEffect, useState } from "react";
import { Button, Panel } from "@pokedojo/ui";

import { StatusPanel } from "./components/StatusPanel";
import { getCaptureRunning, setCaptureRunning } from "./lib/tauri";

export function App() {
  const [running, setRunning] = useState(true);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    void getCaptureRunning().then(setRunning);
  }, []);

  const toggle = () => {
    const next = !running;
    setRunning(next);
    setToggling(true);
    void setCaptureRunning(next).finally(() => setToggling(false));
  };

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-content-primary">Battle Log Capture</h1>
        <Button onClick={toggle} isLoading={toggling} variant={running ? "outline" : "brand"}>
          {running ? "Stop capture" : "Start capture"}
        </Button>
      </header>

      <StatusPanel />

      <Panel className="p-4 text-sm text-content-secondary">
        Captured logs and settings land here in the next tasks.
      </Panel>
    </main>
  );
}
```

- [ ] **Step 3: Typecheck + build**

```bash
cd apps/battle-log-capture/ui && pnpm typecheck && pnpm build
```
Expected: both pass; `dist/` emitted.

- [ ] **Step 4: Commit**

```bash
git add apps/battle-log-capture/ui/src/App.tsx apps/battle-log-capture/ui/src/components/StatusPanel.tsx
git commit -m "feat(capture-ui): app shell, live status panel, and start/stop toggle"
```

---

### Task 7: Logs browser + raw viewer

**Files:**
- Create: `apps/battle-log-capture/ui/src/components/LogsBrowser.tsx`
- Modify: `apps/battle-log-capture/ui/src/App.tsx` (render `<LogsBrowser />`, drop the placeholder Panel)

- [ ] **Step 1: Create `LogsBrowser.tsx`**

Create `apps/battle-log-capture/ui/src/components/LogsBrowser.tsx`:
```tsx
import { useEffect, useState } from "react";
import {
  Button,
  Callout,
  CopyButton,
  EmptyState,
  Panel,
  Skeleton,
} from "@pokedojo/ui";

import { listLogs, readLog, type LogSummary } from "../lib/tauri";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function LogsBrowser() {
  const [logs, setLogs] = useState<LogSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LogSummary | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [loadingLog, setLoadingLog] = useState(false);

  const refresh = () => {
    setError(null);
    void listLogs()
      .then(setLogs)
      .catch((e: unknown) => setError(String(e)));
  };

  useEffect(refresh, []);

  const open = (log: LogSummary) => {
    setSelected(log);
    setContent(null);
    setLoadingLog(true);
    setError(null);
    void readLog(log.fileName)
      .then(setContent)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoadingLog(false));
  };

  return (
    <Panel className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-content-secondary">Captured logs</h2>
        <Button size="sm" variant="outline" onClick={refresh}>
          Refresh
        </Button>
      </div>

      {error !== null ? <Callout variant="critical">{error}</Callout> : null}

      {logs === null ? (
        <div className="space-y-2">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          title="No captured logs yet"
          description="Play a match — the log is saved automatically when a match ends."
        />
      ) : (
        <>
          <p className="text-xs text-content-subtle">
            {logs.length} captured {logs.length === 1 ? "log" : "logs"}
          </p>
          <ul className="divide-y divide-border rounded border border-border">
            {logs.map((log) => (
              <li key={log.fileName} className="flex items-center justify-between gap-2 p-2">
                <Button
                  size="sm"
                  variant={selected?.fileName === log.fileName ? "brand" : "ghost"}
                  onClick={() => open(log)}
                >
                  {new Date(log.createdMs).toLocaleString()} · {formatSize(log.sizeBytes)}
                </Button>
                <CopyButton value={log.fileName} size="sm" label="Copy name" />
              </li>
            ))}
          </ul>
        </>
      )}

      {selected !== null ? (
        <div className="rounded border border-border">
          <div className="border-b border-border p-2 text-xs text-content-subtle">
            {selected.fileName}
          </div>
          {loadingLog ? (
            <div className="space-y-2 p-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ) : (
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap p-2 font-mono text-xs">
              {content}
            </pre>
          )}
        </div>
      ) : null}
    </Panel>
  );
}
```

- [ ] **Step 2: Wire `<LogsBrowser />` into `App.tsx`**

In `App.tsx`, import `LogsBrowser` and replace the placeholder `<Panel>…</Panel>` with `<LogsBrowser />`.

- [ ] **Step 3: Typecheck + build**

```bash
cd apps/battle-log-capture/ui && pnpm typecheck && pnpm build
```
Expected: both pass.

- [ ] **Step 5: Commit**

```bash
git add apps/battle-log-capture/ui/src/components/LogsBrowser.tsx apps/battle-log-capture/ui/src/App.tsx
git commit -m "feat(capture-ui): captured-logs browser with raw viewer"
```

---

### Task 8: Settings form (replace hand-rolled controls)

**Files:**
- Create: `apps/battle-log-capture/ui/src/components/SettingsForm.tsx`
- Modify: `apps/battle-log-capture/ui/src/App.tsx` (render `<SettingsForm />`)

- [ ] **Step 1: Create `SettingsForm.tsx`**

Create `apps/battle-log-capture/ui/src/components/SettingsForm.tsx`:
```tsx
import { useEffect, useState } from "react";
import { Button, Callout, Field, Input, Panel } from "@pokedojo/ui";

import { getSettings, saveSettings } from "../lib/tauri";

export function SettingsForm() {
  const [playerName, setPlayerName] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getSettings()
      .then((s) => {
        setPlayerName(s.player_name);
        setOutputDir(s.output_dir);
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);

  const save = () => {
    setSaving(true);
    setMessage(null);
    setError(null);
    void saveSettings({ player_name: playerName, output_dir: outputDir })
      .then(() => setMessage("Settings saved."))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setSaving(false));
  };

  return (
    <Panel className="space-y-3 p-4">
      <h2 className="text-sm font-semibold text-content-secondary">Settings</h2>
      {error !== null ? <Callout variant="critical">{error}</Callout> : null}
      {message !== null ? <Callout variant="positive">{message}</Callout> : null}
      <Field label="Player name" htmlFor="player-name">
        <Input
          id="player-name"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
        />
      </Field>
      <Field label="Output directory" htmlFor="output-dir">
        <Input
          id="output-dir"
          value={outputDir}
          onChange={(e) => setOutputDir(e.target.value)}
        />
      </Field>
      <Button onClick={save} isLoading={saving}>
        Save settings
      </Button>
    </Panel>
  );
}
```

- [ ] **Step 2: Wire `<SettingsForm />` into `App.tsx`**

Import `SettingsForm` and render it after `<LogsBrowser />`.

- [ ] **Step 3: Typecheck + build**

```bash
cd apps/battle-log-capture/ui && pnpm typecheck && pnpm build
```
Expected: both pass.

- [ ] **Step 4: Commit**

```bash
git add apps/battle-log-capture/ui/src/components/SettingsForm.tsx apps/battle-log-capture/ui/src/App.tsx
git commit -m "feat(capture-ui): settings form on Field/Input/Button primitives"
```

---

### Task 9: Full verification gate

**Files:** none (verification only)

- [ ] **Step 1: Rust gate**

```bash
cd apps/battle-log-capture/src-tauri && cargo test 2>&1 | grep "test result" && cargo build 2>&1 | tail -2
```
Expected: all tests pass, 0 warnings.

- [ ] **Step 2: Root JS gate**

```bash
pnpm lint && pnpm typecheck && pnpm test 2>&1 | tail -8
```
Expected: all pass. If the new workspace member causes issues, fix and re-run.

- [ ] **Step 3: Tauri UI standalone gate**

```bash
cd apps/battle-log-capture/ui && pnpm test && pnpm typecheck && pnpm build
```
Expected: vitest passes, typecheck passes, `dist/` emitted.

- [ ] **Step 4: Confirm zero type assertions in new UI code**

```bash
cd apps/battle-log-capture/ui && grep -rnE "\bas [A-Z]" src || echo "no assertions ✓"
```
Expected: `no assertions ✓` (or only benign matches you can justify).

- [ ] **Step 5: Final commit if anything is uncommitted**

```bash
git status --short
git add -A && git commit -m "chore(capture-ui): final verification pass"
```
(Skip if the tree is already clean.)

---

## Notes for the executor

- Do NOT touch the capture detection/click logic in `engine.rs` beyond the start/stop gate — it was just stabilized against live matches and is timing-sensitive. After the gate lands, re-verify against a real match if you can.
- If `pnpm-workspace.yaml` globbing causes the root `pnpm install`/turbo to choke on the Rust `src-tauri` (it has its own `Cargo.toml`, not npm), exclude it: the workspace glob `apps/battle-log-capture/ui` targets only the `ui` folder, so `src-tauri` is unaffected.
- macOS: running the Tauri app via `cargo run` attributes Screen Recording to your terminal (Ghostty); a permission prompt may require a terminal restart. Not a code bug.
