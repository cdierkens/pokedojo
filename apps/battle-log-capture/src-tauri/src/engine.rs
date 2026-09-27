use std::path::PathBuf;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use tracing::{debug, error, info, warn};

use crate::buttons::{
    battle_log_needles, battle_log_region, close_icon, confirm_needles, export_copied_needles,
    export_icon, RelativePoint,
};
use crate::coords::{crop_frame, frame_to_point_scale, rect_center, window_to_screen, Point};
use crate::dedupe::SeenHashes;
use crate::events::CaptureStatus;
use crate::gate::looks_like_battle_log;
use crate::platform::clipboard::ArboardClipboard;
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::input::{EnigoInput, MacWindowActivator};
use crate::platform::ocr::VisionTextRecognizer;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::store::FsLogStore;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{
    ClipboardReader, Frame, FrameCapturer, InputController, LogStore, ScreenCaptureAccess, TextMatch,
    TextRecognizer, WindowActivator, WindowInfo, WindowProvider,
};
use crate::settings;
use crate::state::{next, CaptureEvent, CaptureState};

/// How long to wait for the next UI element to appear after a click before
/// giving up on the current step and rescanning.
const STEP_TIMEOUT_SECS: u64 = 8;
/// Poll interval between frames. OCR is heavier than template matching, so a
/// sub-second cadence is enough to feel instant.
const POLL_MS: u64 = 600;
/// Faster poll used while watching and while a capture step is transient: the
/// short-lived "Export Copied!" toast lives ~400-600ms, and while watching we
/// only OCR a small region (~60ms) so a tight cadence is still cheap. This is
/// what lets us catch the results screen before the player reaches Continue.
const POLL_FAST_MS: u64 = 120;
/// Every Nth watch poll we sweep the whole frame instead of the small region, as
/// a safety net in case the Battle Log tab ever renders outside its measured
/// region (different locale layout, resized window).
const FULL_FRAME_SWEEP_EVERY: u32 = 15;
/// Tauri event emitted on every state transition.
const CAPTURE_STATUS_EVENT: &str = "capture-status";
/// macOS process name of the game window, used to focus it before clicking.
const GAME_PROCESS_NAME: &str = "Pokemon TCG Live";
/// Settle time after raising the game window, before the synthesized click.
const FOCUS_SETTLE_MS: u64 = 250;
/// Time to let the Battle Log drawer finish opening before clicking its icon.
const DRAWER_SETTLE_MS: u64 = 900;
/// Time to let the confirm dialog settle before dismissing it.
const DIALOG_SETTLE_MS: u64 = 500;
/// Grace period after a capture before we start looking for the results screen
/// to clear, so the drawer dismissal animation is not read as "screen gone".
const REARM_DELAY_MS: u64 = 1500;
/// Consecutive polls that must show no Battle Log tab before re-arming.
const REARM_CLEAR_POLLS: u32 = 3;

