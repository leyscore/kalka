// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What some elements of a web page are for, read from the document and changed in it: form fields,
//! tables, what opens and closes, and how an element looks under the pointer or on another screen.
//!
//! Every edit is made in the step of undo that is open, or is one of its own. Documents come from
//! strangers: what is read is counted, and a page made to be slow is left as it is written.
mod field;
mod moving;
mod opens;
mod rules;
mod selector;
mod state;
mod table;

pub use field::{Choice, Field, FieldEdit, FieldHas, edit_field, field_of, field_words, type_in_field};
pub use moving::moving;
pub use opens::{Disclosure, Opens, disclosed, disclosure_of, opened_for, set_open};
pub use selector::On;
pub use state::{Media, NewState, State, add_state, is_value, read_media, remove_state, set_value, states_of, width_for, windows_of};
pub use table::{Cell, Row, Table, TableEdit, delete_cells, duplicate_cells, edit_table, read_table, table_around};

use kalka_doc::{Doc, Id, Kind, NONE, Name, name};

/// The elements straight in one: no text, no comment.
fn elements(d: &Doc, id: Id) -> impl Iterator<Item = Id> + '_ {
    d.children(id).filter(|c| d.node(*c).kind() == Kind::Element)
}
fn tag_of(d: &Doc, id: Id) -> &'static str {
    if d.has(id) && d.node(id).kind() == Kind::Element { d.node(id).tag() } else { "" }
}
/// The elements with a tag in one, none of them in another.
fn within(d: &Doc, id: Id, tag: &str) -> Vec<Id> {
    let tag = Name::of(tag);
    d.walk(id).skip(1).filter(|i| d.node(*i).tag_name() == tag && !d.up(*i).skip(1).take_while(|u| *u != id).any(|u| d.node(u).tag_name() == tag)).collect()
}
fn attr<'a>(d: &'a Doc, id: Id, name: &str) -> &'a str {
    d.attr(id, Name::of(name))
}
fn has(d: &Doc, id: Id, name: &str) -> bool {
    d.has_attr(id, Name::of(name))
}
/// Switches on an attribute that says nothing more, or takes it away.
fn flag(d: &mut Doc, id: Id, name: &str, on: bool) {
    if on { d.set_attr(id, Name::of(name), "") } else { d.remove_attr(id, Name::of(name)) }
}
/// Spaces as a browser shows them.
fn collapsed(s: &str) -> String {
    s.split_ascii_whitespace().collect::<Vec<_>>().join(" ")
}
/// Makes these the only words of an element.
fn say(d: &mut Doc, id: Id, text: &str) {
    let all: Vec<Id> = d.children(id).collect();
    if let [one] = all[..]
        && d.node(one).kind() == Kind::Text
    {
        return d.set_text(one, text);
    }
    for c in all {
        d.remove(c)
    }
    if !text.is_empty() {
        let t = d.create_text(text);
        d.insert(t, id, NONE)
    }
}
/// Copies an element beside others. An `id` names one element of a page: the copy goes without those in it.
fn copy_before(d: &mut Doc, id: Id, parent: Id, before: Id) -> Id {
    let new = d.copy(id);
    for i in d.walk(new).collect::<Vec<_>>() {
        if d.has_attr(i, name::ID) {
            d.remove_attr(i, name::ID)
        }
    }
    d.insert(new, parent, before);
    new
}

/// Whether an element only holds what belongs to it: the words of a field, the rows of a table. Others
/// cannot go in it, nor what is in it out.
pub fn is_shut(d: &Doc, id: Id) -> bool {
    matches!(tag_of(d, id), "input" | "textarea" | "select" | "optgroup" | "table" | "thead" | "tbody" | "tfoot" | "tr" | "colgroup")
}
/// What moves when a layer is moved: the table of a cell, which has no place of its own.
pub fn mover(d: &Doc, id: Id) -> Id {
    let mut at = id;
    while let Some(p) = d.parent(at).filter(|p| is_shut(d, *p)) {
        at = p
    }
    at
}
