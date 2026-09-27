pub mod coords;
pub mod dedupe;
pub mod detect;
pub mod engine;
pub mod gate;
pub mod platform;
pub mod ports;
pub mod scale;
pub mod state;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_app| {
            std::thread::spawn(engine::run);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}