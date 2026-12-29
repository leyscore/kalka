// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka's window. Each part of it is a file with the same four things: a `State` kept in [`Kalka`] or
//! in its [`Tab`], a `Msg`, a `view` that shows, and an `update` that acts. A part never touches the
//! state of another: it sends a [`Command`], or calls a method of `Kalka`.
//!
//! - `shell`: where everything is in the window.
//! - `layout`: where the panels and the tools stand around the canvas, and the canvas over the window.
//! - `bell`: what the app says for a few seconds, and keeps.
//! - `top_bar`, `rail`, `left`, `stage` (the canvas), `design` (the right panel), `tool_bar`.
//! - `home`: the ways to begin and the recent documents, when no document is on screen.
//! - `welcome`: the first questions, and the tour of the editor.
//! - `proto`: the prototype, made in the right panel and on the canvas.
//! - `export`: layers as files, and in the clipboard as something else.
//! - `code`: the picked layers as code, and code as layers.
//! - `parts`: components, variables, styles: their panels.
//! - `folder`: the files of the document's folder, and one of them in the canvas's place.
//! - `settings`: the pages of the settings, in the place of the document.
//! - `agent`: AI agents at work in the documents.
//! - `secrets`: the keys of services, in the system's store.
//! - `person`: the person using the app and the others, as they are drawn.
//! - `files`: opening and saving, by another thread.
//! - `commands`: everything the app can be asked for, with its words and its keys, written once for the
//!   menus, the shortcuts, the Mac's menu bar and the command palette.
//! - `words`: the interface's words in the person's language; `when`: its days and hours.

mod agent;
mod aside;
mod asked;
pub mod bell;
mod build;
pub mod cloud;
mod code;
mod export;
mod command_line;
pub mod commands;
mod design;
mod draw;
mod feel;
mod fill;
mod find;
mod form;
mod folder;
pub mod former;
mod fly;
mod ghost;
mod home;
mod keys;
mod layout;
mod files;
mod knob;
mod over_field;
mod screens;
mod left;
mod link;
pub mod marks;
mod drop;
mod names;
mod palette;
mod panes;
mod parts;
pub mod people;
mod person;
mod products;
mod proto;
pub mod rail;
mod rename;
pub mod renew;
mod reshape;
pub mod secrets;
pub mod server;
pub mod services;
mod settings;
mod shell;
mod sizes;
mod spot;
mod stage;
mod state;
mod tool_bar;
mod top_bar;
mod welcome;
mod when;
mod vision;
mod voice;
mod windows;
mod with_ai;
mod words;

pub use commands::Command;
pub use design::crop::is_ready as crop_is_ready;
pub use design::shade::tried;
pub use command_line::run as without_window;
pub use draw::service::Kind as Drawn;
pub use fill::With;
pub use layout::Spots;
pub use marks::Show;
pub use proto::{FLAG as PLAY, Player};
pub use parts::{Change, Deed, Msg as PartMsg};
pub use agent::chat::Agent;
pub use rail::Panel;
pub use shell::Pop;
pub use state::{Kalka, Msg, Tab};
pub use welcome::{Msg as Welcome, tour::Msg as Tour};
pub use with_ai::Wish;
pub use words::{t, tongue};

/// Of the app, as the person reads it.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// The window could not open: said in the system's own box, since there is nowhere else to say it.
pub fn cannot_open(why: &str) {
    eprintln!("Kalka: {why}");
    words::speak(&kalka_sys::language());
    kalka_sys::say(&format!("{}\n\n{why}", t("Kalka could not open its window. Updating the driver of the graphics card often solves it.")))
}
