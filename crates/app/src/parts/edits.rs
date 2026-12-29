// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the controls of the panels change.
use super::For;
use super::tint::Slide;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, name};
use kalka_jsx::component;
use kalka_parts as parts;
use kalka_parts::{Drives, PropertyKind, Revalued, Set, SlotRules};
use kalka_style::Rgba;

#[derive(Clone, Debug)]
pub enum Change {
    // ---- a component, or a set
    NewProperty(Id, PropertyKind),
    NameProperty(Id, String, String),
    /// What it is worth until an instance says otherwise.
    Default(Id, String, String),
    DropProperty(Id, String),
    MoveProperty(Id, String, usize),
    NewValue(Id, String, String),
    NameValue(Id, String, String, String),
    DropValue(Id, String, String),
    MoveValue(Id, String, usize, usize),
    /// What a variant is worth for a property.
    Variant(Id, String, String),
    Rules(Id, String, SlotRules),
    Describe(Id, String),
    /// Which control it is.
    Behave(Id, super::behave::Change),
    // ---- a layer of a component
    /// Which property decides something of it.
    Drive(Id, Drives, Option<String>),
    /// A new one, from what it is now.
    Expose(Id, Drives),
    ExposeInstance(Id, bool),
    // ---- an instance
    Value(Id, String, String),
    ResetKind(Id, &'static str),
    Fill(Id, Id),
    ClearSlot(Id),
    ResetSlot(Id),
    /// Kept out of the libraries, or back in.
    Hold(Id),
}
impl Change {
    /// What was open closes once it is done.
    pub(super) fn closes(&self) -> bool {
        !matches!(
            self,
            Change::NameProperty(..) | Change::Default(..) | Change::NewValue(..) | Change::NameValue(..) | Change::DropValue(..) | Change::MoveValue(..) | Change::Rules(..) | Change::Describe(..) | Change::NewProperty(..) | Change::Hold(..)
        )
    }
}

/// The name a new property starts from.
fn stem(kind: &PropertyKind) -> &'static str {
    match kind {
        PropertyKind::Text => "Text",
        PropertyKind::Boolean => "Show",
        PropertyKind::Swap => "Instance",
        PropertyKind::Slot => "Slot",
        _ => "Property",
    }
}

/// Changes what a set defines, in one step, and says whether it could.
fn reset_set(k: &mut Kalka, set: Id, label: &str, f: impl FnOnce(&mut Set) -> Revalued) {
    let d = &mut k.now_mut().edit.doc;
    let mut s = Set::of(d, set);
    match f(&mut s) {
        Revalued::Yes => s.save(d, set, label),
        Revalued::No => {}
        Revalued::Clash => k.notice = Some(t("Another variant already has these values.").into()),
    }
}
fn yes(b: bool) -> Revalued {
    if b { Revalued::Yes } else { Revalued::No }
}

pub(super) fn change(k: &mut Kalka, c: Change) {
    let d = &mut k.now_mut().edit.doc;
    match c {
        Change::NewProperty(owner, PropertyKind::Variant) => {
            let mut s = Set::of(d, owner);
            s.add_property(d);
            s.save(d, owner, "Add property");
            open_last(k, owner)
        }
        Change::NewProperty(owner, kind) => {
            let called = parts::free_name(d, owner, stem(&kind));
            let first = match kind {
                PropertyKind::Boolean => "true".to_string(),
                PropertyKind::Swap => parts::own_components(d).into_iter().find(|c| *c != owner).and_then(|c| parts::default_variant(d, c)).map(|c| d.attr(c, name::KALKA_ID).to_string()).unwrap_or_default(),
                PropertyKind::Text => called.clone(),
                _ => String::new(),
            };
            parts::add_property(d, owner, kind, &called, &first);
            open_last(k, owner)
        }
        Change::NameProperty(owner, id, to) => {
            if !to.trim().is_empty() && !parts::rename_property(d, owner, &id, &to) {
                k.notice = Some(say("Another property is already called “{0}”.", &[&to.trim()]))
            }
        }
        Change::Default(owner, id, to) if parts::code::is_coded(d, owner) => {
            if !write_default(d, owner, &id, &to) {
                k.notice = Some(t("The code works this one out: change it there.").into())
            }
        }
        Change::Default(owner, id, to) => {
            if !parts::set_default(d, owner, &id, &to) {
                k.notice = Some(t("This component cannot go there: it would hold itself.").into())
            }
        }
        Change::DropProperty(owner, id) => parts::drop_property(d, owner, &id),
        Change::MoveProperty(owner, id, to) => parts::move_property(d, owner, &id, to),
        Change::NewValue(set, id, v) => reset_set(k, set, "Add value", |s| yes(s.add_value(&id, &v))),
        Change::NameValue(set, id, from, to) => reset_set(k, set, "Rename value", |s| yes(s.rename_value(&id, &from, &to))),
        Change::DropValue(set, id, v) => reset_set(k, set, "Delete value", |s| {
            let heir = s.values(&id).into_iter().find(|o| *o != v);
            s.remove_value(&id, &v, heir.as_deref())
        }),
        Change::MoveValue(set, id, from, to) => reset_set(k, set, "Reorder values", |s| yes(s.move_value(&id, from, to))),
        Change::Variant(v, id, to) => {
            if let Some(set) = parts::set_of(d, v) {
                reset_set(k, set, "Change variant", |s| s.set_value(v, &id, &to))
            }
        }
        Change::Rules(owner, id, r) => parts::set_slot_rules(d, owner, &id, &r),
        Change::Behave(owner, c) => super::behave::run(k, owner, c),
        Change::Describe(c, text) => parts::set_note(d, c, &text),
        Change::Drive(id, what, p) => parts::drive(d, id, what, p.as_deref()),
        Change::Expose(id, what) => {
            let called = d.layer_name(id);
            let called: String = called.chars().take(40).collect();
            let owner = parts::component_around(d, id).map(|c| parts::set_of(d, c).unwrap_or(c));
            if let Some(owner) = owner {
                let stem = if what == Drives::Visible { say("Show {0}", &[&called]) } else { called };
                let free = parts::free_name(d, owner, &stem);
                parts::expose(d, id, what, &free);
            }
        }
        Change::ExposeInstance(id, on) => parts::expose_instance(d, id, on),
        Change::Value(i, id, to) => {
            if !parts::set_property(d, i, &id, &to) {
                k.notice = Some(t("No variant has this value.").into())
            }
        }
        Change::ResetKind(i, kind) => {
            parts::reset_kind(d, i, kind);
        }
        Change::Fill(frame, c) => {
            parts::fill_slot(d, frame, c);
        }
        Change::ClearSlot(frame) => {
            parts::clear_slot(d, frame);
        }
        Change::ResetSlot(frame) => {
            parts::reset_slot(d, frame);
        }
        Change::Hold(c) => {
            let now = d.layer_name(c);
            let to = match now.strip_prefix(['.', '_']) {
                Some(n) => n.to_string(),
                None => format!(".{now}"),
            };
            k.now_mut().edit.rename(c, &to)
        }
    }
}