/// Background capture loop. Two-stage OCR flow: recognize the localized
/// "Battle Log" control on the results screen and click it to open the log
/// panel, then recognize the "Export" button in the panel and click it to copy
/// the log to the clipboard.
pub fn run(app: AppHandle) {
    let settings = settings::load();
    let output_dir = PathBuf::from(&settings.output_dir);

    let window_provider = XcapWindowProvider::new(crate::title::GAME_TITLE_HINT);
    let frame_capturer = XcapFrameCapturer;
    let text_recognizer = VisionTextRecognizer;
    let input = EnigoInput;
    let activator = MacWindowActivator;
    let clipboard = ArboardClipboard;
    let store = FsLogStore::new(output_dir.clone());
    let mut seen = SeenHashes::new();

    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;

    let mut state = CaptureState::Idle;
    let mut step_at: Option<Instant> = None;
    let mut results_clear_polls: u32 = 0;
    let mut watch_polls: u32 = 0;

    loop {
        if !screen_access.is_authorized() {
            if !permission_requested {
                screen_access.request();
                permission_requested = true;
            }
            advance(&app, &mut state, CaptureEvent::PermissionDenied, "Screen Recording permission required", Some("grant access in System Settings > Privacy & Security > Screen Recording".to_string()));
            std::thread::sleep(Duration::from_secs(5));
            continue;
        }
        permission_requested = false;

        // Passive safety net: if a battle log is sitting on the clipboard — the
        // user clicked Export manually, or the OCR click flow missed — capture
        // it here regardless of state. Hash dedupe makes repeats no-ops.
        capture_clipboard(&clipboard, &store, &mut seen);

        let Some(window) = window_provider.find_game_window() else {
            advance(&app, &mut state, CaptureEvent::WindowLost, "Waiting for game window", None);
            std::thread::sleep(Duration::from_secs(1));
            continue;
        };

        advance(&app, &mut state, CaptureEvent::WindowFound, "Game window found", Some(window.title.clone()));

        let Some(frame) = frame_capturer.capture(&window) else {
            std::thread::sleep(Duration::from_secs(1));
            continue;
        };

        match state {
            CaptureState::Watching => {
                // The Battle Log tab is the earliest reliable signal that a
                // match has ended — every other result string (the reason
                // lines, the victory/defeat banner) renders on the same results
                // screen, so there is no usable pre-results signal to arm on.
                //
                // The tab renders at a fixed spot on the results screen, so we
                // OCR only that small region (~60ms) instead of the whole frame
                // (~260ms) and can poll fast enough to beat the player's
                // Continue click. Every FULL_FRAME_SWEEP_EVERY polls we fall
                // back to a full-frame sweep, so a layout change can never make
                // us miss the tab permanently.
                watch_polls = watch_polls.wrapping_add(1);
                let needles = battle_log_needles();
                let full_sweep = watch_polls % FULL_FRAME_SWEEP_EVERY == 0;
                let mut hit: Option<TextMatch> = None;
                if full_sweep {
                    hit = text_recognizer.find_text(&frame, &needles).into_iter().next();
                } else if let Some(crop) = crop_frame(&frame, battle_log_region()) {
                    if let Some(m) = text_recognizer.find_text(&crop.frame, &needles).into_iter().next() {
                        // Map the region-local match back to full-frame pixels.
                        hit = Some(TextMatch {
                            x: m.x + crop.origin_x,
                            y: m.y + crop.origin_y,
                            ..m
                        });
                    }
                }
                if let Some(m) = hit {
                    log_match("Battle Log", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::LogTabFound, "Results screen detected", Some(detail));
                    let (cx, cy) = click_point(&window, &frame, &m);
                    if click_at(&activator, &input, cx, cy).is_ok() {
                        advance(&app, &mut state, CaptureEvent::LogTabClicked, "Battle Log clicked", Some(format!("({}, {})", cx, cy)));
                        step_at = Some(Instant::now());
                    }
                }
            }
            CaptureState::PanelOpened => {
                // Export is an icon-only control, so it cannot be found by OCR.
                // The window is fixed-size, so click it at its measured relative
                // position once the drawer has had a moment to open.
                if let Some(t) = step_at {
                    if t.elapsed() >= Duration::from_millis(DRAWER_SETTLE_MS) {
                        let (cx, cy) = relative_click(&window, &export_icon());
                        info!(label = "Export icon", click_x = cx, click_y = cy, "clicking fixed-position Export icon");
                        advance(&app, &mut state, CaptureEvent::ExportFound, "Export icon targeted", Some(format!("({}, {})", cx, cy)));
                        if click_at(&activator, &input, cx, cy).is_ok() {
                            advance(&app, &mut state, CaptureEvent::ExportClicked, "Export clicked", Some(format!("({}, {})", cx, cy)));
                            step_at = Some(Instant::now());
                        }
                    }
                }
            }
            CaptureState::ExportPressed => {
                // The clipboard is ground truth and updates the instant Export
                // is clicked, so read it aggressively (~120ms) rather than
                // waiting for the short-lived "Export Copied!" toast, which is
                // easy to miss and previously cost ~18s. The toast and a
                // possible Confirm dialog are still handled as secondary
                // signals.
                if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                    advance(&app, &mut state, CaptureEvent::ConfirmFound, "Battle log on clipboard", Some(path.clone()));
                    finish_capture(&app, &activator, &input, &window, &clipboard, &store, &mut seen, &mut state, &mut step_at, Some(path));
                } else if let Some(m) = text_recognizer.find_text_containing(&frame, &export_copied_needles()).into_iter().next() {
                    log_match("Export Copied!", &m, &window, &frame);
                    finish_capture(&app, &activator, &input, &window, &clipboard, &store, &mut seen, &mut state, &mut step_at, None);
                } else if let Some(m) = text_recognizer.find_text(&frame, &confirm_needles()).into_iter().next() {
                    log_match("Confirm", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::ConfirmFound, "Confirm dialog found", Some(detail));
                    let (cx, cy) = click_point(&window, &frame, &m);
                    if click_at(&activator, &input, cx, cy).is_ok() {
                        advance(&app, &mut state, CaptureEvent::ConfirmClicked, "Confirm clicked", Some(format!("({}, {})", cx, cy)));
                        step_at = Some(Instant::now());
                    }
                } else if let Some(t) = step_at {
                    // Clipboard empty, no toast, no confirm within the step
                    // timeout — give up on this attempt rather than spin
                    // forever. The passive clipboard poll at the top of the
                    // loop still captures the log if it lands late.
                    if t.elapsed() > Duration::from_secs(STEP_TIMEOUT_SECS) {
                        warn!("export produced no clipboard log, toast, or confirm; resetting to watching");
                        reset_to_watching(&mut state, &mut step_at);
                    }
                }
            }
            CaptureState::ConfirmPressed => {
                // A real confirm dialog was dismissed; finish the sequence.
                if let Some(t) = step_at {
                    if t.elapsed() >= Duration::from_millis(DIALOG_SETTLE_MS) {
                        finish_capture(&app, &activator, &input, &window, &clipboard, &store, &mut seen, &mut state, &mut step_at, None);
                    }
                }
            }
            CaptureState::AwaitingNextMatch => {
                // Idle after a capture. Re-arm only once the results screen is
                // actually gone, so we never re-click the Battle Log tab (or
                // steal focus) while the player is still looking at it. Require
                // a few consecutive clear reads so a mid-animation frame can't
                // re-arm us early.
                if text_recognizer.find_text(&frame, &battle_log_needles()).is_empty() {
                    results_clear_polls += 1;
                    if results_clear_polls >= REARM_CLEAR_POLLS {
                        results_clear_polls = 0;
                        advance(&app, &mut state, CaptureEvent::ResultsScreenDismissed, "Results screen dismissed; armed for the next match", None);
                    }
                } else {
                    results_clear_polls = 0;
                }
            }
            _ => {}
        }

        // A step that never found its next element within the timeout falls
        // back to scanning for the Battle Log tab again. This covers both the
        // transient `*Detected` states (click never landed) and the `*Opened`/
        // `*Pressed` states (next needle never appeared). `AwaitingNextMatch`
        // is deliberately excluded: it is a resting state, not a step in
        // progress, and must not be reset by a timeout.
        if !matches!(state, CaptureState::AwaitingNextMatch) {
            if let Some(t) = step_at {
                if t.elapsed() > Duration::from_secs(STEP_TIMEOUT_SECS) {
                    warn!(state = %state, "capture step timed out; returning to Watching");
                    reset_to_watching(&mut state, &mut step_at);
                }
            }
        }

        // Poll fast whenever something transient is in flight, and while
        // watching (the region-only OCR is cheap enough to poll aggressively so
        // we catch the results screen before the player clicks Continue).
        // Otherwise idle slowly.
        let transient = matches!(
            state,
            CaptureState::Watching
                | CaptureState::LogTabDetected
                | CaptureState::PanelOpened
                | CaptureState::ExportDetected
                | CaptureState::ExportPressed
                | CaptureState::ConfirmDetected
                | CaptureState::ConfirmPressed
                | CaptureState::CloseDetected
        );
        let poll = if transient { POLL_FAST_MS } else { POLL_MS };
        std::thread::sleep(Duration::from_millis(poll));
    }
}

