//! Overlay engine: watches the game window read-only and drives the capture
//! tab and Continue shield. It never sends input to the game.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tracing::{info, warn};

use crate::detection::{OcrResultsProbe, ResultsChange, ResultsProbe, ResultsTracker};
use crate::events::CaptureStatus;
use crate::overlay_geometry::{shield_rect, ScreenRect, TabAnchor};
use crate::overlay_state::{transition, OverlayEvent, OverlayState, ShieldStatus};
use crate::platform::frame::XcapFrameCapturer;
use crate::platform::ocr::VisionTextRecognizer;
use crate::platform::permission::ScreenRecordingAccess;
use crate::platform::window::XcapWindowProvider;
use crate::ports::{FrameCapturer, OverlayPresenter, ScreenCaptureAccess, WindowInfo, WindowProvider};

/// Poll cadence while the game window exists; fast enough to raise the shield
/// before the player reaches Continue.
const POLL_FAST_MS: u64 = 120;
const POLL_IDLE_MS: u64 = 1000;
const POLL_PERMISSION_MS: u64 = 5000;
/// Every Nth poll sweeps the whole frame for the results tab instead of its region.
const FULL_FRAME_SWEEP_EVERY: u32 = 15;
/// Full-frame Continue OCR is expensive; retry it every Nth poll until found.
const CONTINUE_LOOKUP_EVERY: u32 = 4;
const CAPTURE_STATUS_EVENT: &str = "capture-status";
pub const OVERLAY_STATE_EVENT: &str = "overlay://state";

#[derive(Debug, Clone, Serialize)]
pub struct OverlayStatePayload {
    pub state: String,
}

/// Engine state between polls. Rendering is diffed so the presenter is only
/// called when the window, anchor, or shield rect actually changes.
#[derive(Debug)]
pub struct EngineCtx {
    pub state: OverlayState,
    tracker: ResultsTracker,
    polls: u32,
    continue_polls: u32,
    overlay_error: Option<String>,
    rendered_tab: Option<(WindowInfo, TabAnchor)>,
    rendered_shield: Option<(WindowInfo, ScreenRect)>,
}

impl EngineCtx {
    pub fn new(state: OverlayState) -> Self {
        Self { state, tracker: ResultsTracker::new(), polls: 0, continue_polls: 0, overlay_error: None, rendered_tab: None, rendered_shield: None }
    }

    /// The last overlay window failure, cleared once rendering succeeds.
    pub fn overlay_error(&self) -> Option<&str> {
        self.overlay_error.as_deref()
    }

    pub fn apply(&mut self, event: OverlayEvent) {
        self.state = transition(self.state, event);
    }

    /// One read-only poll. Returns whether the game window was found.
    pub fn poll<P: OverlayPresenter + ?Sized>(
        &mut self,
        windows: &impl WindowProvider,
        frames: &impl FrameCapturer,
        probe: &impl ResultsProbe,
        presenter: &P,
    ) -> bool {
        let Some(window) = windows.find_game_window() else {
            self.apply(OverlayEvent::WindowLost);
            self.tracker.reset();
            self.render(None, presenter);
            return false;
        };
        self.apply(OverlayEvent::WindowFound);
        if let Some(frame) = frames.capture(&window) {
            self.polls = self.polls.wrapping_add(1);
            let full_sweep = self.polls % FULL_FRAME_SWEEP_EVERY == 0;
            let tab_visible = probe.tab_visible(&frame, full_sweep);
            // Only pay for the drawer OCR when it can matter.
            let drawer_open = !tab_visible && self.tracker.is_present() && probe.drawer_open(&frame);
            match self.tracker.observe(tab_visible, drawer_open) {
                ResultsChange::Appeared => {
                    self.continue_polls = 0;
                    self.apply(OverlayEvent::ResultsDetected);
                }
                ResultsChange::Gone => self.apply(OverlayEvent::ResultsGone),
                ResultsChange::Unchanged => {}
            }
            if self.needs_continue() {
                if self.continue_polls % CONTINUE_LOOKUP_EVERY == 0 {
                    if let Some(m) = probe.find_continue(&frame) {
                        self.apply(OverlayEvent::ContinueLocated(shield_rect(&window, &frame, &m)));
                    }
                }
                self.continue_polls = self.continue_polls.wrapping_add(1);
            }
        }
        self.render(Some(&window), presenter);
        true
    }

