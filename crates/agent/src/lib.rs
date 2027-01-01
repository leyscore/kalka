// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What AI agents can do in a document, and how they reach it. No window here.
//!
//! ```text
//! an agent's program ── kalka --mcp ───────┐
//! an app that speaks HTTP ─────────────────┴─ Server, its own threads
//!                                               │ a Call, then wake
//!                                               ▼
//!                       the window: Call::run ─ run(desk, worker, tool) ─ the document changes
//!                                               │ a picture was asked: a Look
//!                                               ▼
//!                                             Studio, its own thread: opens the page, paints, checks
//! ```
//!
//! The document is only touched on the window's thread, and only for the time of the change itself: HTML
//! of 400 layers takes about a millisecond. A picture never makes the window wait.

pub mod orders;
mod catalog;
mod checks;
mod components;
mod css;
mod desk;
mod former;
mod guide;
mod interactions;
mod launch;
mod live;
mod mcp;
mod motion;
mod patch;
mod read;
mod screens;
mod server;
mod studio;
mod variables;
mod write;

pub use catalog::{ASK, LISTED, PROJECT, REVIEW, RUN, Reader, SHARE, SITE, SITES, Tool, find, named, tools};
pub use desk::{Answer, Desk, Outcome, Worker, do_it, find_by_name, run};
pub use guide::{HOW, ON_A_SITE};
pub use mcp::{Asked, answer, base64, read as read_message};
pub use server::{Address, Call, Choice, Far, Server, bridge, setup};
pub use studio::Studio;

use kalka_doc::{Doc, Id, name};
use serde_json::{Value, json};

/// The tools for a model the app speaks to itself: those a program has in its list, without `off`.
pub fn listed(off: &[String], whole: bool, to: Reader, site: bool) -> Value {
    catalog::list(off, whole, to, site)
}
/// Pictures of frames for one who judges them, with what is cut or missing there, and their layers. The
/// answer comes from another thread.
pub fn portray(desk: &dyn Desk, frames: &[Id], studio: &mut Studio, then: impl FnOnce(Answer) + Send + 'static) {
    let mut words = String::new();
    for f in frames {
        words.push_str(&read::layers(desk, *f))
    }
    let what: Vec<_> = frames.iter().map(|f| (*f, None)).collect();
    studio.take(studio::Shoot::new(desk, &what, studio::Want::Judge, words), then)
}
/// The names of those that change the document.
pub fn changing() -> impl Iterator<Item = &'static str> {
    tools().iter().filter(|t| !t.step.is_empty()).map(|t| t.name)
}
/// The document as it is, in a few words, to say with what the person asks.
pub fn about(desk: &dyn Desk) -> String {
    let mut s = read::brief(desk, 1500);
    if !desk.picked().is_empty() {
        s.push_str("\nSelected: ");
        s.push_str(&read::selection(desk).chars().take(1200).collect::<String>())
    }
    s
}
/// The tool a call runs in the end, and what it is given.
pub fn meant(tool: String, args: Value) -> (String, Value) {
    if tool != catalog::RUN {
        return (tool, args);
    }
    let name = args["name"].as_str().unwrap_or("").to_string();
    (name, args.get("arguments").cloned().unwrap_or(json!({})))
}

/// How agents name a layer: its `data-kalka-id`, or its number here when its file gave it none.
pub fn id_of(d: &Doc, id: Id) -> String {
    match d.attr(id, name::KALKA_ID) {
        "" => format!("n:{id}"),
        s => s.into(),
    }
}
/// The layer an agent names so.
pub fn layer_named(d: &Doc, id: &str) -> Option<Id> {
    d.by_kalka_id(id).or_else(|| id.strip_prefix("n:")?.parse().ok().filter(|i| d.has(*i) && d.is_layer(*i) && d.page_of(*i).is_some()))
}