fn log_match(label: &str, m: &TextMatch, window: &WindowInfo, frame: &Frame) {
    let (cx, cy) = click_point(window, frame, m);
    info!(label, text = %m.text, x = m.x, y = m.y, w = m.width, h = m.height, click_x = cx, click_y = cy, frame_w = frame.width, win_w = window.width, scale = frame_to_point_scale(frame.width, window.width), "button found");
}

/// Resolve a window-relative fraction (for an icon-only control) to absolute
/// screen coordinates. Uses the window's point geometry, so it is independent
/// of the captured frame's pixel density.
fn relative_click(window: &WindowInfo, p: &RelativePoint) -> (i32, i32) {
    let local = Point {
        x: (window.width as f32 * p.x_frac).round() as i32,
        y: (window.height as f32 * p.y_frac).round() as i32,
    };
    let screen = window_to_screen(Point { x: window.x, y: window.y }, local);
    (screen.x, screen.y)
}

/// Focus the game window, then synthesize a click at absolute screen coords.
fn click_at(activator: &MacWindowActivator, input: &EnigoInput, x: i32, y: i32) -> Result<(), String> {
    if let Err(e) = activator.activate_game(GAME_PROCESS_NAME) {
        warn!("failed to focus game window: {e}");
    }
    std::thread::sleep(Duration::from_millis(FOCUS_SETTLE_MS));
    input.click(x, y)
}