    fn needs_continue(&self) -> bool {
        matches!(self.state, OverlayState::Results { shield: ShieldStatus::Up, continue_rect: None })
    }

    pub fn render<P: OverlayPresenter + ?Sized>(&mut self, window: Option<&WindowInfo>, presenter: &P) {
        let mut error: Option<String> = None;
        let tab = window.zip(self.state.tab_anchor()).map(|(w, a)| (w.clone(), a));
        if tab != self.rendered_tab {
            let result = match &tab {
                Some((w, anchor)) => presenter.show_tab(w, *anchor),
                None => presenter.hide_tab(),
            };
            match result {
                Ok(()) => self.rendered_tab = tab,
                Err(e) => error = Some(e.to_string()),
            }
        }
        let shield = window.zip(self.state.shield_rect()).map(|(w, r)| (w.clone(), r));
        if shield != self.rendered_shield {
            let result = match &shield {
                Some((w, rect)) => presenter.show_shield(w, *rect),
                None => presenter.hide_shield(),
            };
            match result {
                Ok(()) => self.rendered_shield = shield,
                Err(e) => error = Some(e.to_string()),
            }
        }
        // Failed calls retry every poll; only log when the error changes.
        if error != self.overlay_error {
            if let Some(e) = &error {
                warn!("overlay window: {e}");
            }
            self.overlay_error = error;
        }
    }
}

/// Background loop. `inbox` carries `LogSaved` / `Dismissed` from commands.
pub fn run(
    app: AppHandle,
    running: Arc<AtomicBool>,
    state_cell: Arc<Mutex<OverlayState>>,
    presenter: Arc<dyn OverlayPresenter>,
    inbox: Receiver<OverlayEvent>,
) {
    let windows = XcapWindowProvider::new(crate::title::GAME_TITLE_HINT);
    let frames = XcapFrameCapturer;
    let probe = OcrResultsProbe::new(VisionTextRecognizer);
    let screen_access = ScreenRecordingAccess;
    let mut permission_requested = false;
    let mut ctx = EngineCtx::new(OverlayState::Stopped);
    let mut published: Option<OverlayState> = None;
    let mut published_error: Option<String> = None;

    loop {
        while let Ok(event) = inbox.try_recv() {
            ctx.apply(event);
        }
        let mut window_present = false;
        if !running.load(Ordering::Relaxed) {
            ctx.apply(OverlayEvent::Stopped);
            ctx.render(None, presenter.as_ref());
        } else {
            ctx.apply(OverlayEvent::Started);
            if screen_access.is_authorized() {
                permission_requested = false;
                window_present = ctx.poll(&windows, &frames, &probe, presenter.as_ref());
            } else {
                if !permission_requested {
                    screen_access.request();
                    permission_requested = true;
                }
                ctx.apply(OverlayEvent::PermissionDenied);
                ctx.render(None, presenter.as_ref());
            }
        }
        publish(&app, &state_cell, &mut published, ctx.state);
        publish_error(&app, &mut published_error, ctx.state, ctx.overlay_error());
        let sleep_ms = if window_present {
            POLL_FAST_MS
        } else if ctx.state == OverlayState::PermissionRequired {
            POLL_PERMISSION_MS
        } else {
            POLL_IDLE_MS
        };
        std::thread::sleep(Duration::from_millis(sleep_ms));
    }
}

fn publish(app: &AppHandle, state_cell: &Mutex<OverlayState>, published: &mut Option<OverlayState>, state: OverlayState) {
    if let Ok(mut cell) = state_cell.lock() {
        *cell = state;
    }
    if *published == Some(state) {
        return;
    }
    *published = Some(state);
    let status = CaptureStatus::new(state, status_message(state), None);
    info!(state = %status.state, "{}", status.message);
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
    if let Err(e) = app.emit(OVERLAY_STATE_EVENT, OverlayStatePayload { state: state.name().to_string() }) {
        warn!("failed to emit overlay state: {e}");
    }
}

