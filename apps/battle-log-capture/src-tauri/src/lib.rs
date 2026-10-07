pub mod buttons;
pub mod commands;
pub mod coords;
pub mod dedupe;
pub mod detection;
pub mod engine;
pub mod events;
pub mod focus;
pub mod gate;
pub mod logging;
pub mod logname;
pub mod logs;
pub mod overlay_geometry;
pub mod overlay_state;
pub mod platform;
pub mod ports;
pub mod settings;
pub mod sink;
pub mod title;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use std::path::PathBuf;
    use std::sync::atomic::AtomicBool;
    use std::sync::{mpsc, Arc, Mutex};
    use tauri::Manager;

    use crate::overlay_state::OverlayState;
    use crate::platform::overlay::TauriOverlayPresenter;
    use crate::platform::permission::ScreenRecordingAccess;
    use crate::platform::store::FsLogStore;
    use crate::ports::{OverlayPresenter, ScreenCaptureAccess};
    use crate::sink::{LogSink, StoreLogSink};

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::list_logs,
            commands::read_log,
            commands::get_capture_running,
            commands::set_capture_running,
            commands::get_capture_state,
            commands::submit_battle_log,
            commands::dismiss_shield,
            commands::set_drawer_open,
        ])
        // The drawer is the everyday UI; closing the main window only hides it (⌘Q quits).
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let guard = logging::init();
            app.manage(guard);
            let running = Arc::new(AtomicBool::new(true));
            app.manage(running.clone());
            let state_cell = Arc::new(Mutex::new(OverlayState::Stopped));
            app.manage(state_cell.clone());
            let presenter: Arc<dyn OverlayPresenter> = Arc::new(TauriOverlayPresenter::new(app.handle())?);
            app.manage(presenter.clone());
            if !ScreenRecordingAccess.is_authorized() {
                show_main(app.handle());
            }
            let output_dir = PathBuf::from(settings::load().output_dir);
            let sink: Arc<dyn LogSink> = Arc::new(StoreLogSink::new(FsLogStore::new(output_dir)));
            app.manage(sink);
            let (events, inbox) = mpsc::channel();
            app.manage(events);
            let handle = app.handle().clone();
            std::thread::spawn(move || engine::run(handle, running, state_cell, presenter, inbox));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}

fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
}
