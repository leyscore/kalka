// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A prototype being played: the screen, its overlays, what moves between two, what scrolls, and what the
//! pointer and the keys do. The window gives events and a clock to a [`Show`] and draws it.
//!
//! Nothing is painted while something moves. Each frame is cut into the fewest pictures that let its
//! layers go where they have to; threads of their own paint them (`work`), the graphics card keeps and
//! places them (`film`), and those of videos as they come (`reel`). `pose` is the geometry, `fade`
//! what turns into something else, `stage` the device around, `show` the clock.
//!
//! What is played is the document itself, followed as it changes: an edit shows at once. When playing
//! changes it, as a control or a variable does, a copy plays instead (`live`).

mod drive;
mod fade;
mod film;
mod held;
mod live;
mod pose;
mod reel;
mod scenes;
mod show;
mod stage;
mod touch;
mod turn;
mod work;

pub use held::{Held, Place};
pub use reel::Playing;
pub use scenes::Reel;
pub use show::Show;
pub use stage::Stage;
