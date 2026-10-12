# Automatic PTCG Live Battle-Log Capture (Tauri app + Effect CLI)

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

## Problem Statement

PokeDojo already has a complete battle-log parser (`parseBattleLog`, `deriveGameSummary`, `detectPlayers`, `detectArchetype`, multi-locale `detectBattleLogLanguage`), but there is no way to get a log off a player's machine automatically. Pokémon TCG Live only exports the battle log to the OS clipboard via a manual "Export/Copy" button on the match-results screen. It is not written to disk (verified), and it is gone for good after pressing Continue. Players autopilot past the button and lose the record they wanted to review.

## Solution

A cross-platform (macOS + Windows) Tauri desktop app that watches the PTCG Live window, detects the match-results screen, auto-clicks the Export button, captures the resulting log from the clipboard, deduplicates it, and saves it as a raw `.txt` to a local folder. A companion Effect CLI (`pnpm ops battle-logs watch`) watches that folder and runs the existing parser to produce structured `.json` (full AST) plus `.summary.json` (winner, prizes, knockouts, turns, players, optional archetype).

Prior art: PTCGL Tracker (replay.ptcgtools.com) proves the detection/click sequence works in production via screen capture + button template-matching + UI automation. We use it as a reference for the sequence, but calibrate our own button templates (not copy their assets) and add tests it lacks.

## User Stories

1. As a trainer, I want my battle logs captured automatically after every match, so I never lose a game record when I forget to click Export.
2. As a trainer, I want capture to happen with zero clicks from me, so I can stay focused on the game.
3. As a trainer, I want capture to work at my screen resolution in windowed or fullscreen mode, so I don't have to change my setup.
4. As a trainer, I want a one-time calibration against my client's results screen, so detection is accurate on my exact setup.
5. As a trainer, I want logs saved as raw text files to a folder I choose, so I control where my data lives.
6. As a trainer, I want duplicate captures of the same results screen ignored, so my folder stays clean.
7. As a trainer, I want the app to run in the background as a tray app and start at login, so capture is always on without me thinking about it.
8. As a trainer, I want a notification when a log is captured, so I know it worked.
9. As a trainer, I want a reminder-only mode, so if I prefer to click Export myself I am still prompted.
10. As a trainer, I want a pause toggle, so I can stop capture during play I don't want recorded.
11. As a trainer, I want captured logs parsed into structured JSON, so I can analyze them with PokeDojo tooling.
12. As a trainer, I want a one-off parse command for a single file, so I can debug or backfill.
13. As a trainer, I want locale auto-detection, so non-English logs parse too.
14. As a trainer, I want a summary (winner, prizes, knockouts, turn count, players) derived per log, so I can review games at a glance.
15. As a trainer, I want parse failures reported with the offending line number, so I can fix a log or the templates.
16. As a developer, I want the capture engine's logic unit-tested without a live game, so regressions are caught in CI.
17. As a developer, I want the parser/watcher CLI tested against checked-in fixtures, so parsing changes are regression-safe.

## Implementation Decisions

### Delivery shape
Two parts: (1) a Rust/Tauri v2 desktop app for capture, (2) an Effect CLI for parsing. The capture app stops at "save raw `.txt` to a folder"; all parsing lives in the existing `packages/logic` pipeline invoked by the CLI.

### Capture sequence (Rust)
Find PTCG Live window (`xcap`) → capture frame → scale-aware template match (`imageproc`) against calibrated references → click sequence (`enigo`): open the log-viewer tab, click Export/Copy → read clipboard (`arboard`) → coarse battle-log gate → hash dedupe (`sha2`) → save `.txt`. State machine: `Idle → Watching → Detected → Clicked → Captured → (cooldown) → Idle`, with debounce so the results screen never double-fires.

### Platform ports (Rust traits, for testability)
All side effects behind traits so logic is unit-testable with fakes: `WindowProvider`, `FrameCapturer`, `InputController`, `Clipboard`, `LogStore`. Pure logic — state machine transitions, scale computation, match scoring, window→screen coordinate transform, hash dedupe, coarse gate — has no trait dependencies and is `cargo test`-covered.

