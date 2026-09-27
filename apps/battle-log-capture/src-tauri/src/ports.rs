/// Platform side-effect ports. The pure core logic depends only on these trait
/// signatures; concrete implementations (xcap capture, enigo clicks, arboard
/// clipboard, filesystem save) are wired in a later task so the core stays
/// unit-testable without a live game.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowInfo {
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub trait WindowProvider {
    fn find_game_window(&self) -> Option<WindowInfo>;
}

pub trait FrameCapturer {
    fn capture(&self, window: &WindowInfo) -> Option<Vec<u8>>;
}

pub trait InputController {
    fn click(&self, x: i32, y: i32) -> Result<(), String>;
}

pub trait ClipboardReader {
    fn read_text(&self) -> Option<String>;
}

pub trait LogStore {
    fn save(&self, text: &str) -> Result<(), String>;
}