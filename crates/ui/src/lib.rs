// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The interface. Each frame, the app says what there is; this crate lays it out, draws it, and turns
//! what the person does into the app's messages.
//!
//! ```
//! use kalka_ui::*;
//!
//! struct Counter(i32);
//! #[derive(Clone)]
//! enum Msg { More }
//!
//! impl App for Counter {
//!     type Msg = Msg;
//!     fn view<'a>(&'a self, ui: &mut Ui<'a, Msg>) {
//!         ui.row("all", bx().fill().center().gap(8.0).bg(theme::PANEL), |ui| {
//!             ui.text(self.0.to_string(), txt(13.0));
//!             ui.text_button("more", "More", true, Msg::More);
//!         });
//!     }
//!     fn update(&mut self, msg: Msg, _: &mut Cx) {
//!         match msg { Msg::More => self.0 += 1 }
//!     }
//! }
//!
//! let mut h = Harness::new(Counter(0), 200.0, 100.0);
//! h.click_text("More");
//! assert_eq!(h.app.0, 1);
//! ```

/// What the systems know the app by. A trial stands beside the app a person has, and takes nothing of its.
pub const ID: &str = if TRIAL { "design.kalka.rust" } else { "design.kalka.app" };
/// Built to be tried (`KALKA_TRIAL=1`), not to be given.
pub const TRIAL: bool = option_env!("KALKA_TRIAL").is_some();

mod field;
mod harness;
mod host;
mod icons;
mod input;
mod menus;
mod motion;
mod signs;
pub mod theme;
mod tree;
mod ui;
mod widgets;
mod window;

pub use harness::Harness;
pub use host::{App, Asks, Clipboard, Cx, Host, Opens};
pub use icons::Icon;
pub use input::{Act, Button, Cursor, Event, Key, Mods, Pointer, Typed};
pub use kalka_gfx::{Soft, late, Color, Face, Line, Path, Picture, Rect};
pub use motion::Enter;
pub use signs::Sign;
pub use theme::Ink;
pub use tree::{Align, Bx, Float, Frame, Lead, Mark, Para, Thing, Size, Txt, bx, txt};
pub use ui::{Field, On, Painter, Ui, filled};
pub use widgets::{Edit, Item, Look, Press, QUESTION_H, Voice, mark, sheet, title};
pub use window::{Options, Wake, run};
#[cfg(target_arch = "wasm32")]
pub use window::{give_files, give_words, wake_page, run_page};
