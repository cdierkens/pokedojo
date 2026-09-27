pub mod commands;
pub mod coords;
pub mod dedupe;
pub mod detect;
pub mod engine;
pub mod gate;
pub mod platform;
pub mod ports;
pub mod scale;
pub mod settings;
pub mod state;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::capture_reference,
            commands::get_settings,
            commands::save_settings,
        ])
        .setup(|_app| {
            std::thread::spawn(engine::run);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}