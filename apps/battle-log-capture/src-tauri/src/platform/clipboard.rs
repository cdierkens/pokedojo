use crate::ports::ClipboardReader;

/// Reads the system clipboard via `arboard`.
pub struct ArboardClipboard;

impl ClipboardReader for ArboardClipboard {
    fn read_text(&self) -> Option<String> {
        let mut clipboard = arboard::Clipboard::new().ok()?;
        clipboard.get_text().ok()
    }
}