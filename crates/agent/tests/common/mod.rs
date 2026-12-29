// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document without a window, for agents to work in.
#![allow(dead_code)]
use kalka_agent::{Answer, Desk, Outcome, Studio, Worker, run};
use kalka_canvas::Load;
use kalka_doc::{Doc, Id};
use kalka_gfx::Rect;
use serde_json::Value;
use std::sync::Arc;
use std::sync::mpsc::channel;

pub struct Table {
    pub doc: Doc,
    pub page: usize,
    pub picked: Vec<Id>,
    pub shown: Vec<Id>,
}
impl Table {
    pub fn new() -> Table {
        let mut doc = Doc::new();
        doc.add_page("Page 1");
        doc.start_history();
        Table { doc, page: 0, picked: vec![], shown: vec![] }
    }
    pub fn html(&self) -> String {
        self.doc.outer_html(self.doc.pages()[self.page].body)
    }
}
impl Desk for Table {
    fn doc(&self) -> &Doc {
        &self.doc
    }
    fn doc_mut(&mut self) -> &mut Doc {
        &mut self.doc
    }
    fn page(&self) -> usize {
        self.page
    }
    fn open_page(&mut self, page: usize) {
        self.page = page
    }
    fn picked(&self) -> &[Id] {
        &self.picked
    }
    fn pick(&mut self, ids: Vec<Id>) {
        self.picked = ids
    }
    fn rect_of(&self, _: Id) -> Option<Rect> {
        None
    }
    fn show(&mut self, ids: &[Id]) {
        self.shown = ids.to_vec()
    }
    fn load(&self) -> Load {
        Arc::new(|_| None)
    }
}

/// Runs a tool to its answer, picture included.
pub fn ask(t: &mut Table, w: &mut Worker, name: &str, args: Value) -> Answer {
    match run(t, w, name, &args) {
        Outcome::Done(a) => a,
        Outcome::Look(s) => {
            let (tell, told) = channel();
            Studio::default().take(s, move |a| drop(tell.send(a)));
            told.recv().expect("an answer")
        }
    }
}
/// The same, for what has to work.
pub fn good(t: &mut Table, w: &mut Worker, name: &str, args: Value) -> Answer {
    let a = ask(t, w, name, args);
    assert!(!a.failed, "{name}: {}", a.text);
    a
}