### Calibration instead of hard-coded assets
First-run wizard captures the user's reference PNGs (results-screen marker + the Export button(s) in the log-viewer sequence) at their current resolution. Scale-aware matching removes the windowed-only lock the prior art has. We do NOT copy PTCGL Tracker's image assets.

### TS parse pipeline (pure, `packages/logic`)
New `analyzeBattleLog(raw, opts)` composes the existing functions: `detectBattleLogLanguage → parseBattleLog → detectPlayers → deriveGameSummary` (archetype in a later slice). No side effects — it takes a raw string and returns an analysis; the CLI owns file I/O.

### New data shapes (`@effect/schema`, in `packages/types`)
- `ArchetypeDetectionSchema` = `{ archetype: string, confidence: number, matchedSignatureCards: readonly string[] }` (mirrors the existing `ArchetypeDetection` interface).
- `BattleLogAnalysisSchema` = `{ locale: string, playerName: string, opponentName: string | null, summary: GameSummarySchema, archetype: ArchetypeDetection[] | null }`.

### Failure modes (`Data.TaggedError`)
Reuse `UnmatchedBattleLogLineError` (parser) and `PlayerDetectionError` (detect-players). New CLI-level tagged errors wrap filesystem read/write failures and "not a battle log" / missing-directory cases. Exact union finalized during `effect-preflight` + TDD.

### Services / layers (TS)
The `battle-logs` command follows the existing `scripts/commands/*` pattern: `@effect/cli` `Command` + `@effect/platform` `FileSystem` (live `NodeFileSystem.layer`, fake/memory FS in tests) provided via `Layer`. No global singletons.

### Settings (Rust, persisted)
`playerName` (default `cdierkens`), `outputDir` (default `~/.ptcgl-battle-logs`), `mode` (`auto` | `reminder`), `language` (`en`), `windowTitle`, and calibration references.

### File locations
- `apps/battle-log-capture/` — Tauri app (Rust `src-tauri/`, React/Vite frontend `src/`).
- `packages/types/src/battle-log-analysis.ts` — new schemas.
- `packages/logic/src/game-log/analyze-battle-log.ts` — `analyzeBattleLog`.
- `scripts/commands/battle-logs.ts` — `battle-logs` CLI (registered in `scripts/cli.ts`).

## Testing Decisions

Good tests assert external behavior, not internals: feed inputs, assert outputs. Prior art in-repo: the `parseBattleLog` golden fixtures (`packages/logic/src/game-log/__tests__/`).

- **Parser/pipeline (TS):** `analyzeBattleLog` is unit-tested against the existing 4 fixtures (plus a truncated/garbage case for the error path). The CLI is tested by pointing at a temp dir with fixture `.txt`s and asserting `.json`/`.summary.json` output, using a fake `FileSystem`.
- **Capture engine (Rust):** `cargo test` on the pure logic (state machine, scale math, coordinate transform, hash dedupe, coarse gate) with fake ports.
- **Live E2E (manual, not in CI):** run the app against a real PTCG Live match to verify calibrate → detect → auto-click → save.

## Out of Scope

- Ingestion into Firestore/BigQuery (future slice).
- Replay/visualization UI (future slice).
- Archetype detection in the first slice (requires Firestore `archetype_profiles` read; later, DB-blocked ticket).
- Reading or extracting any hidden opponent data — capture uses only the official Export path.

## Further Notes

- The battle log's raw format is the plain-text phase tree (`Setup` header → `X's Turn` phases → `- ` sub-entries → `   • ` sub-strings); this is the exact clipboard text after Export.
- macOS first-run prompts: Screen Recording (capture) and Accessibility (clicking). Windows needs no click permission, but exclusive-fullscreen capture can fail; scale-aware matching plus borderless/windowed is the safe recommendation.
- PTCGL Tracker is the prior art for the detection/click sequence; it ships no tests, so our trait-port + fixture seams are the added value.
