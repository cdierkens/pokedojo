use std::path::{Path, PathBuf};
use std::time::Duration;

use image::RgbaImage;
use tauri::{AppHandle, Emitter};
use tracing::{debug, error, info, warn};

use crate::coords::{rect_center, window_to_screen, Point};
use crate::dedupe::SeenHashes;
use crate::detect::find_button;
use crate::events::CaptureStatus;
use crate::gate::looks_like_battle_log;
use crate::platform::clipboard::ArboardClipboard;
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::input::EnigoInput;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::store::FsLogStore;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{ClipboardReader, FrameCapturer, InputController, LogStore, ScreenCaptureAccess, WindowProvider};
use crate::settings;
use crate::state::{next, CaptureEvent, CaptureState};

/// Cooldown after a successful capture before scanning again.
const COOLDOWN_SECS: u64 = 30;
/// Tauri event emitted on every state transition.
const CAPTURE_STATUS_EVENT: &str = "capture-status";

/// Background capture loop. Logs each state transition via `tracing` and emits
/// a `capture-status` event to the frontend so progress is visible live.
pub fn run(app: AppHandle) {
    let settings = settings::load();
    let reference_width = settings.reference_width as f32;
    let output_dir = PathBuf::from(&settings.output_dir);

    let window_provider = XcapWindowProvider::new(crate::title::GAME_TITLE_HINT);
    let frame_capturer = XcapFrameCapturer;
    let input = EnigoInput;
    let clipboard = ArboardClipboard;
    let store = FsLogStore::new(output_dir.clone());
    let mut seen = SeenHashes::new();

    let template = load_template(&output_dir.join("reference/export_button.png"));

    let mut state = CaptureState::Idle;
    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;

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

        let Some(window) = window_provider.find_game_window() else {
            advance(&app, &mut state, CaptureEvent::WindowLost, "Waiting for game window", None);
            std::thread::sleep(Duration::from_secs(1));
            continue;
        };

        advance(&app, &mut state, CaptureEvent::WindowFound, "Game window found", Some(window.title.clone()));

        match (&template, frame_capturer.capture(&window)) {
            (Some(template), Some(frame)) => {
                let Some(rgba) = RgbaImage::from_raw(frame.width, frame.height, frame.rgba.clone()) else {
                    warn!("captured frame had invalid dimensions {}x{}", frame.width, frame.height);
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                };
                let scale = frame.width as f32 / reference_width;
                match find_button(&rgba, template, scale) {
                    Some(m) => {
                        let detail = format!("score={:.4} at ({},{})", m.score, m.x, m.y);
                        advance(&app, &mut state, CaptureEvent::ResultsScreenDetected, "Results screen detected", Some(detail));
                        let center = rect_center(Point { x: m.x as i32, y: m.y as i32 }, (m.width, m.height));
                        let screen = window_to_screen(Point { x: window.x, y: window.y }, center);
                        match input.click(screen.x, screen.y) {
                            Ok(()) => {
                                advance(&app, &mut state, CaptureEvent::ButtonClicked, "Export button clicked", Some(format!("({}, {})", screen.x, screen.y)));
                                std::thread::sleep(Duration::from_millis(800));
                                if let Some(path) = capture_clipboard(&clipboard, &store, &mut seen) {
                                    advance(&app, &mut state, CaptureEvent::LogCaptured, "Battle log captured and saved", Some(path));
                                    std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                                    advance(&app, &mut state, CaptureEvent::CooldownElapsed, "Cooldown finished", None);
                                }
                            }
                            Err(e) => {
                                error!("failed to click export button: {e}");
                            }
                        }
                    }
                    None => {}
                }
            }
            _ => {
                capture_clipboard(&clipboard, &store, &mut seen);
            }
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

fn load_template(path: &Path) -> Option<RgbaImage> {
    image::open(path).ok().map(|img| img.to_rgba8())
}