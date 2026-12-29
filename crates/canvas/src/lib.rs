// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The artboards on screen.
//!
//! An artboard is a page of its own for the engine, opened on one of the worker threads. The page is
//! drawn there in tiles of 512 pixels, kept on the graphics card. The window only places tiles: it
//! never waits for a page. While the zoom changes, the tiles there are are stretched, and drawn again
//! once it stops; moving an artboard draws nothing again at all.

mod board;
mod camera;
mod eyes;
mod ground;
mod look;
mod movie;
mod page;
mod webp;
mod work;

pub use board::{Canvas, Layer, Sheets, with_sheets};
pub use camera::Camera;
pub use eyes::{Drawer, Eyes, STACK, Seen, Shot};
pub use ground::{Grounds, TAG as GROUND};
pub use look::{AsIf, Look, Outlines, TriedFont, as_if_sheet};
pub use movie::{Moment, Movies, Moving, Open, open_webp};
pub use webp::long_of;
pub use page::{BASE, LAYER, asked_size, mask_of, movie_of, open_board, open_whole, page_as, page_html};
pub use work::{Data, Letters, Load, Wake, app_fonts, layers_of, letters_of, whole};
