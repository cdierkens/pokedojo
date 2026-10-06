//! Tauri-backed overlay windows: the capture tab and the Continue shield.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::overlay_geometry::{tab_rect, to_screen, ScreenRect, TabAnchor};
use crate::ports::{OverlayError, OverlayPresenter, WindowInfo};

pub const TAB_LABEL: &str = "capture-tab";
pub const SHIELD_LABEL: &str = "continue-shield";

pub struct TauriOverlayPresenter {
    app: AppHandle,
    tab_layout: Mutex<Option<(WindowInfo, TabAnchor)>>,
    expanded: Mutex<bool>,
}

impl TauriOverlayPresenter {
    /// Creates both overlay windows, hidden. Call from Tauri `setup`.
    pub fn new(app: &AppHandle) -> Result<Self, OverlayError> {
        // The tab takes keyboard focus when clicked (paste); the shield never needs it.
        build_overlay(app, TAB_LABEL, true)?;
        build_overlay(app, SHIELD_LABEL, false)?;
        Ok(Self { app: app.clone(), tab_layout: Mutex::new(None), expanded: Mutex::new(false) })
    }

    fn window(&self, label: &'static str) -> Result<WebviewWindow, OverlayError> {
        self.app.get_webview_window(label).ok_or(OverlayError::WindowUnavailable { label })
    }

    fn place(&self, label: &'static str, rect: ScreenRect) -> Result<(), OverlayError> {
        let window = self.window(label)?;
        let fail = |e: tauri::Error| OverlayError::Window { label, reason: e.to_string() };
        window.set_size(LogicalSize::new(rect.width, rect.height)).map_err(fail)?;
        window.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(fail)?;
        if window.is_visible().map_err(fail)? {
            return Ok(());
        }
        order_front(&window, label)
    }

    fn hide(&self, label: &'static str) -> Result<(), OverlayError> {
        self.window(label)?.hide().map_err(|e| OverlayError::Window { label, reason: e.to_string() })
    }
}

fn poisoned(label: &'static str) -> OverlayError {
    OverlayError::Window { label, reason: "overlay state lock poisoned".into() }
}

impl OverlayPresenter for TauriOverlayPresenter {
    fn show_tab(&self, game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError> {
        let expanded = *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))?;
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = Some((game.clone(), anchor));
        self.place(TAB_LABEL, tab_rect(game, anchor, expanded))
    }

    fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError> {
        *self.expanded.lock().map_err(|_| poisoned(TAB_LABEL))? = expanded;
        let layout = self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))?.clone();
        match layout {
            Some((game, anchor)) => self.place(TAB_LABEL, tab_rect(&game, anchor, expanded)),
            None => Ok(()),
        }
    }

    fn hide_tab(&self) -> Result<(), OverlayError> {
        *self.tab_layout.lock().map_err(|_| poisoned(TAB_LABEL))? = None;
        self.hide(TAB_LABEL)
    }

    fn show_shield(&self, game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError> {
        self.place(SHIELD_LABEL, to_screen(game, local))
    }

    fn hide_shield(&self) -> Result<(), OverlayError> {
        self.hide(SHIELD_LABEL)
    }
}

fn build_overlay(app: &AppHandle, label: &'static str, focusable: bool) -> Result<(), OverlayError> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(label)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .resizable(false)
        .focused(false)
        .focusable(focusable)
        .accept_first_mouse(true)
        .visible_on_all_workspaces(true)
        .visible(false)
        .build()
        .map_err(|e| OverlayError::Window { label, reason: e.to_string() })?;
    float_over_fullscreen(&window, label)
}

/// Raise above a fullscreen game: status-bar level, joins every Space, allowed
/// alongside fullscreen windows.
#[cfg(target_os = "macos")]
fn float_over_fullscreen(window: &WebviewWindow, label: &'static str) -> Result<(), OverlayError> {
    use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};

    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(ptr) = target.ns_window() else {
                return;
            };
            // SAFETY: Tauri returns this window's live NSWindow, and we are on the main thread.
            let ns_window: &NSWindow = unsafe { &*ptr.cast::<NSWindow>() };
            ns_window.setLevel(NSStatusWindowLevel);
            ns_window.setCollectionBehavior(
                ns_window.collectionBehavior()
                    | NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
        })
        .map_err(|e| OverlayError::Window { label, reason: e.to_string() })
}

/// Show without making the window key, so the game keeps keyboard focus
/// (Tauri's `show()` is `makeKeyAndOrderFront` on macOS).
#[cfg(target_os = "macos")]
fn order_front(window: &WebviewWindow, label: &'static str) -> Result<(), OverlayError> {
    use objc2_app_kit::NSWindow;

    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(ptr) = target.ns_window() else {
                return;
            };
            // SAFETY: Tauri returns this window's live NSWindow, and we are on the main thread.
            let ns_window: &NSWindow = unsafe { &*ptr.cast::<NSWindow>() };
            ns_window.orderFrontRegardless();
        })
        .map_err(|e| OverlayError::Window { label, reason: e.to_string() })
}

#[cfg(not(target_os = "macos"))]
fn order_front(window: &WebviewWindow, label: &'static str) -> Result<(), OverlayError> {
    window.show().map_err(|e| OverlayError::Window { label, reason: e.to_string() })
}

#[cfg(not(target_os = "macos"))]
fn float_over_fullscreen(_window: &WebviewWindow, _label: &'static str) -> Result<(), OverlayError> {
    Ok(())
}
