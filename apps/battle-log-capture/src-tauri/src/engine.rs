use std::path::PathBuf;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use tracing::{debug, error, info, warn};

use crate::buttons::{battle_log_needles, export_needles};
use crate::coords::{frame_to_point_scale, rect_center, window_to_screen, Point};
use crate::dedupe::SeenHashes;
use crate::events::CaptureStatus;
use crate::gate::looks_like_battle_log;
use crate::platform::clipboard::ArboardClipboard;
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::input::EnigoInput;
use crate::platform::ocr::VisionTextRecognizer;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::store::FsLogStore;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{
    ClipboardReader, Frame, FrameCapturer, InputController, LogStore, ScreenCaptureAccess, TextMatch,
    TextRecognizer, WindowInfo, WindowProvider,
};
use crate::settings;
use crate::state::{next, CaptureEvent, CaptureState};

/// Cooldown after a successful capture before scanning again.
const COOLDOWN_SECS: u64 = 30;
/// How long to wait for the log panel (and its Export button) after clicking
/// the Battle Log control before giving up and returning to Watching.
const PANEL_OPEN_TIMEOUT_SECS: u64 = 8;
/// Tauri event emitted on every state transition.
const CAPTURE_STATUS_EVENT: &str = "capture-status";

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
    let clipboard = ArboardClipboard;
    let store = FsLogStore::new(output_dir.clone());
    let mut seen = SeenHashes::new();

    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;

    let mut state = CaptureState::Idle;
    let mut panel_opened_at: Option<Instant> = None;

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
                    info!(x = m.x, y = m.y, w = m.width, h = m.height, text = %m.text, "Battle Log button found");
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::LogTabFound, "Results screen detected", Some(detail));
                    let (sx, sy) = click_point(&window, &frame, &m);
                    if let Err(e) = input.click(sx, sy) {
                        error!("failed to click Battle Log control: {e}");
                    } else {
                        advance(&app, &mut state, CaptureEvent::LogTabClicked, "Battle Log clicked", Some(format!("({}, {})", sx, sy)));
                        panel_opened_at = Some(Instant::now());
                        std::thread::sleep(Duration::from_millis(600));
                    }
                }
            }
            CaptureState::PanelOpened => {
                if let Some(m) = text_recognizer.find_text(&frame, &export_needles()).into_iter().next() {
                    info!(x = m.x, y = m.y, w = m.width, h = m.height, text = %m.text, "Export button found");
                    let detail = format!("{} at ({},{}) {}x{}", m.text, m.x, m.y, m.width, m.height);
                    advance(&app, &mut state, CaptureEvent::ExportFound, "Export button found", Some(detail));
                    let (sx, sy) = click_point(&window, &frame, &m);
                    if let Err(e) = input.click(sx, sy) {
                        error!("failed to click Export button: {e}");
                    } else {
                        advance(&app, &mut state, CaptureEvent::ExportClicked, "Export clicked", Some(format!("({}, {})", sx, sy)));
                        std::thread::sleep(Duration::from_millis(800));
                        if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                            advance(&app, &mut state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
                            std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                            advance(&app, &mut state, CaptureEvent::CooldownElapsed, "Cooldown finished", None);
                            panel_opened_at = None;
                        } else {
                            debug!("no new battle log captured after clicking Export; returning to Watching");
                            state = CaptureState::Watching;
                            panel_opened_at = None;
                        }
                    }
                } else if let Some(t) = panel_opened_at {
                    if t.elapsed() > Duration::from_secs(PANEL_OPEN_TIMEOUT_SECS) {
                        warn!("log panel did not open in time; returning to Watching");
                        state = CaptureState::Watching;
                        panel_opened_at = None;
                    }
                }
            }
            _ => {}
        }

        std::thread::sleep(Duration::from_secs(1));
    }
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