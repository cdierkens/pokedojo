/// Capture engine state machine. Pure — no side effects.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureState {
    Idle,
    Watching,
    Detected,
    Clicked,
    Captured,
    PermissionRequired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureEvent {
    WindowFound,
    WindowLost,
    ResultsScreenDetected,
    ButtonClicked,
    LogCaptured,
    CooldownElapsed,
    PermissionDenied,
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
        (Watching, ResultsScreenDetected) => Detected,
        (Watching, WindowLost) => Idle,
        (Detected, ButtonClicked) => Clicked,
        (Detected, WindowLost) => Idle,
        (Clicked, LogCaptured) => Captured,
        (Clicked, WindowLost) => Idle,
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
    fn watching_to_detected_on_results_screen() {
        assert_eq!(next(CaptureState::Watching, CaptureEvent::ResultsScreenDetected), CaptureState::Detected);
    }

    #[test]
    fn detected_to_clicked_on_button_clicked() {
        assert_eq!(next(CaptureState::Detected, CaptureEvent::ButtonClicked), CaptureState::Clicked);
    }

    #[test]
    fn clicked_to_captured_on_log_captured() {
        assert_eq!(next(CaptureState::Clicked, CaptureEvent::LogCaptured), CaptureState::Captured);
    }

    #[test]
    fn captured_back_to_watching_after_cooldown() {
        assert_eq!(next(CaptureState::Captured, CaptureEvent::CooldownElapsed), CaptureState::Watching);
    }

    #[test]
    fn window_lost_returns_to_idle_from_any_active_state() {
        assert_eq!(next(CaptureState::Watching, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::Detected, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::Clicked, CaptureEvent::WindowLost), CaptureState::Idle);
        assert_eq!(next(CaptureState::Captured, CaptureEvent::WindowLost), CaptureState::Idle);
    }

    #[test]
    fn unknown_pairs_are_noops() {
        assert_eq!(next(CaptureState::Idle, CaptureEvent::LogCaptured), CaptureState::Idle);
        assert_eq!(next(CaptureState::Captured, CaptureEvent::ResultsScreenDetected), CaptureState::Captured);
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
}