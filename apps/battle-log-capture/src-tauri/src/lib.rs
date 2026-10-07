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
    use crate::platform::store::FsLogStore;
    use crate::ports::OverlayPresenter;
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
            commands::set_tab_expanded,
        ])
        // Hidden overlay windows would otherwise keep the app alive with no way back in.
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                window.app_handle().exit(0);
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
            let output_dir = PathBuf::from(settings::load().output_dir);
            let sink: Arc<dyn LogSink> = Arc::new(StoreLogSink::new(FsLogStore::new(output_dir)));
            app.manage(sink);
            let (events, inbox) = mpsc::channel();
            app.manage(events);
            let handle = app.handle().clone();
            std::thread::spawn(move || engine::run(handle, running, state_cell, presenter, inbox));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
