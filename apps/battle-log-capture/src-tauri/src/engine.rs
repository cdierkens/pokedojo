use std::path::PathBuf;
use std::time::Duration;

use crate::dedupe::SeenHashes;
use crate::gate::looks_like_battle_log;
use crate::platform::clipboard::ArboardClipboard;
use crate::platform::store::FsLogStore;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{ClipboardReader, LogStore, WindowProvider};

/// Background capture loop. Polls for the PTCG Live window; while present,
/// reads the clipboard and saves any unseen battle-log text. Image detection
/// and auto-click are wired in a later task.
pub fn run() {
    let window_provider = XcapWindowProvider::new("pokémon");
    let clipboard = ArboardClipboard;
    let store = FsLogStore::new(home_dir().join(".ptcgl-battle-logs"));
    let mut seen = SeenHashes::new();

    loop {
        if window_provider.find_game_window().is_none() {
            std::thread::sleep(Duration::from_secs(1));
            continue;
        }

        if let Some(text) = clipboard.read_text() {
            if looks_like_battle_log(&text) && seen.insert(&text) {
                let _ = store.save(&text);
            }
        }

        std::thread::sleep(Duration::from_secs(1));
    }
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}