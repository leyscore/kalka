// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Versions of a request, side by side until the person keeps one. A page keeps those that wait for a choice
//! as the official app does (`versionSets`), so that the choice is still there when the document is opened
//! again. Each change is a part of the step that makes or moves the frames.
use kalka_doc::{Doc, Id};
use kalka_style::props::{self, Members, text_of};
use serde_json::{Value, json};

const SETS: &str = "versionSets";

/// One version: the frame it is written in, by its `data-kalka-id`.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Take {
    pub id: String,
    /// A, B, C.
    pub letter: String,
    /// The direction it takes: `classic`, `bold`, `minimal` or `mix`.
    pub theme: String,
    /// Its name, as the person reads it.
    pub label: String,
    /// The layer to change: the frame, or in it the copy of the layer the person meant.
    pub target: String,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Set {
    pub id: String,
    pub request: String,
    pub takes: Vec<Take>,
    /// The frame they are versions of, whose place the kept one takes; empty for none.
    pub original: String,
}

impl Set {
    fn read(v: &Value) -> Option<Set> {
        let v = v.as_object().filter(|v| text_of(v, "kind") == "versions" && text_of(v, "status") != "decided")?;
        let word = |m: &Members, k: &str| text_of(m, k).to_string();
        let one = |f: &Value| f.as_object().map(|f| Take { id: word(f, "id"), letter: word(f, "letter"), theme: word(f, "theme"), label: word(f, "label"), target: word(f, "targetId") });
        let s = Set { id: word(v, "id"), request: word(v, "request"), takes: v.get("frames")?.as_array()?.iter().filter_map(one).collect(), original: word(v, "originalId") };
        (!s.id.is_empty() && !s.takes.is_empty()).then_some(s)
    }
    fn write(&self, page: &str) -> Value {
        let takes: Vec<Value> = self.takes.iter().map(|t| json!({ "id": t.id, "letter": t.letter, "theme": t.theme, "label": t.label, "targetId": t.target })).collect();
        let original = if self.original.is_empty() { Value::Null } else { self.original.as_str().into() };
        json!({ "id": self.id, "kind": "versions", "pageId": page, "request": self.request, "frames": takes, "originalId": original, "status": "ready" })
    }
    /// Its frames that are still on the page.
    pub fn there<'a>(&'a self, d: &'a Doc, page: usize) -> impl Iterator<Item = (Id, &'a Take)> {
        let body = d.pages()[page].body;
        self.takes.iter().filter_map(move |t| Some((d.by_kalka_id(&t.id).filter(|f| d.parent(*f) == Some(body))?, t)))
    }
}

/// Those of a page that wait for a choice.
pub fn sets(d: &Doc, page: usize) -> Vec<Set> {
    match props::member(d, d.pages()[page].body, SETS) {
        Some(Value::Array(all)) => all.iter().filter_map(Set::read).collect(),
        _ => vec![],
    }
}
/// Puts a set in the place of the one of its id, or after the others.
pub fn put(d: &mut Doc, page: usize, s: &Set) {
    let v = s.write(&d.pages()[page].id);
    change(d, page, |all| match all.iter().position(|x| x["id"] == s.id.as_str()) {
        Some(i) => all[i] = v,
        None => all.push(v),
    })
}
/// The choice is made.
pub fn drop(d: &mut Doc, page: usize, id: &str) {
    change(d, page, |all| all.retain(|x| x["id"] != id))
}
fn change(d: &mut Doc, page: usize, f: impl FnOnce(&mut Vec<Value>)) {
    let body = d.pages()[page].body;
    let mut all = match props::member(d, body, SETS) {
        Some(Value::Array(all)) => all,
        _ => vec![],
    };
    f(&mut all);
    props::set(d, body, [(SETS, (!all.is_empty()).then_some(Value::Array(all)))])
}

#[test]
fn a_set_is_there_until_the_choice_and_undone_with_its_step() {
    let mut d = kalka_files::blank();
    let f = kalka_files::add_artboard(&mut d, 0, "A", (0.0, 0.0, 10.0, 10.0));
    let id = d.lasting_id(f);
    d.start_history();
    let one = Set { id: "s".into(), request: "Warmer".into(), takes: vec![Take { id: id.clone(), letter: "A".into(), target: id, ..Take::default() }], original: String::new() };
    d.begin("Versions");
    put(&mut d, 0, &one);
    put(&mut d, 0, &one);
    d.commit();
    assert_eq!((sets(&d, 0), one.there(&d, 0).count()), (vec![one.clone()], 1));
    d.begin("Keep");
    drop(&mut d, 0, "s");
    d.commit();
    assert!(sets(&d, 0).is_empty());
    d.undo();
    assert_eq!(sets(&d, 0), [one]);
}
