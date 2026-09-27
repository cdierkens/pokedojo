/// Capture engine state machine. Pure — no side effects.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureState {
    Idle,
    PermissionRequired,
    Watching,
    LogTabDetected,
    PanelOpened,
    ExportDetected,
    ExportPressed,
    Captured,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureEvent {
    WindowFound,
    WindowLost,
    PermissionDenied,
    LogTabFound,
    LogTabClicked,
    ExportFound,
    ExportClicked,
    LogCaptured,
    CooldownElapsed,
}

impl std::fmt::Display for CaptureState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

/// Advance the capture state machine. Unknown (state, event) pairs are no-ops.
pub fn next(state: CaptureState, event: CaptureEvent) -> CaptureState {
    use CaptureEvent::*;
    use CaptureState::*;
    match (state, event) {
        (Idle, WindowFound) => Watching,
        (Idle, PermissionDenied) => PermissionRequired,
        (PermissionRequired, WindowFound) => Watching,
        (PermissionRequired, WindowLost) => Idle,
        (Watching, LogTabFound) => LogTabDetected,
        (Watching, WindowLost) => Idle,
        (LogTabDetected, LogTabClicked) => PanelOpened,
        (LogTabDetected, WindowLost) => Idle,
        (PanelOpened, ExportFound) => ExportDetected,
        (PanelOpened, WindowLost) => Idle,
        (ExportDetected, ExportClicked) => ExportPressed,
        (ExportDetected, WindowLost) => Idle,
        (ExportPressed, LogCaptured) => Captured,
        (ExportPressed, WindowLost) => Idle,
        (Captured, CooldownElapsed) => Watching,
        (Captured, WindowLost) => Idle,
        _ => state,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_to_watching_on_window_found() {
        assert_eq!(next(CaptureState::Idle, CaptureEvent::WindowFound), CaptureState::Watching);
    }

    #[test]
    fn idle_to_permission_required_on_denied() {
        assert_eq!(next(CaptureState::Idle, CaptureEvent::PermissionDenied), CaptureState::PermissionRequired);
    }

    #[test]
    fn permission_required_to_watching_on_window_found() {
        assert_eq!(next(CaptureState::PermissionRequired, CaptureEvent::WindowFound), CaptureState::Watching);
    }

    #[test]
    fn permission_required_to_idle_on_window_lost() {
        assert_eq!(next(CaptureState::PermissionRequired, CaptureEvent::WindowLost), CaptureState::Idle);
    }

    #[test]
    fn watching_to_log_tab_detected_on_log_tab_found() {
        assert_eq!(next(CaptureState::Watching, CaptureEvent::LogTabFound), CaptureState::LogTabDetected);
    }

    #[test]
    fn log_tab_detected_to_panel_opened_on_click() {
        assert_eq!(next(CaptureState::LogTabDetected, CaptureEvent::LogTabClicked), CaptureState::PanelOpened);
    }

    #[test]
    fn panel_opened_to_export_detected_on_export_found() {
        assert_eq!(next(CaptureState::PanelOpened, CaptureEvent::ExportFound), CaptureState::ExportDetected);
    }

    #[test]
    fn export_detected_to_export_pressed_on_click() {
        assert_eq!(next(CaptureState::ExportDetected, CaptureEvent::ExportClicked), CaptureState::ExportPressed);
    }

    #[test]
    fn export_pressed_to_captured_on_log_captured() {
        assert_eq!(next(CaptureState::ExportPressed, CaptureEvent::LogCaptured), CaptureState::Captured);
    }

    #[test]
    fn captured_back_to_watching_after_cooldown() {
        assert_eq!(next(CaptureState::Captured, CaptureEvent::CooldownElapsed), CaptureState::Watching);
    }

    #[test]
    fn window_lost_returns_to_idle_from_any_active_state() {
        assert_eq!(next(CaptureState::Watching, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::LogTabDetected, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::PanelOpened, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::ExportDetected, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::ExportPressed, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::Captured, CaptureEvent::WindowLost), CaptureState::Idle);
    }

    #[test]
    fn unknown_pairs_are_noops() {
        assert_eq!(next(CaptureState::Idle, CaptureEvent::LogCaptured), CaptureState::Idle);
        assert_eq!(next(CaptureState::Captured, CaptureEvent::LogTabFound), CaptureState::Captured);
    }
}