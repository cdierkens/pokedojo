# Capture Poll-Latency — Battle Log Capture

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker). This document is history; that repo's specs and ADRs are current.

**Date:** 2026-10-08 · **Status:** Approved · **Scope:** `apps/battle-log-capture/src-tauri` (Rust)
**Origin:** live play-test — "it's pretty slow to detect the results page still"

## PRD

### Problem

The capture engine misses the results screen later than it should, so the prompt
to save arrives late. Measured on the live client with `examples/bench_region.rs`
(`cargo run --example bench_region`, 2560×1496 window, macOS Vision OCR):

| Operation | debug | release |
|---|---|---|
| full-frame OCR | 2104.5 ms | 231.6 ms |
| region-only OCR (512×150) | 96.2 ms | 23.1 ms |

Two independent causes, both invisible in the source:

1. **A PNG deflate pass on every OCR call.** `VisionTextRecognizer::scan`
   re-encodes each crop to PNG (`ImageFormat::Png`) purely to hand bytes to
   Vision. The 4–9x debug→release spread is almost entirely this Rust code, not
   Vision — so the cost is structural, not incidental.
2. **A whole-frame OCR every 15th poll.** `FULL_FRAME_SWEEP_EVERY = 15` swaps
   the cheap region check for a full-frame sweep as a safety net. In release
   that is still ~232 ms versus ~23 ms for the region, so every 15th poll stalls
   the loop roughly 2.5x. Because the sweep is phase-locked to the poll counter
   and results appear at an arbitrary phase, this is a recurring source of
   worst-case detection latency.

The engine already polls continuously (50 ms sleep between polls) — nothing is
gated, so this is a per-poll cost problem, not a trigger problem.

### Feature

Bring steady-state and sweep poll cost down, and make the fast build the normal
way to play. No change to detection semantics, no change to what the app does
with a detected results screen.

### Non-goals

- The **match-end cue** (a locale-independent pre-results signal used to arm
  capture earlier). That is Phase 2 and is deliberately **not** specified here —
  see *Phase 2 gate*.
- Changing which screen counts as "results", the debounce in `ResultsTracker`,
  the `Continue` shield, or the drawer.
- New locales in `BUTTON_LABELS`.
- The `Accurate` → `Fast` recognition-level switch (see Task 4 — decide from
  measurement, not assumption).
- Removing the double window enumeration in `XcapFrameCapturer`
  (`platform/frame.rs:8`). It is **bench-only**; the engine uses `XcapGame`,
  which already caches the handle and enumerates once per poll.

## Evidence that shaped the design

- Production captures through `XcapGame` (`platform/window.rs:27-53`), which
  holds the `xcap::Window` in a `RefCell` and reuses it — so the benchmark's
  double enumeration slightly *overstates* production cost. Good; leave it.
- `bench_region.rs` therefore measures a pessimistic path. Re-measure with the
  same harness before/after and treat the delta as the win, not the absolute.