/// Surfaces overlay window failures (and recovery) in the main window's status history.
fn publish_error(app: &AppHandle, published: &mut Option<String>, state: OverlayState, error: Option<&str>) {
    if published.as_deref() == error {
        return;
    }
    *published = error.map(str::to_string);
    let status = match error {
        Some(e) => CaptureStatus::new(state, "Overlay window error", Some(e.to_string())),
        None => CaptureStatus::new(state, "Overlay windows recovered", None),
    };
    if let Err(e) = app.emit(CAPTURE_STATUS_EVENT, &status) {
        warn!("failed to emit capture status: {e}");
    }
}

fn status_message(state: OverlayState) -> &'static str {
    match state {
        OverlayState::Stopped => "Capture stopped",
        OverlayState::PermissionRequired => "Screen Recording permission required",
        OverlayState::NoWindow => "Waiting for the game window",
        OverlayState::InMatch => "Watching for the results screen",
        OverlayState::Results { shield: ShieldStatus::Up, .. } => "Results screen: save your battle log",
        OverlayState::Results { shield: ShieldStatus::Saved, .. } => "Battle log saved",
        OverlayState::Results { shield: ShieldStatus::Dismissed, .. } => "Shield skipped",
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;
    use crate::ports::{Frame, OverlayError, TextMatch};

    struct FixedWindow(Option<WindowInfo>);

    impl WindowProvider for FixedWindow {
        fn find_game_window(&self) -> Option<WindowInfo> {
            self.0.clone()
        }
    }

    struct BlankFrames;

    impl FrameCapturer for BlankFrames {
        fn capture(&self, _window: &WindowInfo) -> Option<Frame> {
            Some(Frame { width: 2560, height: 1496, rgba: Vec::new() })
        }
    }

    #[derive(Default)]
    struct ScriptedProbe {
        tab: Cell<bool>,
        drawer: Cell<bool>,
        continue_label: Option<TextMatch>,
        continue_calls: Cell<u32>,
    }

    impl ResultsProbe for ScriptedProbe {
        fn tab_visible(&self, _frame: &Frame, _full_sweep: bool) -> bool {
            self.tab.get()
        }

        fn drawer_open(&self, _frame: &Frame) -> bool {
            self.drawer.get()
        }

        fn find_continue(&self, _frame: &Frame) -> Option<TextMatch> {
            self.continue_calls.set(self.continue_calls.get() + 1);
            self.continue_label.clone()
        }
    }

    #[derive(Default)]
    struct RecordingPresenter {
        calls: Mutex<Vec<String>>,
    }

    impl RecordingPresenter {
        fn record(&self, call: String) -> Result<(), OverlayError> {
            self.calls.lock().unwrap().push(call);
            Ok(())
        }

        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    impl OverlayPresenter for RecordingPresenter {
        fn show_tab(&self, _game: &WindowInfo, anchor: TabAnchor) -> Result<(), OverlayError> {
            self.record(format!("show_tab {anchor:?}"))
        }

        fn set_tab_expanded(&self, expanded: bool) -> Result<(), OverlayError> {
            self.record(format!("expanded {expanded}"))
        }

        fn hide_tab(&self) -> Result<(), OverlayError> {
            self.record("hide_tab".into())
        }

        fn show_shield(&self, _game: &WindowInfo, local: ScreenRect) -> Result<(), OverlayError> {
            self.record(format!("show_shield {},{}", local.x, local.y))
        }

        fn hide_shield(&self) -> Result<(), OverlayError> {
            self.record("hide_shield".into())
        }
    }

    fn game() -> WindowInfo {
        WindowInfo { title: "Pokemon TCG Live".into(), pid: 4242, x: 0, y: 0, width: 1280, height: 748 }
    }

    fn continue_label() -> Option<TextMatch> {
        Some(TextMatch { text: "Continue".into(), x: 2000, y: 1300, width: 200, height: 40 })
    }

    fn results_screen() -> ScriptedProbe {
        let probe = ScriptedProbe { continue_label: continue_label(), ..ScriptedProbe::default() };
        probe.tab.set(true);
        probe
    }

    #[test]
    fn match_shows_the_corner_tab() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        assert!(ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &ScriptedProbe::default(), &presenter));
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls(), vec!["show_tab Corner"]);
    }

    #[test]
    fn results_raise_the_center_tab_and_shield() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &results_screen(), &presenter);
        assert_eq!(ctx.state.name(), "Results");
        assert_eq!(presenter.calls(), vec!["show_tab Center", "show_shield 930,638"]);
    }

    #[test]
    fn repeated_polls_do_not_re_render() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        for _ in 0..5 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(presenter.calls().len(), 2);
    }

    #[test]
    fn open_drawer_keeps_the_shield_up() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        probe.tab.set(false);
        probe.drawer.set(true);
        for _ in 0..5 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(ctx.state.name(), "Results");
        assert!(ctx.state.shield_rect().is_some());
    }

    #[test]
    fn saving_lowers_the_shield_and_tucks_the_tab() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        ctx.apply(OverlayEvent::LogSaved);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        assert_eq!(presenter.calls()[2..], ["show_tab CenterTucked", "hide_shield"]);
    }

    #[test]
    fn results_gone_returns_the_tab_to_the_corner() {
        let presenter = RecordingPresenter::default();
        let probe = results_screen();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        probe.tab.set(false);
        for _ in 0..3 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(ctx.state, OverlayState::InMatch);
        assert_eq!(presenter.calls()[2..], ["show_tab Corner", "hide_shield"]);
    }

    #[test]
    fn unlocated_continue_shows_the_tab_without_a_shield() {
        let presenter = RecordingPresenter::default();
        let probe = ScriptedProbe::default();
        probe.tab.set(true);
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        assert_eq!(presenter.calls(), vec!["show_tab Center"]);
    }

    #[test]
    fn window_lost_hides_everything() {
        let presenter = RecordingPresenter::default();
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &results_screen(), &presenter);
        assert!(!ctx.poll(&FixedWindow(None), &BlankFrames, &results_screen(), &presenter));
        assert_eq!(ctx.state, OverlayState::NoWindow);
        assert_eq!(presenter.calls()[2..], ["hide_tab", "hide_shield"]);
    }

    #[test]
    fn continue_lookup_is_throttled_until_found() {
        let presenter = RecordingPresenter::default();
        let probe = ScriptedProbe::default();
        probe.tab.set(true);
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        for _ in 0..8 {
            ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &probe, &presenter);
        }
        assert_eq!(probe.continue_calls.get(), 2);
    }

    struct FlakyPresenter {
        failing: std::sync::atomic::AtomicBool,
    }

    impl FlakyPresenter {
        fn result(&self) -> Result<(), OverlayError> {
            if self.failing.load(Ordering::Relaxed) {
                Err(OverlayError::WindowUnavailable { label: "capture-tab" })
            } else {
                Ok(())
            }
        }
    }

    impl OverlayPresenter for FlakyPresenter {
        fn show_tab(&self, _game: &WindowInfo, _anchor: TabAnchor) -> Result<(), OverlayError> {
            self.result()
        }

        fn set_tab_expanded(&self, _expanded: bool) -> Result<(), OverlayError> {
            self.result()
        }

        fn hide_tab(&self) -> Result<(), OverlayError> {
            self.result()
        }

        fn show_shield(&self, _game: &WindowInfo, _local: ScreenRect) -> Result<(), OverlayError> {
            self.result()
        }

        fn hide_shield(&self) -> Result<(), OverlayError> {
            self.result()
        }
    }

    #[test]
    fn overlay_errors_are_recorded_then_cleared() {
        let presenter = FlakyPresenter { failing: AtomicBool::new(true) };
        let mut ctx = EngineCtx::new(OverlayState::NoWindow);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &ScriptedProbe::default(), &presenter);
        assert_eq!(ctx.overlay_error(), Some("overlay window `capture-tab` is unavailable"));
        presenter.failing.store(false, Ordering::Relaxed);
        ctx.poll(&FixedWindow(Some(game())), &BlankFrames, &ScriptedProbe::default(), &presenter);
        assert_eq!(ctx.overlay_error(), None);
    }
}
