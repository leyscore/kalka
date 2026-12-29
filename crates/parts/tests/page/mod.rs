// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Small documents to try things on.
#![allow(dead_code)]
use kalka_doc::{Doc, Id, NONE, Page, name};

/// A document with one page, whose instances follow.
pub fn page(html: &str) -> Doc {
    let mut d = Doc::new();
    let (body, read) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(Page { id: "page".into(), name: read.title, file: "pages/page-1.html".into(), body, head: read.head, internal: false });
    d.start_history();
    kalka_parts::watch(&mut d);
    d
}
pub fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
/// Does something as one step.
pub fn step<T>(d: &mut Doc, f: impl FnOnce(&mut Doc) -> T) -> T {
    d.begin("Test");
    let out = f(d);
    d.commit();
    out
}
/// An instance of a component in the layer `f`.
pub fn placed(d: &mut Doc, component: &str) -> Id {
    let (c, f) = (at(d, component), at(d, "f"));
    kalka_parts::insert_instance(d, c, f, NONE).expect("an instance")
}
pub fn put(d: &mut Doc, parent: Id) -> Id {
    step(d, |d| {
        let new = d.create("div");
        d.insert(new, parent, NONE);
        new
    })
}
/// Writes words in the only text a layer holds, or in the layer itself.
pub fn write(d: &mut Doc, id: Id, words: &str) {
    let run = d.walk(id).find(|i| d.node(*i).kind() == kalka_doc::Kind::Text).expect("a text");
    step(d, |d| d.set_text(run, words))
}
pub fn style(d: &mut Doc, id: Id, prop: &str, value: &str) {
    step(d, |d| d.set_style(id, prop, value))
}
pub fn kid(d: &Doc, id: Id, n: usize) -> Id {
    d.layers(id).nth(n).expect("a layer")
}
pub fn kids(d: &Doc, id: Id) -> usize {
    d.layers(id).count()
}
/// All the pages say, whatever the order of attributes: undo puts one it brings back last.
pub fn whole(d: &Doc) -> String {
    let mut out = String::new();
    for id in d.pages().iter().flat_map(|p| d.walk(p.body)) {
        let mut attrs: Vec<String> = d.node(id).attrs().iter().map(|a| format!("{}={}", a.name.text(), a.value)).collect();
        attrs.sort();
        out.push_str(&format!("\n{}{} {} {}", " ".repeat(d.up(id).count()), d.node(id).tag(), d.node(id).text(), attrs.join(" ")))
    }
    out
}
/// What a layer shows: the page without ids, names and props.
pub fn looks(d: &Doc, id: Id) -> String {
    fn go(d: &Doc, id: Id, top: bool, out: &mut String) {
        if d.node(id).kind() != kalka_doc::Kind::Element {
            out.push_str(d.node(id).text());
            return;
        }
        let css: Vec<_> = kalka_doc::decls(d.attr(id, name::STYLE)).collect();
        out.push_str(&format!("<{} {} {css:?}>", d.node(id).tag(), if !top && d.has_attr(id, name::HIDDEN) { "hidden" } else { "" }));
        for k in d.children(id) {
            go(d, k, false, out)
        }
        out.push_str("</>")
    }
    let mut out = String::new();
    go(d, id, true, &mut out);
    out
}
