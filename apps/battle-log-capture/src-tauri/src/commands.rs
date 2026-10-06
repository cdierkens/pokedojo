use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

use tauri::State;

use crate::logs::{self, LogSummary};
use crate::overlay_state::{OverlayEvent, OverlayState};
use crate::ports::OverlayPresenter;
use crate::settings::{self, Settings};
use crate::sink::{LogSink, SubmitError, SubmitOutcome};

#[tauri::command]
pub fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(s: Settings) -> Result<(), String> {
    settings::save(&s)
}

#[tauri::command]
pub fn list_logs() -> Result<Vec<LogSummary>, String> {
    logs::list_logs(&PathBuf::from(&settings::load().output_dir))
}

#[tauri::command]
pub fn read_log(file_name: String) -> Result<String, String> {
    logs::read_log(&PathBuf::from(&settings::load().output_dir), &file_name)
}

#[tauri::command]
pub fn get_capture_running(running: State<'_, Arc<AtomicBool>>) -> bool {
    running.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn set_capture_running(running: bool, flag: State<'_, Arc<AtomicBool>>) {
    flag.store(running, Ordering::Relaxed);
}

#[tauri::command]
pub fn get_capture_state(state: State<'_, Arc<Mutex<OverlayState>>>) -> String {
    match state.lock() {
        Ok(s) => s.name().to_string(),
        Err(_) => OverlayState::Stopped.name().to_string(),
    }
}

#[tauri::command]
pub fn submit_battle_log(
    text: String,
    sink: State<'_, Arc<dyn LogSink>>,
    events: State<'_, Sender<OverlayEvent>>,
) -> Result<SubmitOutcome, SubmitError> {
    let outcome = sink.submit(&text)?;
    if let Some(event) = shield_event(&outcome) {
        // A closed channel means the engine thread has exited; the log is saved regardless.
        let _ = events.send(event);
    }
    Ok(outcome)
}

/// Which overlay event a submit outcome should raise.
fn shield_event(outcome: &SubmitOutcome) -> Option<OverlayEvent> {
    match outcome {
        SubmitOutcome::Saved { .. } => Some(OverlayEvent::LogSaved),
        SubmitOutcome::AlreadySaved => None,
    }
}

#[tauri::command]
pub fn dismiss_shield(events: State<'_, Sender<OverlayEvent>>) {
    let _ = events.send(OverlayEvent::Dismissed);
}

#[tauri::command]
pub fn set_tab_expanded(expanded: bool, presenter: State<'_, Arc<dyn OverlayPresenter>>) -> Result<(), String> {
    presenter.set_tab_expanded(expanded).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_new_save_lowers_the_shield() {
        assert_eq!(shield_event(&SubmitOutcome::Saved { path: "/x".into() }), Some(OverlayEvent::LogSaved));
        // A re-paste (e.g. the previous match's log still on the clipboard) must not.
        assert_eq!(shield_event(&SubmitOutcome::AlreadySaved), None);
    }
}
