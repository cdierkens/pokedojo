//! Probe: can a read-only poll loop observe mouse clicks without any extra
//! permission?
//!
//! Polls `CGEventSourceButtonState` (left button) and `CGEvent::location` at
//! 10ms for a fixed window. If the button state ever reads `true` then reading
//! it is NOT gated behind Input Monitoring / Accessibility, and a poll loop can
//! see a click as a down->up transition without synthesizing any input.
//!
//! This is a diagnostic, not shipped code. Run it, click the mouse a few times
//! while it runs, and read the summary.

use std::time::{Duration, Instant};

use objc2_core_graphics::{CGEvent, CGEventSourceButtonState, CGEventSourceStateID, CGMouseButton};

const WINDOW: Duration = Duration::from_secs(20);
const TICK: Duration = Duration::from_millis(10);

fn main() {
    println!("polling for {}s — click the mouse a few times NOW", WINDOW.as_secs());

    let started = Instant::now();
    let mut was_down = false;
    let mut downs = 0u32;
    let mut ups = 0u32;
    let mut samples = 0u32;
    let mut last_point = None;

    while started.elapsed() < WINDOW {
        // Safe: both calls are pure reads of global state. `CGEvent::new`
        // synthesises a *snapshot* event object to query its location; it is
        // never posted to the event tap, so nothing is sent to the system.
        let down = CGEventSourceButtonState(CGEventSourceStateID::HIDSystemState, CGMouseButton::Left);
        let point = CGEvent::new(None).map(|e| CGEvent::location(Some(&e)));

        samples += 1;
        if down && !was_down {
            downs += 1;
            println!("  t={:>5.2}s  DOWN   cursor={:?}", started.elapsed().as_secs_f64(), point);
        } else if !down && was_down {
            ups += 1;
            println!("  t={:>5.2}s  UP     cursor={:?}", started.elapsed().as_secs_f64(), point);
        }
        if down {
            last_point = point;
        }
        was_down = down;
        if point != last_point && point.is_some() {
            last_point = point;
        }
        std::thread::sleep(TICK);
    }

    println!("\n--- summary ---");
    println!("samples polled:   {samples}");
    println!("button-down seen: {downs}");
    println!("button-up seen:   {ups}");
    if downs > 0 && ups > 0 {
        println!("VERDICT: button state is readable WITHOUT any extra permission.");
        println!("         A poll loop can observe clicks by watching down->up transitions.");
    } else {
        println!("VERDICT: no click observed. Either you did not click, or reading button");
        println!("         state is gated (Input Monitoring / Accessibility). Re-run and click.");
    }
}