/// Another default for a property that code has, written in the code.
fn write_default(d: &mut Doc, component: Id, id: &str, to: &str) -> bool {
    let name = id.strip_prefix("code:").unwrap_or(id);
    let new = parts::code::code_of(d, component).and_then(|c| component::with_default(&c, name, to));
    new.is_some_and(|c| component::set_code(d, component, &c, &[]).is_ok())
}
/// The hand moves on the shades of a colour: all of one move is one step.
pub(super) fn slide(k: &mut Kalka, id: Id, i: usize, what: Slide, at: (f32, f32)) {
    let mut tint = k.parts.tint;
    let slid = k.parts.slid;
    let d = &mut k.now_mut().edit.doc;
    let main = !parts::is_instance(d, id);
    let Some(p) = (if main { Some(id) } else { parts::component_of(d, id) }).and_then(|c| parts::properties(d, c).into_iter().nth(i)) else { return };
    let now = if main { p.default.clone() } else { parts::value_of(d, id, &p) };
    let to = super::component::hex(tint.slide(Rgba::parse(&now).unwrap_or(Rgba::BLACK), what, at));
    let before = slid.filter(|s| s.1 == d.rev() && d.steps() >= s.0).map_or(d.steps(), |s| s.0);
    d.reopen(before);
    if !d.is_editing() {
        d.begin("Change color")
    }
    if main { write_default(d, id, &p.id, &to) } else { parts::set_property(d, id, &p.id, &to) };
    d.commit();
    let slid = Some((before, d.rev()));
    (k.parts.tint, k.parts.slid) = (tint, slid)
}

/// The card of the property just made opens: it has to be named.
fn open_last(k: &mut Kalka, owner: Id) {
    let n = parts::defined(&k.now().edit.doc, owner).len();
    k.pop = n.checked_sub(1).map(|i| crate::Pop::Parts(super::Pick::Property(i)))
}

fn kalka_id(d: &Doc, c: Id) -> String {
    d.attr(c, name::KALKA_ID).to_string()
}

/// A component was chosen in the list.
pub(super) fn chosen(k: &mut Kalka, what: For, c: Id) {
    let d = &mut k.now_mut().edit.doc;
    let Some(c) = parts::default_variant(d, c) else { return };
    let done = match what {
        For::Swap(i) => parts::swap(d, i, c) || parts::component_of(d, i) == Some(c),
        For::Value(i, at) => {
            let p = parts::component_of(d, i).and_then(|m| parts::properties(d, m).into_iter().nth(at));
            let id = kalka_id(d, c);
            p.is_some_and(|p| parts::set_property(d, i, &p.id, &id))
        }
        For::Default(owner, at) => {
            let p = parts::defined(d, owner).into_iter().nth(at);
            let id = kalka_id(d, c);
            p.is_some_and(|p| parts::set_default(d, owner, &p.id, &id))
        }
        For::Slot(frame) => parts::fill_slot(d, frame, c).is_some(),
        For::Preferred(owner, at) => {
            let id = kalka_id(d, parts::set_of(d, c).unwrap_or(c));
            if let Some(p) = parts::defined(d, owner).into_iter().nth(at) {
                let mut r = parts::slot_rules(&p);
                if !r.preferred.contains(&id) {
                    r.preferred.push(id)
                }
                parts::set_slot_rules(d, owner, &p.id, &r)
            }
            k.pop = Some(crate::Pop::Parts(super::Pick::Property(at)));
            true
        }
    };
    if !done {
        k.notice = Some(t("This component cannot go there: it would hold itself.").into())
    }
}
