use crate::platform::window::XcapWindowProvider;
use crate::ports::WindowProvider;
use crate::settings::{self, Settings};

#[tauri::command]
pub fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(s: Settings) -> Result<(), String> {
    settings::save(&s)
}

#[tauri::command]
pub fn capture_reference() -> Result<String, String> {
    let provider = XcapWindowProvider::new(crate::title::GAME_TITLE_HINT);
    let window = provider.find_game_window().ok_or("PTCG Live window not found".to_string())?;
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let target = windows
        .into_iter()
        .find(|w| w.title().unwrap_or_default() == window.title)
        .ok_or("window no longer available".to_string())?;
    let img = target.capture_image().map_err(|e| e.to_string())?;

    let mut settings = settings::load();
    settings.reference_width = img.width();
    settings::save(&settings)?;

    let ref_dir = settings::reference_dir();
    std::fs::create_dir_all(&ref_dir).map_err(|e| e.to_string())?;
    let path = ref_dir.join("export_button.png");
    img.save(&path).map_err(|e| e.to_string())?;
    Ok(format!("{} (width {})", path.to_string_lossy(), img.width()))
}