- The poll-cost comment at `engine.rs:27-29` ("~100ms of find + capture + region
  OCR") predates these measurements and is wrong for release. Update it.

## Architecture decisions

1. **Uncompressed BMP, not PNG, for Vision input.** BMP is a 14-byte file header
   + 40-byte info header + pixels bottom-up in BGRA. No compression, so the
   per-call cost collapses to a memcpy plus a row-order flip. Vision decodes BMP
   natively via `VNImageRequestHandler::initWithData_options`. Chosen over
   building a `CGImage` from raw bytes (which would avoid the copy too) because
   it is a contained ~20-line pure function with no `objc2` lifetime or
   `CGDataProvider` surface area, and the remaining copy is negligible.
2. **Force opaque alpha when encoding.** Screen captures can carry `alpha == 0`
   pixels. Vision may see a fully transparent image and match nothing, so the
   encoder sets every alpha byte to `0xFF` regardless of input.
3. **A band sweep replaces the whole-frame sweep.** The tab's label is measured
   at y ≈ 0.81 of the frame. A generous lower band catches the realistic drift
   the safety net exists for — a longer localized label, a different window
   size, a horizontally shifted tab — at a fraction of the pixels. Coverage
   shrinks; cost drops far more.
4. **The band rect is measured, not guessed**, matching the existing convention
   in `buttons.rs` ("Measured from the live client across three separate
   matches"). Task 3 measures it; it is not a decision made at the keyboard.
5. **Sweep cadence starts unchanged at 15.** The band is cheaper, so the same
   frequency is affordable. Re-tune only if measurement says otherwise.
6. **Release is the play-mode build; debug stays the dev loop.** The 4–9x
   spread is not a micro-optimization — **but see the correction below: after
   this change lands, the spread is largely gone.**

## Correction after measurement (2026-10-09)

Three bench runs of identical code produced region-only OCR medians of 32.9 ms,
69.5 ms, and 34.1 ms, and full-frame medians of 190.7 ms, 221.4 ms, and 251.7 ms.
**Vision's cost varies by more than 2x with on-screen content, so no OCR figure
in the Problem table above can be compared across runs.** Those numbers remain
valid as the *pre-change* snapshot that motivated the work; they are not a
baseline to measure against.

What repeated runs do support:

- **Vision's cost saturates with crop size.** A 1.5Mpx band (~248 ms) costs the
  same as the 3.8Mpx whole frame (~251 ms), while a 0.077Mpx region costs ~33 ms.
  The whole-frame sweep's extra pixels were buying nothing, which is a stronger
  argument for the band than the cost delta alone.
- **The band is consistently cheaper than the frame it replaces** — 36%, 58%,
  and 41% across three runs. The win is robust even though absolutes are not.
- **The encoder is deterministic** and is the only safe cross-run figure:
  6.3–6.9 ms for the full frame, 0.12 ms for the region.
- **Decision 6's rationale is obsolete.** Debug's region OCR measured *faster*
  than release's in one run; Vision is native and does not benefit from
  optimization. Release is still the right play-mode build, but it now buys
  ~2 ms per poll (the encoder), not 4–9x.
- **Reducing OCR call count, not crop size, is the remaining lever.**

## Modules

### 1. `src/bmp.rs` (new) — `encode_bmp`

Pure, no side effects, fully unit-testable. No new dependency: this drops the
direct `image` usage in `ocr.rs` (verify with `cargo` whether `image` is still
needed as a direct `Cargo.toml` entry; `xcap` pulls it in regardless).

```rust
/// Encode an RGBA8 frame as an uncompressed 32-bit BMP (BI_RGB, bottom-up).
///
/// Replaces a PNG deflate pass on every OCR call: BMP is uncompressed, so this
/// is a header plus a row-order flip. Alpha is forced opaque because a screen
/// capture can carry `alpha == 0`, which Vision may read as fully transparent.
/// Returns `None` for a degenerate (zero-sized) frame.
pub fn encode_bmp(frame: &Frame) -> Option<Vec<u8>>
```

Notes for the implementer:

- `row_bytes = width * 4` is always 4-byte aligned at 32bpp, so **no row
  padding** is required. Do not add padding logic.
- Pixels are written **bottom-up** (BMP stores the first row last), so the
  encoder walks `y` in reverse and writes `B, G, R, 0xFF` per pixel.
- `file_size = 54 + row_bytes * height`, `data_offset = 54`, `bpp = 32`,
  `compression = 0`, positive height (bottom-up).

### 2. `src/platform/ocr.rs` — use the encoder

`VisionTextRecognizer::scan` replaces the `RgbaImage` + `write_to(PNG)` pair
with `encode_bmp(frame)`, dropping the `frame.rgba.clone()` and the
`image::{ImageFormat, RgbaImage}` imports. `NSData::with_bytes(&bmp)` and
everything downstream are unchanged.

### 3. `src/buttons.rs` — `battle_log_sweep_region`

```rust
/// Safety-net region for the results-screen Battle Log tab: a generous lower
/// band, measured on the live client. Replaces the old whole-frame sweep, which
/// cost ~10x the region check for coverage the tab never needs.
pub fn battle_log_sweep_region() -> RelativeRect
```

Starting proposal, to be replaced by Task 3's measurement: `x 0.20–0.80,
y 0.65–0.95`.

### 4. `src/detection.rs` — band sweep + coordinate fix

`ResultsProbe::tab_visible`'s `full_sweep` parameter becomes `sweep` (it is no
longer full-frame); update the trait doc and the `engine.rs` call site.

**The critical detail:** today the sweep OCRs the whole frame, so matches are
already in frame coordinates and `is_results_screen_tab(m, frame)` is valid
directly. A *cropped* band returns matches in **crop** coordinates, which must
be offset by the crop origin before the y-threshold test — the same correction
`find_continue` already performs at `detection.rs:106-108`:

```rust
let crop = crop_frame(frame, battle_log_sweep_region())?;
self.ocr
    .find_text(&crop.frame, &battle_log_needles())
    .iter()
    .any(|m| is_results_screen_tab(
        &TextMatch { x: m.x + crop.origin_x, y: m.y + crop.origin_y, ..m.clone() },
        frame,
    ))
```

A band sweep that forgets this offset silently tests the wrong rows and will
report "never detected" — the existing `full_sweep_rejects_the_drawer_header_tab`
test must be re-pointed at the band to catch it.

### 5. `src/engine.rs` — cadence constant + stale comment

- `FULL_FRAME_SWEEP_EVERY` → `SWEEP_EVERY`, value stays `15` (decision 5).
- Replace the "~100ms of find + capture + region OCR" comment with the measured
  release figures and the resulting expected poll period.

### 6. `apps/battle-log-capture/README.md` (new) — how to run

Two commands, stated plainly:

- **Playing:** `cd apps/battle-log-capture/src-tauri && cargo run --release`
- **Developing:** `cargo run` (debug)

Plus the macOS first-run note already carried in the specs: Screen Recording and
Accessibility permissions are attributed to the launching terminal, and a
terminal restart may be required for the prompt.

## Tasks

| # | Task | Verify |
|---|---|---|
| 1 | `bmp.rs::encode_bmp` + unit tests (header bytes, dimensions, bottom-up row order, opaque alpha, degenerate frame → `None`) | `cargo test bmp` |
| 2 | `ocr.rs` uses `encode_bmp` | `cargo test`, plus Task 7 delta |
| 3 | Measure the band rect on the live client (extend `bench_region.rs` to time candidate bands); set `battle_log_sweep_region` from data | bench output recorded in the PR |
| 4 | Decide `Accurate` vs `Fast` per call site **from the Task 3 numbers**, then encode the choice | bench output; note the choice |
| 5 | `detection.rs` band sweep + coordinate offset; re-point the existing sweep tests | `cargo test` |
| 6 | `engine.rs` constant rename + corrected comment; README | `cargo build` |
| 7 | Before/after bench, release profile, same harness | numbers in the PR |
| 8 | Manual live pass with PTCG Live: confirm detection still fires and record observed latency | notes in the PR |

## Verification

- `cd apps/battle-log-capture/src-tauri && cargo test` — all unit tests pass,
  including the new `bmp` tests and the re-pointed sweep tests.
- `cargo run --release --example bench_region` before and after, on the same
  window, recording region-only and sweep-band medians. The delta is the claim;
  do not report an absolute number as if it were production (the harness
  double-enumerates windows).
- One real match end-to-end: results detected, log saved to
  `~/.ptcgl-battle-logs`, no regression in the Continue shield.

## Phase 2 gate

The **match-end cue** — the rotating message box with the celebrating avatar that
appears just before the results screen — is **not** specified in this document,
deliberately. Two facts are unmeasured:

1. Where the box sits in frame fractions.
2. Whether the **avatar is static while only the text rotates**, or the whole box
   animates. If it animates, a static template match never hits and the design
   changes entirely.

Phase 2 therefore opens with a **characterization task**, not an implementation:
extend the `bench_region.rs` harness to locate and dump the pre-results screen
across a real match, and record where the avatar sits and whether it holds
still. Spec the cue against those numbers.

Expected shape once measured — offered as direction, not design: a template match
on a small crop is microseconds, so after Phase 1 the cue is close to free, and
feeding it into the existing `ResultsTracker` debounce also makes detection
locale-independent (today's needle table covers 7 locales).

## Follow-up candidate

Phase 1's numbers decide this. If the region OCR stays a meaningful share of the
poll, Vision's per-call overhead is now the floor and the next lever is reusing
one `VNImageRequestHandler` across the two probes that run in the same poll
(`tab_visible`, then `find_continue`) instead of building a fresh request per
call. Not in scope here.
