# Capture Poll-Latency — Implementation Plan

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-tracker](https://github.com/cdierkens/ptcgl-battle-log-tracker). This document is history; that repo's specs and ADRs are current.

**Spec:** `docs/specs/2026-10-08-capture-poll-latency.md`
**Branch:** `feat/capture-poll-latency`
**Baseline:** `cargo test` → 122 passed, 0 failed

**Environment note:** run cargo with the shared target dir to avoid a from-scratch
Tauri build:

```bash
export CARGO_TARGET_DIR=/Users/chris/Code/Personal/pokedojo.pro/apps/battle-log-capture/src-tauri/target
```

---

## Task 1: Adding a BMP encoder

**Files:** `src/lib.rs`, `src/bmp.rs` (new)

### Edit 1.1: register the module

**File:** `src/lib.rs`

old_str:
```rust
pub mod buttons;
```

new_str:
```rust
pub mod bmp;
pub mod buttons;
```

### Edit 1.2: create the encoder with failing tests (RED)

**File:** `src/bmp.rs` (new file, complete contents)

```rust
//! Uncompressed BMP encoding for Vision OCR input.
//!
//! `VNImageRequestHandler` needs image bytes, and the previous path handed it a
//! PNG — so every OCR call paid a full deflate pass. BMP is uncompressed, so
//! encoding is a header plus a bottom-up row flip.

use crate::ports::Frame;

const FILE_HEADER_LEN: usize = 14;
const INFO_HEADER_LEN: usize = 40;
const HEADER_LEN: usize = FILE_HEADER_LEN + INFO_HEADER_LEN;
const BPP: u32 = 32;

/// Encode an RGBA8 frame as an uncompressed 32-bit BMP (BI_RGB, bottom-up).
///
/// Alpha is forced opaque because a screen capture can carry `alpha == 0`,
/// which Vision may read as a fully transparent image and match nothing.
/// Returns `None` for a degenerate (zero-sized) frame.
pub fn encode_bmp(frame: &Frame) -> Option<Vec<u8>> {
    unimplemented!()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(w: u32, h: u32, rgba: Vec<u8>) -> Frame {
        Frame { width: w, height: h, rgba }
    }

    fn solid(w: u32, h: u32, c: [u8; 4]) -> Frame {
        frame(w, h, c.repeat((w * h) as usize))
    }

    #[test]
    fn writes_the_bmp_file_header() {
        let bmp = encode_bmp(&solid(2, 2, [1, 2, 3, 4])).unwrap();
        assert_eq!(&bmp[0..2], b"BM");
        assert_eq!(u32::from_le_bytes(bmp[2..6].try_into().unwrap()), (HEADER_LEN + 16) as u32);
        assert_eq!(u32::from_le_bytes(bmp[10..14].try_into().unwrap()), HEADER_LEN as u32);
    }

    #[test]
    fn writes_the_info_header_dimensions() {
        let bmp = encode_bmp(&solid(3, 5, [0, 0, 0, 255])).unwrap();
        assert_eq!(u32::from_le_bytes(bmp[14..18].try_into().unwrap()), 40);
        assert_eq!(i32::from_le_bytes(bmp[18..22].try_into().unwrap()), 3);
        assert_eq!(i32::from_le_bytes(bmp[22..26].try_into().unwrap()), 5);
        assert_eq!(u16::from_le_bytes(bmp[26..28].try_into().unwrap()), 1);
        assert_eq!(u16::from_le_bytes(bmp[28..30].try_into().unwrap()), 32);
        assert_eq!(u32::from_le_bytes(bmp[30..34].try_into().unwrap()), 0);
        assert_eq!(u32::from_le_bytes(bmp[34..38].try_into().unwrap()), 60);
    }

    #[test]
    fn total_length_is_header_plus_pixels() {
        let bmp = encode_bmp(&solid(7, 3, [9, 9, 9, 255])).unwrap();
        assert_eq!(bmp.len(), HEADER_LEN + 7 * 3 * 4);
    }

    #[test]
    fn pixels_are_bgra_bottom_up() {
        // Top row red, bottom row blue.
        let bmp = encode_bmp(&frame(1, 2, vec![255, 0, 0, 255, 0, 0, 255, 255])).unwrap();
        // BMP stores the first row last, so the bottom (blue) row comes first.
        assert_eq!(&bmp[HEADER_LEN..HEADER_LEN + 4], &[255, 0, 0, 0xFF]);
        assert_eq!(&bmp[HEADER_LEN + 4..HEADER_LEN + 8], &[0, 0, 255, 0xFF]);
    }

    #[test]
    fn alpha_is_forced_opaque() {
        let bmp = encode_bmp(&solid(2, 1, [10, 20, 30, 0])).unwrap();
        assert!(bmp[HEADER_LEN + 3..].iter().all(|b| *b == 0xFF));
    }

    #[test]
    fn a_degenerate_frame_is_none() {
        assert!(encode_bmp(&frame(0, 4, Vec::new())).is_none());
        assert!(encode_bmp(&frame(4, 0, Vec::new())).is_none());
    }
}
```

**Test (expect FAIL — `unimplemented!()` panics):**
```bash
cd apps/battle-log-capture/src-tauri && cargo test bmp
```
Expected: 6 failures in `bmp::tests`.

### Edit 1.3: implement the encoder (GREEN)

**File:** `src/bmp.rs`

old_str:
```rust
pub fn encode_bmp(frame: &Frame) -> Option<Vec<u8>> {
    unimplemented!()
}
```

new_str:
```rust
pub fn encode_bmp(frame: &Frame) -> Option<Vec<u8>> {
    if frame.width == 0 || frame.height == 0 {
        return None;
    }
    // width * 4 is always 4-byte aligned at 32bpp, so no row padding is needed.
    let row_bytes = frame.width as usize * 4;
    let pixel_bytes = row_bytes * frame.height as usize;
    let mut out = Vec::with_capacity(HEADER_LEN + pixel_bytes);

    out.extend_from_slice(b"BM");
    out.extend_from_slice(&((HEADER_LEN + pixel_bytes) as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes()); // reserved
    out.extend_from_slice(&(HEADER_LEN as u32).to_le_bytes()); // pixel data offset

    out.extend_from_slice(&(INFO_HEADER_LEN as u32).to_le_bytes());
    out.extend_from_slice(&(frame.width as i32).to_le_bytes());
    // A positive height means rows are stored bottom-up.
    out.extend_from_slice(&(frame.height as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // planes
    out.extend_from_slice(&(BPP as u16).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes()); // BI_RGB, uncompressed
    out.extend_from_slice(&(pixel_bytes as u32).to_le_bytes());
    out.extend_from_slice(&0i32.to_le_bytes()); // x pixels per metre
    out.extend_from_slice(&0i32.to_le_bytes()); // y pixels per metre
    out.extend_from_slice(&0u32.to_le_bytes()); // palette colours used
    out.extend_from_slice(&0u32.to_le_bytes()); // important colours

    let rgba = &frame.rgba;
    // BMP stores the first row last, so walk y in reverse. Pixels are BGRA.
    for y in (0..frame.height as usize).rev() {
        let row = y * row_bytes;
        for px in rgba[row..row + row_bytes].chunks_exact(4) {
            out.push(px[2]); // B
            out.push(px[1]); // G
            out.push(px[0]); // R
            out.push(0xFF); // A, forced opaque
        }
    }
    Some(out)
}
```

**Test (expect PASS):**
```bash
cargo test bmp
```
Expected: `6 passed; 0 failed`.

### Commit
```bash
git add src/lib.rs src/bmp.rs
git commit -m "feat(capture): add uncompressed BMP encoder for Vision input"
```

---

## Task 2: Routing Vision input through the encoder

**Files:** `src/platform/ocr.rs`

### Edit 2.1: swap the PNG imports for the encoder

**File:** `src/platform/ocr.rs`

old_str:
```rust
#[cfg(target_os = "macos")]
use std::io::Cursor;

#[cfg(target_os = "macos")]
use image::{ImageFormat, RgbaImage};
#[cfg(target_os = "macos")]
use objc2::runtime::AnyObject;
```

new_str:
```rust
#[cfg(target_os = "macos")]
use objc2::runtime::AnyObject;
```

### Edit 2.2: import the encoder

**File:** `src/platform/ocr.rs`

old_str:
```rust
use crate::ports::{Frame, TextMatch, TextRecognizer};
```

new_str:
```rust
#[cfg(target_os = "macos")]
use crate::bmp::encode_bmp;
use crate::ports::{Frame, TextMatch, TextRecognizer};
```

### Edit 2.3: encode as BMP instead of PNG

**File:** `src/platform/ocr.rs`

old_str:
```rust
        // Encode the raw RGBA frame as PNG so Vision can decode it.
        let Some(rgba) = RgbaImage::from_raw(frame.width, frame.height, frame.rgba.clone()) else {
            return Vec::new();
        };
        let mut png = Vec::new();
        if rgba.write_to(&mut Cursor::new(&mut png), ImageFormat::Png).is_err() {
            return Vec::new();
        }

        let data = NSData::with_bytes(&png);
```

new_str:
```rust
        // Uncompressed BMP: the old PNG round-trip deflated every crop on every
        // poll, which dominated the poll's cost.
        let Some(bmp) = encode_bmp(frame) else {
            return Vec::new();
        };

        let data = NSData::with_bytes(&bmp);
```

**Test (expect PASS — 122 + 6):**
```bash
cargo test
```
Expected: `122 passed` for the lib plus the 6 new `bmp` tests, `0 failed`.
An unused-import or missing-import error here means Edit 2.1/2.2 was missed.

### Commit
```bash
git add src/platform/ocr.rs
git commit -m "perf(capture): hand Vision uncompressed BMP instead of a PNG round-trip"
```

---

## Task 3: Widening the bench to candidate bands

**Files:** `examples/bench_region.rs`

### Edit 3.1: add a median helper

**File:** `examples/bench_region.rs`

old_str:
```rust
fn main() {
```

new_str:
```rust
/// Median of 5 OCR calls, in milliseconds.
fn median_ms(ocr: &VisionTextRecognizer, frame: &Frame, needles: &[String]) -> f64 {
    let mut t = vec![];
    for _ in 0..5 {
        let s = Instant::now();
        let _ = ocr.find_text(frame, needles);
        t.push(s.elapsed().as_secs_f64() * 1000.0);
    }
    t.sort_by(|a, b| a.partial_cmp(b).unwrap());
    t[2]
}

fn main() {
```

### Edit 3.2: reuse the helper and time candidate bands

**File:** `examples/bench_region.rs`

old_str:
```rust
    // full frame
    let mut t1 = vec![];
    for _ in 0..5 { let t = Instant::now(); let _ = ocr.find_text(&frame, &needles); t1.push(t.elapsed().as_secs_f64()*1000.0); }
    t1.sort_by(|a,b| a.partial_cmp(b).unwrap());
    println!("full-frame ocr:    median {:.1} ms", t1[2]);

    // region only
    let mut t2 = vec![];
    for _ in 0..5 { let t = Instant::now(); let _ = ocr.find_text(&region, &needles); t2.push(t.elapsed().as_secs_f64()*1000.0); }
    t2.sort_by(|a,b| a.partial_cmp(b).unwrap());
    println!("region-only ocr:   median {:.1} ms", t2[2]);
    println!("region match: {:?}", ocr.find_text(&region, &needles).len());
    println!("full   match: {:?}", ocr.find_text(&frame, &needles).len());
}
```

new_str:
```rust
    println!("full-frame ocr:    median {:.1} ms", median_ms(&ocr, &frame, &needles));
    println!("region-only ocr:   median {:.1} ms", median_ms(&ocr, &region, &needles));
    println!("region match: {:?}", ocr.find_text(&region, &needles).len());
    println!("full   match: {:?}", ocr.find_text(&frame, &needles).len());

    // Candidate sweep bands: the safety net the engine uses instead of a
    // whole-frame OCR. All three cover the measured tab box (x 0.43-0.58,
    // y 0.76-0.86); pick the cheapest that keeps the margin you want.
    for (name, r) in [
        ("band-tight  x0.30-0.70 y0.70-0.92", (0.30, 0.70, 0.70, 0.92)),
        ("band-medium x0.20-0.80 y0.65-0.95", (0.20, 0.65, 0.80, 0.95)),
        ("band-wide   x0.00-1.00 y0.60-1.00", (0.00, 0.60, 1.00, 1.00)),
    ] {
        let c = crop(&frame, r.0, r.1, r.2, r.3);
        println!("{}: {}x{} ocr median {:.1} ms", name, c.width, c.height, median_ms(&ocr, &c, &needles));
    }
}
```

**Test (expect PASS):**
```bash
cargo build --example bench_region
```
Expected: compiles clean. The bench itself needs a live game window, so a
`no window` print is an acceptable result here — Task 10 runs it for real.

### Commit
```bash
git add examples/bench_region.rs
git commit -m "chore(capture): bench candidate sweep bands against the region"
```

---

## Task 4: Declaring the sweep band rect

**Files:** `src/buttons.rs`

### Edit 4.1: add the region constructor

**File:** `src/buttons.rs`

old_str:
```rust
pub fn battle_log_region() -> RelativeRect {
    RelativeRect { x0: 0.43, y0: 0.76, x1: 0.58, y1: 0.86 }
}
```

new_str:
```rust
pub fn battle_log_region() -> RelativeRect {
    RelativeRect { x0: 0.43, y0: 0.76, x1: 0.58, y1: 0.86 }
}

/// Safety-net region for the results-screen Battle Log tab, as fractions of the
/// captured frame. Used by the periodic sweep in place of a whole-frame OCR:
/// the measured tab box sits at x 0.43-0.58, y 0.76-0.86 and the open drawer's
/// header tab sits near y 0.06, so a lower band covers tab drift while still
/// excluding the drawer. Values pending live measurement.
pub fn battle_log_sweep_region() -> RelativeRect {
    RelativeRect { x0: 0.20, y0: 0.65, x1: 0.80, y1: 0.95 }
}
```

### Edit 4.2: add the band tests

**File:** `src/buttons.rs`

old_str:
```rust
    #[test]
    fn every_locale_has_all_labels() {
```

new_str:
```rust
    #[test]
    fn sweep_band_contains_the_measured_tab_box() {
        let tab = battle_log_region();
        let band = battle_log_sweep_region();
        assert!(band.x0 <= tab.x0 && band.x1 >= tab.x1);
        assert!(band.y0 <= tab.y0 && band.y1 >= tab.y1);
    }

    #[test]
    fn sweep_band_excludes_the_drawer_header() {
        // The open drawer's own "Battle Log" title renders near the top of the
        // window (~y 0.06); the band must start well below it.
        assert!(battle_log_sweep_region().y0 > 0.5);
    }

    #[test]
    fn sweep_band_is_far_smaller_than_the_frame() {
        let band = battle_log_sweep_region();
        let area = (band.x1 - band.x0) * (band.y1 - band.y0);
        assert!(area < 0.25, "band covers {:.1}% of the frame", area * 100.0);
    }

    #[test]
    fn every_locale_has_all_labels() {
```

**Test (expect PASS):**
```bash
cargo test buttons
```
Expected: `3 passed` for the new tests, `0 failed`.

### Commit
```bash
git add src/buttons.rs
git commit -m "feat(capture): add a lower-band sweep region for the results tab"
```

---

## Task 5: Sweeping a band instead of the frame

**Files:** `src/detection.rs`

### Edit 5.1: import the sweep region

**File:** `src/detection.rs`

old_str:
```rust
use crate::buttons::{battle_log_needles, battle_log_region, continue_needles, continue_region, drawer_title_region};
```

new_str:
```rust
use crate::buttons::{
    battle_log_needles, battle_log_region, battle_log_sweep_region, continue_needles, continue_region,
    drawer_title_region,
};
```

### Edit 5.2: rename the trait parameter and document it

**File:** `src/detection.rs`

old_str:
```rust
    /// The results-screen Battle Log tab is visible.
    fn tab_visible(&self, frame: &Frame, full_sweep: bool) -> bool;
```

new_str:
```rust
    /// The results-screen Battle Log tab is visible. `sweep` widens the check
    /// from the measured region to `battle_log_sweep_region`, as a safety net
    /// against the tab rendering somewhere new.
    fn tab_visible(&self, frame: &Frame, sweep: bool) -> bool;
```

### Edit 5.3: crop to the band and offset the matches

**File:** `src/detection.rs`

old_str:
    fn tab_visible(&self, frame: &Frame, full_sweep: bool) -> bool {
        if full_sweep {
            // Safety net in case the tab ever renders outside its measured region.
            return self
                .ocr
                .find_text(frame, &battle_log_needles())
                .iter()
                .any(|m| is_results_screen_tab(m, frame));
        }
        self.region_has_battle_log(frame, battle_log_region())
    }

new_str:
    fn tab_visible(&self, frame: &Frame, sweep: bool) -> bool {
        if sweep {
            // Safety net in case the tab ever renders outside its measured
            // region. Cropping to the band means matches come back in
            // crop-local coordinates, so they must be offset by the crop
            // origin before the y-threshold test — without this a match is
            // judged at the wrong row.
            let Some(crop) = crop_frame(frame, battle_log_sweep_region()) else {
                return false;
            };
            return self.ocr.find_text(&crop.frame, &battle_log_needles()).iter().any(|m| {
                let in_frame = TextMatch { x: m.x + crop.origin_x, y: m.y + crop.origin_y, ..m.clone() };
                is_results_screen_tab(&in_frame, frame)
            });
        }
        self.region_has_battle_log(frame, battle_log_region())
    }

### Edit 5.4: add a band-origin helper to the tests

**File:** `src/detection.rs`

old_str:
```rust
    fn label(text: &str, y: u32) -> TextMatch {
        TextMatch { text: text.into(), x: 100, y, width: 20, height: 4 }
    }
```

new_str:
```rust
    fn label(text: &str, y: u32) -> TextMatch {
        TextMatch { text: text.into(), x: 100, y, width: 20, height: 4 }
    }

    fn band_origin(frame: &Frame) -> (u32, u32) {
        let crop = crop_frame(frame, battle_log_sweep_region()).unwrap();
        (crop.origin_x, crop.origin_y)
    }
```

### Edit 5.5: replace the full-frame sweep test

**File:** `src/detection.rs`

old_str:
```rust
    #[test]
    fn full_sweep_rejects_the_drawer_header_tab() {
        assert!(!OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 5)])).tab_visible(&frame(), true));
        assert!(OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 120)])).tab_visible(&frame(), true));
    }
```

new_str:
```rust
    #[test]
    fn sweep_offsets_matches_by_the_crop_origin() {
        let frame = frame();
        // Band origin in a 256x150 frame is (round(0.20*256), round(0.65*150)).
        assert_eq!(band_origin(&frame), (51, 98));
        // A match at crop-local y=5 is really at y=103. Un-offset it would be
        // judged at y=5 and rejected as a drawer header, so this fails if the
        // crop-origin correction is dropped.
        assert!(!is_results_screen_tab(&label("Battle Log", 5), &frame));
        assert!(OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 5)])).tab_visible(&frame, true));
    }

    #[test]
    fn sweep_without_matches_is_false() {
        assert!(!OcrResultsProbe::new(FixedOcr(Vec::new())).tab_visible(&frame(), true));
    }

    #[test]
    fn a_degenerate_frame_is_not_swept_as_present() {
        let empty = Frame { width: 0, height: 0, rgba: Vec::new() };
        assert!(!OcrResultsProbe::new(FixedOcr(vec![label("Battle Log", 5)])).tab_visible(&empty, true));
    }
```

### Test (expect PASS — full suite):
```bash
cargo test
```
Expected: `0 failed`. In particular
`detection::tests::sweep_offsets_matches_by_the_crop_origin` must pass; if it
fails, Edit 5.3's origin offset is missing or wrong.

### Commit
```bash
git add src/detection.rs
git commit -m "perf(capture): sweep a lower band instead of the whole frame"
```

---

## Task 6: Renaming the cadence constant

**Files:** `src/engine.rs`

### Edit 6.1: correct the stale poll-cost comment

**File:** `src/engine.rs`

old_str:
```rust
/// Sleep between polls while the game window exists. A release-build poll does
/// ~100ms of find + capture + region OCR, so results show ~150ms after the label.
const POLL_FAST_MS: u64 = 50;
```

new_str:
```rust
/// Sleep between polls while the game window exists. Measured on a 2560x1496
/// capture: the region OCR is ~23ms in release (~96ms in debug, most of which
/// was a PNG deflate pass that no longer happens), plus window lookup and
/// capture. Results therefore show roughly one poll period after the label.
const POLL_FAST_MS: u64 = 50;
```

### Edit 6.2: rename and re-document the sweep constant

**File:** `src/engine.rs`

old_str:
```rust
/// Every Nth poll sweeps the whole frame for the results tab instead of its region.
const FULL_FRAME_SWEEP_EVERY: u32 = 15;
```

new_str:
```rust
/// Every Nth poll widens the results-tab check to `battle_log_sweep_region`
/// instead of its measured region, as a safety net against the tab rendering
/// somewhere new. A band, not the whole frame: the old whole-frame sweep cost
/// ~232ms in release against ~23ms for the region.
const SWEEP_EVERY: u32 = 15;
```

### Edit 6.3: update the call site

**File:** `src/engine.rs`

old_str:
            let full_sweep = self.polls % FULL_FRAME_SWEEP_EVERY == 0;
            let tab_visible = probe.tab_visible(&frame, full_sweep);

new_str:
            let sweep = self.polls % SWEEP_EVERY == 0;
            let tab_visible = probe.tab_visible(&frame, sweep);

### Edit 6.4: rename the parameter in the test probe

**File:** `src/engine.rs`

old_str:
        fn tab_visible(&self, _frame: &Frame, _full_sweep: bool) -> bool {

new_str:
        fn tab_visible(&self, _frame: &Frame, _sweep: bool) -> bool {

**Test (expect PASS):**
```bash
cargo test
```
Expected: `0 failed`, `0 warnings` about an unused `FULL_FRAME_SWEEP_EVERY`.

### Commit
```bash
git add src/engine.rs
git commit -m "refactor(capture): rename the sweep cadence constant and refresh its comment"
```

---

## Task 7: Reclaiming the `image` dependency

**Files:** `Cargo.toml`

`grep` confirms `image` is referenced only by `src/platform/ocr.rs`, which Task 2
rewrote. `xcap` still pulls it in transitively, so removing the direct entry only
stops this crate importing it by name.

### Edit 7.1: drop the direct dependency

**File:** `Cargo.toml`

old_str:
```toml
xcap = "0.9"
image = "0.25"
```

new_str:
```toml
xcap = "0.9"
```

**Test (expect PASS):**
```bash
cargo build && cargo test
```
Expected: clean build, `0 failed`. A `cannot find crate image` error means
something outside `ocr.rs` still imports it — re-add the entry and note which
file in the commit.

### Commit
```bash
git add Cargo.toml
git commit -m "chore(capture): drop the now-unused direct image dependency"
```

---

## Task 8: Documenting how to run it

**Files:** `apps/battle-log-capture/README.md` (new file, complete contents)

```markdown
# Battle Log Capture

A Tauri desktop app that watches the Pokémon TCG Live window, spots the match
results screen, and saves your battle log to `~/.ptcgl-battle-logs`. It only
reads the screen — nothing is clicked in the game.

## Build the UI first

`tauri.conf.json` points `frontendDist` at `../ui/dist`, which is build output
and is not checked in. A fresh clone (or a fresh git worktree) has no `dist`, and
`cargo build` fails inside `generate_context!` with a message that does not
mention the UI. Always:

```bash
pnpm --filter battle-log-capture-ui build
```

## Run

Playing — release is 4-9x faster than debug on the detection poll:

```bash
cd apps/battle-log-capture/src-tauri && cargo run --release
```

Developing:

```bash
cd apps/battle-log-capture/src-tauri && cargo run
```

## macOS permissions

Screen Recording (to read the window) and Accessibility are requested on first
run and are attributed to the terminal you launched from — a terminal restart
may be needed for the prompt to appear.

## Tests

```bash
cd apps/battle-log-capture/src-tauri && cargo test
```

## Bench

`cargo run --release --example bench_region` times the detection OCR against a
live game window. It needs the game open; it prints `no window` otherwise.
```

### Commit
```bash
git add apps/battle-log-capture/README.md
git commit -m "docs(capture): document the UI build prerequisite and run modes"
```

---

## Task 9: Recording before/after numbers

**Files:** none (measurement only; results go in the commit message / PR body)

```bash
export CARGO_TARGET_DIR=/Users/chris/Code/Personal/pokedojo.pro/apps/battle-log-capture/src-tauri/target
cd apps/battle-log-capture/src-tauri
cargo test
cargo run --release --example bench_region
```

Expected: `cargo test` reports `0 failed`; the bench prints region-only and
band medians. Record the region-only median against the pre-change baseline of
**96.2ms debug / 23.1ms release** and the full-frame median against
**2104.5ms / 231.6ms**.

**Report deltas, not absolutes.** The harness calls `XcapFrameCapturer`, which
re-enumerates all windows (the engine's `XcapGame` does not), so its absolute
numbers overstate production cost.

---

## Task 10: Tuning from the live client — USER-GATED

**Blocked on:** PTCG Live open, and a match actually played. Do not start until
the user is ready.

1. Run `cargo run --release --example bench_region` during a match and record the
   three band medians from Task 3.
2. If `band-medium` is not comfortably cheaper than `band-wide`, keep the tighter
   rect; otherwise widen `battle_log_sweep_region` to `band-wide` and re-run
   `cargo test buttons`.
3. Decide `RecognitionLevel` from those numbers: if the band is a large share of
   the poll, switch `VNRequestTextRecognitionLevel::Accurate` to `Fast` in
   `src/platform/ocr.rs` and confirm the tab still matches on a real results
   screen. Keep `Accurate` for the small measured region either way.
4. Play one full match end to end. Confirm the results screen is detected, the
   Continue shield appears, and the log lands in `~/.ptcgl-battle-logs`.
5. Update the "Values pending live measurement" comment on
   `battle_log_sweep_region` with the measured basis, and the poll-cost comment
   in `src/engine.rs` if the numbers moved.

### Commit
```bash
git add src/buttons.rs src/engine.rs src/platform/ocr.rs
git commit -m "perf(capture): set the sweep band from live measurement"
```

---

## Self-review

- [x] Pass 1 approved before Pass 2
- [x] Every edited file read: `lib.rs`, `bmp.rs` (new), `ocr.rs`, `buttons.rs`,
      `detection.rs`, `engine.rs`, `coords.rs` (for `Crop`/`RelativeRect`),
      `bench_region.rs`, `Cargo.toml`
- [x] `old_str` copied verbatim from source
- [x] No placeholders in `new_str`; the only `unimplemented!()` is the deliberate
      RED state in Task 1, replaced by Edit 1.3
- [x] Signature change (`full_sweep` → `sweep`) updated at every call site:
      `detection.rs` trait + impl, `engine.rs` poll + test probe
- [x] Tasks ordered by dependency; each 2-5 minutes
- [x] Conventional commits
- [x] Covers all 8 spec tasks — spec 1/2 → Tasks 1-2, spec 3 → Task 3,
      spec 5 → Tasks 4-5, spec 6 → Task 8, spec 4 → Task 10 step 3,
      spec 7 → Task 7, spec 8 → Task 10 step 4

### Known deviation from the spec, deliberate

The spec's Task 5 said to re-point `full_sweep_rejects_the_drawer_header_tab` at
the band. On inspection that test cannot be preserved in spirit: the band starts
at y 0.65, so **every** match inside it already clears `is_results_screen_tab`'s
y ≥ 0.40 threshold — the threshold no longer discriminates, and the band does
that work instead. So Edit 5.5 replaces it with a test that pins the *coordinate
offset* (the actual regression risk), and the drawer-rejection guarantee moves to
`buttons.rs` as `sweep_band_excludes_the_drawer_header` (Edit 4.2).
