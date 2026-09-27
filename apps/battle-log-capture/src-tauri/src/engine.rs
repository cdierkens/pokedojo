use std::path::{Path, PathBuf};
use std::time::Duration;

use image::RgbaImage;

use crate::coords::{rect_center, window_to_screen, Point};
use crate::dedupe::SeenHashes;
use crate::detect::find_button;
use crate::gate::looks_like_battle_log;
use crate::platform::clipboard::ArboardClipboard;
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::input::EnigoInput;
use crate::platform::store::FsLogStore;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{ClipboardReader, FrameCapturer, InputController, LogStore, WindowProvider};

/// Reference resolution width the button template was captured at.
const REFERENCE_WIDTH: f32 = 1920.0;
/// Cooldown after a successful capture before scanning again.
const COOLDOWN_SECS: u64 = 30;

/// Background capture loop. With a calibrated button template present, it
/// captures the game window, locates the button, clicks it, then reads and
/// saves the resulting clipboard battle log. Without a template, it degrades to
/// clipboard-only capture.
pub fn run() {
    let window_provider = XcapWindowProvider::new("pokémon");
    let frame_capturer = XcapFrameCapturer;
    let input = EnigoInput;
    let clipboard = ArboardClipboard;
    let store = FsLogStore::new(home_dir().join(".ptcgl-battle-logs"));
    let mut seen = SeenHashes::new();

    let template = load_template(&home_dir().join(".ptcgl-battle-logs/reference/export_button.png"));

    loop {
        let Some(window) = window_provider.find_game_window() else {
            std::thread::sleep(Duration::from_secs(1));
            continue;
        };

        match (&template, frame_capturer.capture(&window)) {
            (Some(template), Some(frame)) => {
                let Some(rgba) = RgbaImage::from_raw(frame.width, frame.height, frame.rgba.clone()) else {
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                };
                let scale = frame.width as f32 / REFERENCE_WIDTH;
                let Some(m) = find_button(&rgba, template, scale) else {
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                };
                let center = rect_center(Point { x: m.x as i32, y: m.y as i32 }, (m.width, m.height));
                let screen = window_to_screen(Point { x: window.x, y: window.y }, center);
                let _ = input.click(screen.x, screen.y);
                std::thread::sleep(Duration::from_millis(800));
                if capture_clipboard(&clipboard, &store, &mut seen) {
                    std::thread::sleep(Duration::from_secs(COOLDOWN_SECS));
                }
            }
            _ => {
                capture_clipboard(&clipboard, &store, &mut seen);
            }
        }

        std::thread::sleep(Duration::from_secs(1));
    }
}

fn capture_clipboard(clipboard: &ArboardClipboard, store: &FsLogStore, seen: &mut SeenHashes) -> bool {
    match clipboard.read_text() {
        Some(text) if looks_like_battle_log(&text) && seen.insert(&text) => store.save(&text).is_ok(),
        _ => false,
    }
}

fn load_template(path: &Path) -> Option<RgbaImage> {
    image::open(path).ok().map(|img| img.to_rgba8())
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}