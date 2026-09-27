use std::path::PathBuf;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use tracing::{debug, error, info, warn};

use crate::buttons::{battle_log_needles, close_needles, confirm_needles, export_needles};
use crate::coords::{frame_to_point_scale, rect_center, window_to_screen, Point};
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

/// Cooldown after a successful capture before scanning again.
const COOLDOWN_SECS: u64 = 30;
/// How long to wait for the next UI element to appear after a click before
/// giving up on the current step and rescanning.
const STEP_TIMEOUT_SECS: u64 = 8;
/// Poll interval between frames. OCR is heavier than template matching, so a
/// sub-second cadence is enough to feel instant.
const POLL_MS: u64 = 600;
/// Tauri event emitted on every state transition.
const CAPTURE_STATUS_EVENT: &str = "capture-status";
/// macOS process name of the game window, used to focus it before clicking.
const GAME_PROCESS_NAME: &str = "Pokemon TCG Live";
/// Settle time after raising the game window, before the synthesized click.
const FOCUS_SETTLE_MS: u64 = 250;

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
                if let Some(m) = text_recognizer.find_text(&frame, &battle_log_needles()).into_iter().next() {
                    log_match("Battle Log", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::LogTabFound, "Results screen detected", Some(detail));
                    if click_with_focus(&activator, &input, &window, &frame, &m).is_ok() {
                        advance(&app, &mut state, CaptureEvent::LogTabClicked, "Battle Log clicked", Some(format!("({})", click_point(&window, &frame, &m).0)));
                        step_at = Some(Instant::now());
                        std::thread::sleep(Duration::from_millis(600));
                    }
                }
            }
            CaptureState::PanelOpened => {
                if let Some(m) = text_recognizer.find_text(&frame, &export_needles()).into_iter().next() {
                    log_match("Export", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::ExportFound, "Export button found", Some(detail));
                    if click_with_focus(&activator, &input, &window, &frame, &m).is_ok() {
                        advance(&app, &mut state, CaptureEvent::ExportClicked, "Export clicked", Some(format!("({})", click_point(&window, &frame, &m).0)));
                        step_at = Some(Instant::now());
                        std::thread::sleep(Duration::from_millis(800));
                    }
                }
            }
            CaptureState::ExportPressed => {
                // Export opens a confirmation dialog before copying to clipboard.
                if let Some(m) = text_recognizer.find_text(&frame, &confirm_needles()).into_iter().next() {
                    log_match("Confirm", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::ConfirmFound, "Confirm dialog found", Some(detail));
                    if click_with_focus(&activator, &input, &window, &frame, &m).is_ok() {
                        advance(&app, &mut state, CaptureEvent::ConfirmClicked, "Confirm clicked", Some(format!("({})", click_point(&window, &frame, &m).0)));
                        step_at = Some(Instant::now());
                        std::thread::sleep(Duration::from_millis(800));
                    }
                } else if let Some(t) = step_at {
                    if t.elapsed() > Duration::from_secs(STEP_TIMEOUT_SECS) {
                        // No confirm dialog — some builds export directly. Fall
                        // through to capture whatever is on the clipboard.
                        if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                            advance(&app, &mut state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
                            std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                            advance(&app, &mut state, CaptureEvent::CooldownElapsed, "Cooldown finished", None);
                        }
                        reset_to_watching(&mut state, &mut step_at);
                    }
                }
            }
            CaptureState::ConfirmPressed => {
                if let Some(m) = text_recognizer.find_text(&frame, &close_needles()).into_iter().next() {
                    log_match("Close", &m, &window, &frame);
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::CloseFound, "Close button found", Some(detail));
                    if click_with_focus(&activator, &input, &window, &frame, &m).is_ok() {
                        advance(&app, &mut state, CaptureEvent::CloseClicked, "Close clicked", Some(format!("({})", click_point(&window, &frame, &m).0)));
                        if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                            advance(&app, &mut state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
                            std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                            advance(&app, &mut state, CaptureEvent::CooldownElapsed, "Cooldown finished", None);
                        }
                        reset_to_watching(&mut state, &mut step_at);
                    }
                } else if let Some(t) = step_at {
                    if t.elapsed() > Duration::from_secs(STEP_TIMEOUT_SECS) {
                        // Dialog auto-dismissed; the clipboard is authoritative.
                        if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                            advance(&app, &mut state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
                            std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                            advance(&app, &mut state, CaptureEvent::CooldownElapsed, "Cooldown finished", None);
                        }
                        reset_to_watching(&mut state, &mut step_at);
                    }
                }
            }
            _ => {}
        }

        // A step that never found its target within the timeout falls back to
        // scanning for the Battle Log tab again.
        if let Some(t) = step_at {
            if t.elapsed() > Duration::from_secs(STEP_TIMEOUT_SECS) {
                if matches!(state, CaptureState::LogTabDetected | CaptureState::ExportDetected | CaptureState::ConfirmDetected | CaptureState::CloseDetected) {
                    warn!(state = %state, "capture step timed out; returning to Watching");
                    reset_to_watching(&mut state, &mut step_at);
                }
            }
        }

        std::thread::sleep(Duration::from_millis(POLL_MS));
    }
}

fn log_match(label: &str, m: &TextMatch, window: &WindowInfo, frame: &Frame) {
    let (cx, cy) = click_point(window, frame, m);
    info!(label, text = %m.text, x = m.x, y = m.y, w = m.width, h = m.height, click_x = cx, click_y = cy, frame_w = frame.width, win_w = window.width, scale = frame_to_point_scale(frame.width, window.width), "button found");
}

fn reset_to_watching(state: &mut CaptureState, step_at: &mut Option<Instant>) {
    *state = CaptureState::Watching;
    *step_at = None;
}

/// Raise the game window, then synthesize the click so it lands on the game
/// rather than on whatever app is currently frontmost.
fn click_with_focus(
    activator: &MacWindowActivator,
    input: &EnigoInput,
    window: &WindowInfo,
    frame: &Frame,
    m: &TextMatch,
) -> Result<(), String> {
    if let Err(e) = activator.activate_game(GAME_PROCESS_NAME) {
        warn!("failed to focus game window: {e}");
    }
    std::thread::sleep(Duration::from_millis(FOCUS_SETTLE_MS));
    let (x, y) = click_point(window, frame, m);
    input.click(x, y)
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