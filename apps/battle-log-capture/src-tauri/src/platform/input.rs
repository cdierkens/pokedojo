use enigo::{Button, Coordinate, Direction, Enigo, Mouse, Settings};

use crate::ports::InputController;

/// Simulates mouse clicks via `enigo`.
pub struct EnigoInput;

impl InputController for EnigoInput {
    fn click(&self, x: i32, y: i32) -> Result<(), String> {
        let mut enigo = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
        enigo.move_mouse(x, y, Coordinate::Abs).map_err(|e| e.to_string())?;
        enigo.button(Button::Left, Direction::Click).map_err(|e| e.to_string())?;
        Ok(())
    }
}