fn reset_to_watching(state: &mut CaptureState, step_at: &mut Option<Instant>) {
    *state = CaptureState::Watching;
    *step_at = None;
}

/// Complete the sequence: dismiss the Battle Log drawer via its close icon,
/// save the log that Export put on the clipboard, then cool down.
#[allow(clippy::too_many_arguments)]
fn finish_capture(
    app: &AppHandle,
    activator: &MacWindowActivator,
    input: &EnigoInput,
    window: &WindowInfo,
    clipboard: &ArboardClipboard,
    store: &FsLogStore,
    seen: &mut SeenHashes,
    state: &mut CaptureState,
    step_at: &mut Option<Instant>,
    saved: Option<String>,
) {
    let (cx, cy) = relative_click(window, &close_icon());
    info!(label = "Close icon", click_x = cx, click_y = cy, "dismissing Battle Log drawer");
    if click_at(activator, input, cx, cy).is_ok() {
        advance(app, state, CaptureEvent::CloseFound, "Close icon targeted", Some(format!("({}, {})", cx, cy)));
        advance(app, state, CaptureEvent::CloseClicked, "Close clicked", Some(format!("({}, {})", cx, cy)));
    }
    // The log may already have been saved by the caller's clipboard read.
    let path = match saved {
        Some(p) => Some(p),
        None => capture_clipboard(clipboard, store, seen),
    };
    if let Some(path) = path {
        advance(app, state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
        std::thread::sleep(Duration::from_millis(REARM_DELAY_MS));
        // Stay idle on the results screen until the player dismisses it, so we
        // never re-capture the same log or keep yanking the window forward.
        advance(app, state, CaptureEvent::CooldownElapsed, "Waiting for the results screen to be dismissed", None);
        *state = CaptureState::AwaitingNextMatch;
    } else {
        reset_to_watching(state, step_at);
    }
    *step_at = None;
}

/// Reads the clipboard, validates it looks like a battle log, dedupes, and
/// saves it. Returns the saved file path, or None if nothing was saved.
fn capture_clipboard(clipboard: &ArboardClipboard, store: &FsLogStore, seen: &mut SeenHashes) -> Option<String> {
    match clipboard.read_text() {
        Some(text) if looks_like_battle_log(&text) => {
            if seen.insert(&text) {
                match store.save(&text) {
                    Ok(path) => {
                        info!(path = %path, "battle log saved");
                        Some(path)
                    }
                    Err(e) => {
                        error!("failed to save battle log: {e}");
                        None
                    }
                }
            } else {
                debug!("duplicate battle log ignored");
                None
            }
        }
        Some(_) => {
            debug!("clipboard text is not a battle log");
            None
        }
        None => {
            debug!("clipboard is empty");
            None
        }
    }
}

/// Advances the state machine, and on an actual transition logs it and emits a
/// `capture-status` event to the frontend.
fn advance(app: &AppHandle, state: &mut CaptureState, event: CaptureEvent, message: &str, detail: Option<String>) {
    let next_state = next(*state, event);
    if next_state == *state {
        return;
    }
    *state = next_state;
    let status = CaptureStatus::new(next_state, message, detail);
    match event {
        CaptureEvent::WindowLost | CaptureEvent::PermissionDenied => warn!(state = %status.state, "{}", status.message),
        _ => info!(state = %status.state, detail = status.detail.as_deref().unwrap_or(""), "{}", status.message),
    }
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        error!("failed to emit capture-status event: {e}");
    }
}

fn click_point(window: &WindowInfo, frame: &Frame, m: &TextMatch) -> (i32, i32) {
    // OCR coordinates are in captured-frame pixels; window geometry and click
    // targets are in points. On a Retina capture the frame is 2x, so divide
    // before offsetting by the window origin.
    let scale = frame_to_point_scale(frame.width, window.width);
    let center_px = rect_center(Point { x: m.x as i32, y: m.y as i32 }, (m.width, m.height));
    let center_pt = Point {
        x: (center_px.x as f32 / scale).round() as i32,
        y: (center_px.y as f32 / scale).round() as i32,
    };
    let screen = window_to_screen(Point { x: window.x, y: window.y }, center_pt);
    (screen.x, screen.y)
}