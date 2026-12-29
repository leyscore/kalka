// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a component behaves: which control it is, what plays each of its roles, and how it looks while one
//! uses it. A prototype then runs its instances as that control.
use super::Pick;
use super::bits::*;
use super::component::section;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id};
use kalka_parts as parts;
use kalka_parts::{CONTROL_KINDS, Control, ControlKind as Kind, ControlRange as Range, LOOKS, Property, PropertyKind, Role, Takes};
use kalka_ui::{Edit, Icon, Item, Look, bx};

/// What a menu of the section is for.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Tray {
    Kind,
    Role(&'static str),
    /// The value of a variant property that means on, and off.
    On(&'static str),
    Off(&'static str),
    Looks,
    Look(&'static str),
}

/// What is changed of it, always for a component or the set of its variants.
#[derive(Clone, Debug)]
pub enum Change {
    /// None: it is only a component again.
    Kind(Option<&'static str>),
    /// By its property, or nothing any more.
    Tie(&'static str, Option<String>),
    /// What the role needs is made: a frame, a text, or a property.
    Make(&'static str),
    Mean(&'static str, String, String),
    Range(Range),
    Looks(Option<String>),
    Look(&'static str, Option<String>),
}

fn to(owner: Id, c: Change) -> crate::Msg {
    change(super::Change::Behave(owner, c))
}

/// How people read a kind.
pub(super) fn kind_name(k: &Kind) -> &'static str {
    match k.id {
        "button" => "Button",
        "toggle" => "Toggle",
        "switch" => "Switch",
        "checkbox" => "Checkbox",
        "radio" => "Radio button",
        "radioGroup" => "Radio group",
        "toggleGroup" => "Toggle group",
        "textField" => "Text field",
        "textarea" => "Text area",
        "numberField" => "Number field",
        "slider" => "Slider",
        "progress" => "Progress bar",
        "tabs" => "Tabs",
        "collapsible" => "Collapsible",
        _ => "Accordion",
    }
}
fn role_name(k: &Kind, role: &str) -> &'static str {
    match (role, k.id) {
        ("disabled", _) => "Disabled",
        ("value", "textField" | "textarea") => "Typed text",
        ("value", _) => "On",
        ("thumb", _) => "Thumb",
        ("indicator", "progress") => "Filled part",
        ("indicator", _) => "Mark",
        ("items", _) => "Items",
        ("filled", _) => "Filled",
        ("text", _) => "Number shown",
        ("increment", _) => "Plus button",
        ("decrement", _) => "Minus button",
        ("track", _) => "Track",
        ("range", _) => "Filled part",
        ("list", _) => "Tab list",
        ("panels", _) => "Panels",
        ("open", _) => "Open",
        ("trigger", _) => "Header",
        ("content", _) => "Content",
        _ => "Other",
    }
}
fn look_name(l: &str) -> &'static str {
    match l {
        "rest" => "At rest",
        "hover" => "Hovered",
        "pressed" => "Pressed",
        "focus" => "Focused",
        _ => "Disabled",
    }
}

// ---- what a change does

/// What is called like a role plays it, and a property with two of the looks or more says them.
fn guess(c: &mut Control, all: &[Property]) {
    for r in c.kind.roles.iter().filter(|r| c.tied(r.id).is_none()).collect::<Vec<_>>() {
        let named = |p: &&Property| [r.id, role_name(c.kind, r.id)].iter().any(|w| p.name.trim().eq_ignore_ascii_case(w));
        let free = |p: &&Property| r.takes.fits(p) && c.kind.roles.iter().all(|o| c.tied(o.id).is_none_or(|t| t.property != p.id));
        if let Some(p) = all.iter().filter(free).find(named) {
            c.tie(r.id, p);
        }
    }
    if c.looks.is_none() {
        for p in all.iter().filter(|p| p.kind == PropertyKind::Variant) {
            let mut with = c.clone();
            if with.follow_looks(p) && with.looks.as_ref().is_some_and(|l| l.values.len() > 1) {
                *c = with;
                break;
            }
        }
    }
}

pub(super) fn run(k: &mut Kalka, owner: Id, c: Change) {
    let tab = k.now_mut();
    let Some(canvas) = &tab.canvas else { return };
    let d = &mut tab.edit.doc;
    let all = parts::control_properties(d, owner);
    let find = |id: &str| all.iter().find(|p| p.id == id);
    let was = Control::of(d, owner);
    if let Change::Kind(kind) = c {
        let Some(kind) = kind.and_then(Kind::of) else { return parts::remove_control(d, owner) };
        let mut new = Control::new(kind);
        // What played a role of the same name still does.
        for (r, t) in was.iter().flat_map(|w| w.kind.roles.iter().filter_map(|r| Some((r, w.tied(r.id)?)))) {
            if let Some(p) = find(&t.property)
                && new.tie(r.id, p)
            {
                new.set_on_off(r.id, &t.on, &t.off)
            }
        }
        if let Some(w) = was {
            (new.range, new.looks) = (w.range, w.looks)
        }
        guess(&mut new, &all);
        return new.save(d, owner);
    }
    let Some(mut new) = was else { return };
    match c {
        Change::Kind(_) => {}
        Change::Tie(r, None) => new.untie(r),
        Change::Tie(r, Some(p)) => {
            if let Some(p) = find(&p) {
                new.tie(r, p);
            }
        }
        Change::Make(r) => {
            let Some(role) = new.kind.role(r) else { return };
            let name = t(role_name(new.kind, r));
            if role.takes != Takes::Flag {
                let sizes = |id: Id| canvas.rect_of(&tab.edit.doc, id).map_or([0.0; 2], |r| [r.w, r.h]);
                let homes = if parts::is_set(&tab.edit.doc, owner) { parts::variants(&tab.edit.doc, owner) } else { vec![owner] };
                let sizes: std::collections::HashMap<Id, [f32; 2]> = homes.into_iter().map(|h| (h, sizes(h))).collect();
                parts::make_part(&mut tab.edit.doc, owner, r, name, &|id| sizes.get(&id).copied().unwrap_or_default());
                return;
            }
            d.begin("Add part");
            let free = parts::free_name(d, owner, name);
            let id = parts::add_property(d, owner, PropertyKind::Boolean, &free, "false");
            if let Some(p) = parts::control_properties(d, owner).iter().find(|p| p.id == id) {
                new.tie(r, p);
            }
            new.save(d, owner);
            d.commit();
            return;
        }
        Change::Mean(r, on, off) => new.set_on_off(r, &on, &off),
        Change::Range(r) => new.range = r,
        Change::Looks(None) => new.looks = None,
        Change::Looks(Some(p)) => {
            if let Some(p) = find(&p) {
                new.follow_looks(p);
            }
        }
        Change::Look(l, v) => {
            if let Some(looks) = &mut new.looks {
                match v {
                    Some(v) => looks.values.insert(l, v),
                    None => looks.values.remove(l),
                };
            }
        }
    }
    new.save(&mut k.now_mut().edit.doc, owner)
}

// ---- the section

pub(super) fn view<'a>(ui: &mut U<'a>, k: &'a Kalka, owner: Id) {
    let d = &k.now().edit.doc;
    let c = Control::of(d, owner);
    let kinds = || {
        let mut v: Vec<_> = CONTROL_KINDS.iter().map(|x| Item::new(t(kind_name(x)), to(owner, Change::Kind(Some(x.id)))).on(c.as_ref().is_some_and(|c| c.kind == x))).collect();
        if c.is_some() {
            v.extend([Item::LINE, Item::new(t("Remove behaviour"), to(owner, Change::Kind(None)))])
        }
        v
    };
    let Some(c) = &c else {
        section(ui, "Behaviour", |ui| small_menu(ui, k, Icon::Plus, "Make it a control", Pick::Behave(Tray::Kind), kinds), |ui| {
            note(ui, t("Make it a button, a switch or tabs that work when the design is played."))
        });
        return;
    };
    section(ui, "Behaviour", |_| {}, |ui| {
        named(ui, "kind", t("Works as"), |ui| choice(ui, k, Pick::Behave(Tray::Kind), t(kind_name(c.kind)), kinds));
        let all = parts::control_properties(d, owner);
        let lacks = c.lacks(d, owner);
        for r in c.kind.roles {
            role(ui, k, owner, c, *r, &all, lacks.contains(&r.id))
        }
        if c.kind.counts {
            numbers(ui, owner, c.range)
        }
        looks(ui, k, owner, c, &all);
        if !lacks.is_empty() {
            note(ui, t("It does not work yet: choose what plays the marked roles, or have it made."))
        }
    })
}

fn role(ui: &mut U, k: &Kalka, owner: Id, c: &Control, r: Role, all: &[Property], lacks: bool) {
    let fit: Vec<&Property> = all.iter().filter(|p| r.takes.fits(p)).collect();
    let tie = c.tied(r.id);
    let now = tie.and_then(|t| fit.iter().find(|p| p.id == t.property));
    let shown = match now {
        Some(p) => p.name.clone(),
        None if r.needed => t("Choose…").into(),
        None => t("None").into(),
    };
    ui.row(("role", r.id), bx().fill_w().h(28.0).mid().gap(4.0), |ui| {
        named(ui, "of", t(role_name(c.kind, r.id)), |ui| {
            choice(ui, k, Pick::Behave(Tray::Role(r.id)), &shown, || {
                let mut v: Vec<_> = fit.iter().map(|p| Item::new(&p.name, to(owner, Change::Tie(r.id, Some(p.id.clone())))).on(now.is_some_and(|n| n.id == p.id))).collect();
                if !v.is_empty() {
                    v.push(Item::LINE)
                }
                v.push(Item::new(t(if r.takes == Takes::Part { "Make a frame for it" } else { "New property" }), to(owner, Change::Make(r.id))).icon(Icon::Plus));
                if tie.is_some() {
                    v.push(Item::new(t("None"), to(owner, Change::Tie(r.id, None))))
                }
                v
            })
        });
        if lacks {
            ui.row("lacks", bx().size(16.0, 28.0).center(), |ui| {
                ui.icon(Icon::Alert, 14.0, kalka_ui::theme::WARN);
            })
            .tip(t("Needed"), "");
        }
    });
    // Which variants are the two sides of it.
    if let (Some(p), Some(tie)) = (now.filter(|p| p.kind == PropertyKind::Variant), tie) {
        let side = |ui: &mut U, tray: Tray, words: &'static str, now: &str, with: &dyn Fn(&str) -> Change| {
            named(ui, (r.id, words), t(words), |ui| choice(ui, k, Pick::Behave(tray), now, || p.options.iter().map(|o| Item::new(o, to(owner, with(o))).on(o == now)).collect()))
        };
        side(ui, Tray::On(r.id), "Yes is", &tie.on, &|v| Change::Mean(r.id, v.into(), tie.off.clone()));
        side(ui, Tray::Off(r.id), "No is", &tie.off, &|v| Change::Mean(r.id, tie.on.clone(), v.into()))
    }
}

fn numbers(ui: &mut U, owner: Id, r: Range) {
    let one = |ui: &mut U, label: &'static str, now: f64, set: fn(&mut Range, f64)| {
        ui.value(label, &trim(now), Look { label, ..Look::default() }, move |e| {
            let v = match e {
                Edit::Done(s) => s.trim().replace(',', ".").parse::<f64>().ok(),
                Edit::Step(by) => Some(now + f64::from(by) * r.step),
                _ => None,
            };
            let mut new = r;
            if let Some(v) = v {
                set(&mut new, v)
            }
            if new == r || !new.works() { msg(super::Msg::Typing) } else { to(owner, Change::Range(new)) }
        });
    };
    named(ui, "ends", t("From, to"), |ui| {
        ui.row("two", bx().fill_w().gap(6.0), |ui| {
            one(ui, "≥", r.min, |r, v| r.min = v);
            one(ui, "≤", r.max, |r, v| r.max = v);
        });
    });
    named(ui, "step", t("Step, start"), |ui| {
        ui.row("two", bx().fill_w().gap(6.0), |ui| {
            one(ui, "±", r.step, |r, v| r.step = v);
            one(ui, "=", r.start, |r, v| r.start = v);
        });
    });
}
fn trim(n: f64) -> String {
    let s = format!("{n:.4}");
    s.trim_end_matches('0').trim_end_matches('.').into()
}

/// Which variant shows while the pointer is over it, while it is pressed.
fn looks(ui: &mut U, k: &Kalka, owner: Id, c: &Control, all: &[Property]) {
    let fit: Vec<&Property> = all.iter().filter(|p| p.kind == PropertyKind::Variant).collect();
    if fit.is_empty() && c.looks.is_none() {
        return;
    }
    let now = c.looks.as_ref().and_then(|l| fit.iter().find(|p| p.id == l.property));
    named(ui, "looks", t("States"), |ui| {
        choice(ui, k, Pick::Behave(Tray::Looks), now.map_or(t("None"), |p| &p.name), || {
            let mut v: Vec<_> = fit.iter().map(|p| Item::new(&p.name, to(owner, Change::Looks(Some(p.id.clone())))).on(now.is_some_and(|n| n.id == p.id))).collect();
            if c.looks.is_some() {
                v.extend([Item::LINE, Item::new(t("None"), to(owner, Change::Looks(None)))])
            }
            v
        })
    });
    let (Some(p), Some(l)) = (now, &c.looks) else { return };
    for (look, _) in LOOKS {
        let v = l.values.get(look);
        named(ui, ("look", look), t(look_name(look)), |ui| {
            choice(ui, k, Pick::Behave(Tray::Look(look)), v.map_or(t("None"), |v| v), || {
                let mut items: Vec<_> = p.options.iter().map(|o| Item::new(o, to(owner, Change::Look(look, Some(o.clone())))).on(Some(o) == v)).collect();
                items.push(Item::new(t("None"), to(owner, Change::Look(look, None))).on(v.is_none()));
                items
            })
        })
    }
}

/// What the panel says of an instance that is a control.
pub(super) fn told(d: &Doc, instance: Id) -> Option<String> {
    let c = parts::control_shown(d, instance)?;
    Some(say("Works as: {0}", &[&t(kind_name(c.kind))]))
}
