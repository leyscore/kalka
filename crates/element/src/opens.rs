// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Dialogs, collapsible contents and popovers: they show what they hold once they are open.
use crate::{elements, flag, has, tag_of};
use kalka_doc::{Doc, Id, Kind};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Opens {
    Dialog,
    Details,
    Popover,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Disclosure {
    pub id: Id,
    pub kind: Opens,
    /// Whether the page starts with it open, which nothing does with a popover.
    pub open: bool,
}

fn own(d: &Doc, id: Id) -> Option<Disclosure> {
    let kind = match tag_of(d, id) {
        "" => return None,
        "dialog" => Opens::Dialog,
        "details" => Opens::Details,
        _ if has(d, id, "popover") => Opens::Popover,
        _ => return None,
    };
    Some(Disclosure { id, kind, open: kind != Opens::Popover && has(d, id, "open") })
}

/// The dialog, details or popover a layer is, or the details it is straight in: only the label of a
/// closed one is there to be clicked.
pub fn disclosure_of(d: &Doc, id: Id) -> Option<Disclosure> {
    own(d, id).or_else(|| own(d, d.parent(id)?).filter(|x| x.kind == Opens::Details))
}

/// The layers that go out of sight when it closes.
pub fn disclosed(d: &Doc, x: &Disclosure) -> Vec<Id> {
    if x.kind != Opens::Details {
        return vec![x.id];
    }
    let label = label_of(d, x.id);
    elements(d, x.id).filter(|c| Some(*c) != label).collect()
}
fn label_of(d: &Doc, id: Id) -> Option<Id> {
    elements(d, id).find(|c| tag_of(d, *c) == "summary")
}

/// What is closed and has to be drawn open for these layers to be seen: they are it, or are in it.
pub fn opened_for(d: &Doc, ids: &[Id]) -> Vec<Id> {
    let mut out = vec![];
    for id in ids {
        let mut from = None;
        for at in d.up(*id) {
            if let Some(x) = own(d, at).filter(|x| !x.open && !out.contains(&x.id)) {
                // The label of a details shows without it.
                let hidden = from.is_some_and(|f| d.node(f).kind() == Kind::Text || Some(f) != label_of(d, at));
                if x.kind != Opens::Details || hidden {
                    out.push(at)
                }
            }
            from = Some(at)
        }
    }
    out
}

/// Has a page start with it open, or closed.
pub fn set_open(d: &mut Doc, id: Id, open: bool) {
    if let Some(x) = disclosure_of(d, id).filter(|x| x.kind != Opens::Popover && x.open != open) {
        flag(d, x.id, "open", open)
    }
}
