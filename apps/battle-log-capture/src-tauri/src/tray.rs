//! Menu-bar tray: status line, the two capture toggles, and quick actions.

use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_opener::OpenerExt;
use tracing::warn;

use crate::clipboard::{ClipboardAccess, ClipboardProbe};
use crate::commands::apply_settings;
use crate::overlay_state::{OverlayState, ShieldStatus};
use crate::platform::clipboard::SystemClipboard;
use crate::settings::{self, Settings, SharedSettings};

const PROMPTS_ID: &str = "prompts";
const CLIPBOARD_ID: &str = "clipboard";
const OPEN_ID: &str = "open";
const FOLDER_ID: &str = "folder";
const QUIT_ID: &str = "quit";

/// Kept in app state so settings changes and engine state updates reach the menu.
pub struct TrayHandles {
    status: MenuItem<Wry>,
    prompts: CheckMenuItem<Wry>,
    clipboard: CheckMenuItem<Wry>,
}

impl TrayHandles {
    pub fn sync_settings(&self, s: &Settings) {
        let _ = self.prompts.set_checked(s.prompt_after_match);
        let _ = self.clipboard.set_checked(s.clipboard_autosave);
    }

    pub fn set_status(&self, state: OverlayState) {
        let _ = self.status.set_text(status_line(state));
    }
}

/// Mirrors the hub's status chip.
pub fn status_line(state: OverlayState) -> &'static str {
    match state {
        OverlayState::PermissionRequired => "Permission needed",
        OverlayState::NoWindow => "Waiting for the game",
        OverlayState::InMatch => "Watching",
        OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Saved",
        OverlayState::Results { .. } => "Ready to save",
    }
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let current = settings::current(&app.state::<SharedSettings>());
    let status = MenuItem::with_id(app, "status", status_line(OverlayState::NoWindow), false, None::<&str>)?;
    let prompts = CheckMenuItem::with_id(
        app,
        PROMPTS_ID,
        "Prompt to save after each match",
        true,
        current.prompt_after_match,
        None::<&str>,
    )?;
    let clipboard = CheckMenuItem::with_id(
        app,
        CLIPBOARD_ID,
        "Save Battle Logs from the clipboard automatically",
        true,
        current.clipboard_autosave,
        None::<&str>,
    )?;
    let open = MenuItem::with_id(app, OPEN_ID, "Open Battle Log Capture", true, None::<&str>)?;
    let folder = MenuItem::with_id(app, FOLDER_ID, "Open logs folder", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &status,
            &PredefinedMenuItem::separator(app)?,
            &prompts,
            &clipboard,
            &PredefinedMenuItem::separator(app)?,
            &open,
            &folder,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .tooltip("Battle Log Capture")
        .on_menu_event(on_menu_event);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(TrayHandles { status, prompts, clipboard });
    Ok(())
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        PROMPTS_ID => toggle(app, PROMPTS_ID),
        CLIPBOARD_ID => toggle(app, CLIPBOARD_ID),
        OPEN_ID => crate::show_main(app),
        FOLDER_ID => open_logs_folder(app),
        QUIT_ID => app.exit(0),
        _ => {}
    }
}

/// The check item has already flipped itself; persist its new value through the shared path.
fn toggle(app: &AppHandle, id: &str) {
    let Some(handles) = app.try_state::<TrayHandles>() else { return };
    let shared = app.state::<SharedSettings>();
    let before = settings::current(&shared);
    let item = if id == PROMPTS_ID { &handles.prompts } else { &handles.clipboard };
    let Ok(on) = item.is_checked() else { return };
    let mut next = before.clone();
    if id == PROMPTS_ID {
        next.prompt_after_match = on;
    } else {
        next.clipboard_autosave = on;
    }
    if let Err(e) = apply_settings(app, next) {
        warn!("tray couldn't save settings: {e}");
        handles.sync_settings(&before);
        return;
    }
    if id == CLIPBOARD_ID && on && !before.clipboard_autosave && SystemClipboard.access() == ClipboardAccess::Default {
        // Show macOS's paste alert now, from the menu, not mid-match.
        std::thread::spawn(|| {
            let _ = SystemClipboard.read_text();
        });
    }
}

fn open_logs_folder(app: &AppHandle) {
    let dir = settings::current(&app.state::<SharedSettings>()).output_dir;
    if let Err(e) = std::fs::create_dir_all(&dir) {
        warn!("couldn't create the logs folder: {e}");
        return;
    }
    if let Err(e) = app.opener().open_path(dir, None::<&str>) {
        warn!("couldn't open the logs folder: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overlay_geometry::ScreenRect;

    #[test]
    fn status_line_follows_the_state() {
        let rect = Some(ScreenRect { x: 0.0, y: 0.0, width: 1.0, height: 1.0 });
        assert_eq!(status_line(OverlayState::NoWindow), "Waiting for the game");
        assert_eq!(status_line(OverlayState::InMatch), "Watching");
        assert_eq!(status_line(OverlayState::PermissionRequired), "Permission needed");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Up, continue_rect: rect }), "Ready to save");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Dismissed, continue_rect: None }), "Ready to save");
        assert_eq!(status_line(OverlayState::Results { shield: ShieldStatus::Saved, continue_rect: None }), "Saved");
    }
}
