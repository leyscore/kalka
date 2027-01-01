// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the right panel says of components: the line of a component, a set or an instance, the
//! properties one defines and those the other gives values to, and which of them drive a layer.
use super::bits::*;
use super::chooser::{self, by_id};
use super::tint::{self, Slide};
use super::{Change, Deed, For, Pick, words};
use crate::{Kalka, commands, t};
use kalka_doc::{Doc, Id};
use kalka_parts as parts;
use kalka_parts::{Drives, Property, PropertyKind, Set};
use kalka_style::{Fill, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Align, Edit, Field, Float, Icon, Item, Key, Look, Mods, bx, title, txt};

/// The component whose code draws a layer that is one, or an instance of one.
pub(crate) fn coded_of(d: &Doc, id: Id) -> Option<Id> {
    let c = if parts::is_instance(d, id) { parts::component_of(d, id)? } else { id };
    parts::code::is_coded(d, c).then_some(c)
}
/// A name of the code as words: `showIcon` is Show icon.
pub(super) fn plain(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c == '_' || c == '-' {
            out.push(' ')
        } else if c.is_uppercase() && out.ends_with(char::is_lowercase) {
            out.push(' ');
            out.extend(c.to_lowercase())
        } else if out.is_empty() {
            out.extend(c.to_uppercase())
        } else {
            out.push(c)
        }
    }
    out
}
pub(super) fn name_of(p: &Property) -> String {
    if p.id.starts_with("code:") { plain(&p.name) } else { p.name.clone() }
}

fn command(k: &Kalka, d: Deed) -> Item<crate::Msg> {
    commands::item(k, commands::Command::Part(d))
}
fn do_it(d: Deed) -> crate::Msg {
    crate::Msg::Do(commands::Command::Part(d))
}

/// The line of a component, a set or an instance, in place of the plain name of a layer. `false` when
/// the layer is none of them.
pub(crate) fn head<'a>(k: &'a Kalka, ui: &mut U<'a>, id: Id) -> bool {
    let d = &k.now().edit.doc;
    let (component, set, instance) = (parts::is_component(d, id), parts::is_set(d, id), parts::is_instance(d, id));
    if !(component || set || instance) {
        return false;
    }
    let main = if instance { parts::component_of(d, id) } else { None };
    ui.stack("layer", bx().fill_w().h(44.0), |ui| {
        ui.row("name", bx().fill_w().h(44.0).mid().gap(9.0).pads(0.0, 0.0, 82.0, 0.0), |ui| {
            ui.icon(if set { Icon::Component } else { Icon::Diamond }, 14.0, COMPONENT);
            ui.text(d.layer_name(id), txt(14.0).semibold().color(COMPONENT).fill());
        });
        ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).float(Float::At(5.0, 0.0)), |ui| {
            let coded = coded_of(d, id).is_some();
            if coded {
                small(ui, Icon::Code, "Edit its code", do_it(Deed::EditCode))
            }
            if instance {
                if main.is_some() {
                    small(ui, Icon::Crosshair, "Go to main component", do_it(Deed::GoToMain))
                } else {
                    small(ui, Icon::Again, "Restore main component", do_it(Deed::Restore))
                }
                if !coded {
                    small(ui, Icon::Unlink, "Detach instance", do_it(Deed::Detach))
                }
            } else {
                if !coded {
                    small(ui, Icon::DiamondPlus, "Add variant", do_it(Deed::AddVariant));
                }
                small(ui, Icon::TestTube, "Try it", msg(super::Msg::Play(super::play::Msg::Open(parts::set_of(d, id).unwrap_or(id)))))
            }
            small_menu(ui, k, Icon::More, "More", Pick::More, || more(k, id))
        });
    });
    true
}

/// How the person reads a kind of change.
fn change_name(kind: &str) -> &'static str {
    match kind {
        "text" => "Text",
        "textStyle" => "Text style",
        "fill" => "Fill",
        "stroke" => "Stroke",
        "effect" => "Effects",
        "appearance" => "Appearance",
        "corner" => "Corners",
        "size" => "Size",
        "layout" => "Layout",
        "visibility" => "Visibility",
        "name" => "Name",
        "swap" => "Swapped instances",
        "variables" => "Variables",
        _ => "Everything else",
    }
}
fn more(k: &Kalka, id: Id) -> Vec<Item<crate::Msg>> {
    let d = &k.now().edit.doc;
    if !parts::is_instance(d, id) {
        let held = d.layer_name(id).starts_with(['.', '_']);
        let hide = Item::new(t("Hide when publishing"), change(Change::Hold(id))).on(held);
        let mut v = vec![command(k, Deed::Instance)];
        match (parts::code::is_coded(d, id), parts::is_set(d, id) || parts::set_of(d, id).is_some()) {
            (true, _) => v.push(command(k, Deed::DropCode)),
            (_, true) => v.push(command(k, Deed::AddVariant)),
            _ => v.extend([command(k, Deed::AddVariant), command(k, Deed::ToCode)]),
        }
        v.extend([Item::LINE, hide]);
        return v;
    }
    let kinds = parts::change_kinds(d, id);
    let mut v = vec![command(k, Deed::GoToMain), command(k, Deed::Push), command(k, Deed::ResetAll)];
    if kinds.len() > 1 {
        v.push(Item::sub(t("Reset"), kinds.into_iter().map(|c| Item::new(t(change_name(c)), change(Change::ResetKind(id, c)))).collect()))
    }
    v.extend([Item::LINE, command(k, Deed::Restore), command(k, Deed::Detach)]);
    v
}

/// The sections of components, over all the others.
pub(crate) fn sections<'a>(k: &'a Kalka, ui: &mut U<'a>, id: Id) {
    let d = &k.now().edit.doc;
    apart(ui, k, id);
    if parts::is_instance(d, id) {
        instance(ui, k, id)
    } else if parts::is_set(d, id) || parts::is_component(d, id) {
        if let Some(set) = parts::set_of(d, id) {
            variant(ui, k, set, id)
        }
        let coded = parts::code::is_coded(d, id);
        if coded { by_code(ui, k, id) } else { defined(ui, k, id) }
        if !coded && parts::set_of(d, id).is_none() {
            super::behave::view(ui, k, id)
        }
        describe(ui, k, id)
    }
    if parts::code::coded_around(d, id).is_some() {
        return;
    }
    if parts::component_around(d, id).is_some_and(|c| c != id) && !parts::is_closed(d, d.parent(id).unwrap_or(id)) {
        driven(ui, k, id)
    } else if parts::slot_of(d, id).is_some() {
        section(ui, "Slot", |_| {}, |ui| slot(ui, k, id))
    }
}

pub(super) fn section<'a>(ui: &mut U<'a>, name: &'static str, buttons: impl FnOnce(&mut U<'a>), body: impl FnOnce(&mut U<'a>)) {
    ui.col(("part", name), bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 10.0), |ui| {
        ui.stack("head", bx().fill_w().h(30.0), |ui| {
            ui.row("words", bx().fill().mid(), |ui| {
                ui.text(t(name), title());
            });
            ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).float(Float::At(5.0, 0.0)), buttons);
        });
        body(ui)
    });
}

// ---- an instance

/// What was changed on a copy stays on it: said there, with what gives it to the component, before one wonders why
/// nothing else moved.
fn apart(ui: &mut U, k: &Kalka, id: Id) {
    let d = &k.now().edit.doc;
    let copy = super::deeds::copy_of(d, id).filter(|i| parts::looks_changed(d, *i));
    if copy.is_none() || !super::can(k, Deed::Push) {
        return;
    }
    ui.col("apart", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 12.0), |ui| {
        note(ui, t("Changed on this copy only"));
        ui.row("do", bx().fill_w().h(28.0).mid().gap(2.0), |ui| {
            ui.row("push", bx().fill_w().h(28.0).center().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.text(t("Apply to component"), txt(13.0).medium());
            })
            .on_click(do_it(Deed::Push))
            .tip(t("Every other copy follows"), "");
            if super::can(k, Deed::ResetAll) {
                small(ui, Icon::Again, "Reset all changes", do_it(Deed::ResetAll))
            }
        });
    });
}

/// What one gives an instance without looking inside it, then the instances in it that offer theirs.
fn instance<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id) {
    let d = &k.now().edit.doc;
    let main = parts::component_of(d, id);
    section(ui, "Component properties", |_| {}, |ui| {
        named(ui, "component", t("Component"), |ui| chooser::field(ui, k, For::Swap(id), main));
        if main.is_none() {
            note(ui, t("The main component was deleted. This instance keeps its last look."));
            return;
        }
        values(ui, k, id);
        for (frame, _) in parts::slots_in(d, id) {
            slot(ui, k, frame)
        }
        if let Some(w) = super::behave::told(d, id) {
            note(ui, &w)
        }
    });
    let mut offered = vec![];
    exposed(d, id, &mut offered);
    for n in offered {
        ui.col(("nested", n), bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 10.0), |ui| {
            ui.row("head", bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
                ui.icon(Icon::Diamond, 14.0, COMPONENT);
                ui.text(d.layer_name(n), txt(13.0).medium().color(COMPONENT).fill());
            });
            values(ui, k, n)
        });
    }
}
/// The instances in one that let it set their properties.
fn exposed(d: &Doc, id: Id, out: &mut Vec<Id>) {
    for n in parts::nested_instances(d, id) {
        if parts::is_exposed(d, n) && out.len() < 40 {
            out.push(n);
            exposed(d, n, out)
        }
    }
}

/// Two values that say yes and no: the first of each pair is yes.
const PAIRS: [(&str, &str); 4] = [("true", "false"), ("on", "off"), ("yes", "no"), ("1", "0")];
pub(super) fn yes_and_no(all: &[String]) -> Option<(&str, &str)> {
    let [a, b] = all else { return None };
    let is = |v: &str, w: &str| v.eq_ignore_ascii_case(w);
    PAIRS.iter().find_map(|p| if is(a, p.0) && is(b, p.1) { Some((&**a, &**b)) } else if is(b, p.0) && is(a, p.1) { Some((&**b, &**a)) } else { None })
}

fn values(ui: &mut U, k: &Kalka, id: Id) {
    let d = &k.now().edit.doc;
    let Some(main) = parts::component_of(d, id) else { return };
    let set = parts::set_of(d, main).map(|s| Set::of(d, s));
    for (i, p) in parts::properties(d, main).into_iter().enumerate() {
        let now = parts::value_of(d, id, &p);
        let q = p.id.clone();
        value(ui, k, (id, i), &p, &now, set.as_ref(), move |v| Change::Value(id, q.clone(), v))
    }
}
/// The settings that the code of a component has, each with what it is worth at first: they are changed
/// here as in an instance, and the code follows.
fn by_code<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id) {
    let all = parts::defined(&k.now().edit.doc, id);
    if all.iter().all(|p| p.kind == PropertyKind::Slot) {
        return;
    }
    // What is chosen here is what every copy that says nothing shows, not a look at one state.
    section(ui, "Default values", |_| {}, |ui| {
        for (i, p) in all.iter().enumerate() {
            let q = p.id.clone();
            value(ui, k, (id, i), p, &p.default, None, move |v| Change::Default(id, q.clone(), v))
        }
    })
}

/// The control of one value of a layer: `at` says which layer, and which of its properties.
fn value(ui: &mut U, k: &Kalka, at: (Id, usize), p: &Property, now: &str, set: Option<&Set>, to: impl Fn(String) -> Change + Clone + 'static) {
    let pick = Pick::Values(at.0, at.1);
    let options = match p.kind {
        PropertyKind::Slot | PropertyKind::Other(_) => return,
        PropertyKind::Variant => set.map(|s| s.values(&p.id)).unwrap_or_default(),
        _ => p.options.clone(),
    };
    named(ui, ("value", at), &name_of(p), |ui| match p.kind {
        PropertyKind::Boolean => {
            let on = now == "true";
            ui.toggle("on", on, change(to((!on).to_string())));
        }
        PropertyKind::Number => {
            let n = now.trim().parse::<f64>().unwrap_or(0.0);
            let was = now.to_string();
            ui.value("number", now, Look::default(), move |e| match e {
                Edit::Done(s) if s != was && s.trim().parse::<f64>().is_ok_and(f64::is_finite) => change(to(s.trim().into())),
Edit::Step(by) => {
                    // A part of one goes by tenths.
                    let by = if was.contains('.') { by / 10.0 } else { by };
                    change(to((((n + by as f64) * 1000.0).round() / 1000.0).to_string()))
                }
                _ => msg(super::Msg::Typing),
            });
        }
        PropertyKind::Color => color(ui, k, at, now, to),
        PropertyKind::Swap => chooser::field(ui, k, For::Value(at.0, at.1), by_id(k, now)),
        PropertyKind::Variant | PropertyKind::Choice => {
            if let Some((y, n)) = yes_and_no(&options) {
                let on = now == y;
                ui.toggle("on", on, change(to(if on { n } else { y }.to_string())));
                return;
            }
            let shown = |v: &str| if p.kind == PropertyKind::Choice { plain(v) } else { v.to_string() };
            choice(ui, k, pick, &shown(now), || options.iter().map(|v| Item::new(shown(v), change(to(v.clone()))).on(v == now)).collect())
        }
        _ => drop(ui.value("text", now, Look { prose: true, ..Look::default() }, words(now, to))),
    })
}
/// A colour: its square opens the shades, its digits can be typed.
fn color(ui: &mut U, k: &Kalka, at: (Id, usize), now: &str, to: impl Fn(String) -> Change + Clone + 'static) {
    let c = Rgba::parse(now);
    let pick = Pick::Values(at.0, at.1);
    ui.stack("color", bx().fill_w().h(28.0), |ui| {
        ui.row("box", bx().fill().mid().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            let f = c.map(|c| Fill { opacity: c.a, ..Fill::solid(c.opaque()) });
            ui.stack("square", bx().size(28.0, 28.0).center(), |ui| {
                if let Some(f) = f {
                    ui.paint("paint", bx().size(16.0, 16.0), move |p, r| crate::design::swatch::swatch(p, r, 4.0, &f));
                }
            })
            .on_click(open(k, pick));
            let was = now.to_string();
            ui.field("hex", &c.map_or(now.to_string(), |c| c.digits()), Field::new(txt(13.0)).select_all().at(bx().fill())).on_commit(move |w| {
                let w = w.trim();
                match Rgba::parse(w).or_else(|| Rgba::parse(&format!("#{w}"))) {
                    Some(c) if Some(c) != Rgba::parse(&was) => change(to(hex(c))),
                    _ => msg(super::Msg::Typing),
                }
            });
        });
        if is_open(k, pick) {
            ui.popover("tint", Float::Beside(36.0), bx().w(240.0).pad(12.0).gap(8.0), CLOSE, |ui| {
                tint::view(ui, k.parts.tint, c.unwrap_or(Rgba::BLACK), move |what: Slide, to, _| msg(super::Msg::Slide(at.0, at.1, what, to)));
            });
        }
    });
}
pub(super) fn hex(c: Rgba) -> String {
    format!("#{}", c.digits()).to_lowercase()
}

/// A slot of an instance: what it holds, and what can be put in it.
fn slot(ui: &mut U, k: &Kalka, frame: Id) {
    let d = &k.now().edit.doc;
    let p = chooser::slot_property(k, frame);
    let held: Vec<Id> = d.layers(frame).collect();
    let refused = parts::refused_in(d, frame);
    let inside = d.up(frame).any(|u| parts::is_instance(d, u));
    ui.col(("slot", frame), bx().fill_w().gap(4.0), |ui| {
        ui.stack("head", bx().fill_w().h(28.0), |ui| {
            ui.row("name", bx().fill().mid().gap(8.0), |ui| {
                ui.icon(Icon::Dashed, 14.0, COMPONENT);
                ui.text(p.as_ref().map_or_else(|| d.layer_name(frame), |p| p.name.clone()), txt(13.0).fill());
            });
            if !inside {
                return;
            }
            ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).float(Float::At(5.0, 0.0)), |ui| {
                if parts::is_filled(d, frame) {
                    small(ui, Icon::Again, "Reset the slot", change(Change::ResetSlot(frame)))
                }
                if !held.is_empty() {
                    small(ui, Icon::Trash, "Empty the slot", change(Change::ClearSlot(frame)))
                }
                let what = For::Slot(frame);
                ui.stack("add", bx().size(24.0, 24.0), |ui| {
                    small(ui, Icon::Plus, "Add an instance", open(k, Pick::Component(what)));
                    if is_open(k, Pick::Component(what)) {
                        chooser::list(ui, k, what, Float::UnderRight(4.0), None)
                    }
                });
            });
        });
        for h in held.iter().take(20) {
            let bad = refused.contains(h);
            ui.row(*h, bx().fill_w().h(24.0).mid().gap(6.0).pads(22.0, 0.0, 6.0, 0.0).round(6.0).hover(HOVER), |ui| {
                ui.text(d.layer_name(*h), txt(12.0).color(if bad { DANGER } else { INK_MUTED }).fill());
            })
            .on_click(msg(super::Msg::Show(*h)));
        }
        let r = p.as_ref().map(parts::slot_rules).unwrap_or_default();
        let n = held.len() as u32;
        if inside && !refused.is_empty() {
            note(ui, t("This slot only takes the components it prefers."))
        } else if inside && r.least > 0 && n < r.least {
            note(ui, &crate::words::say("This slot needs at least {0} layers.", &[&r.least]))
        } else if inside && r.most > 0 && n > r.most {
            note(ui, &crate::words::say("This slot takes {0} layers at most.", &[&r.most]))
        }
    });
}

// ---- a component

fn icon_of(kind: &PropertyKind) -> Icon {
    match kind {
        PropertyKind::Text => Icon::Letter,
        PropertyKind::Boolean => Icon::Toggle,
        PropertyKind::Swap => Icon::Replace,
        PropertyKind::Variant => Icon::Diamond,
        PropertyKind::Slot => Icon::Dashed,
        // Code alone has these.
        PropertyKind::Number | PropertyKind::Color | PropertyKind::Choice => Icon::Code,
        PropertyKind::Other(_) => Icon::Settings,
    }
}
/// What a property is worth, in the line of its component.
fn told(k: &Kalka, owner: Id, s: &Set, p: &Property) -> String {
    match p.kind {
        PropertyKind::Variant => s.values(&p.id).join(", "),
        PropertyKind::Boolean => {
            let shows = parts::driven(&k.now().edit.doc, owner, &p.id).iter().any(|x| x.1 == Drives::Visible);
            t(match (shows, p.default == "true") {
                (true, true) => "Shown",
                (true, false) => "Hidden",
                (false, true) => "Yes",
                (false, false) => "No",
            })
            .into()
        }
        PropertyKind::Swap => by_id(k, &p.default).map(|c| parts::component_name(&k.now().edit.doc, c)).unwrap_or_default(),
        PropertyKind::Slot => String::new(),
        _ => p.default.clone(),
    }
}

/// The properties a component or a set defines.
fn defined<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id) {
    let d = &k.now().edit.doc;
    let s = Set::of(d, id);
    let kinds = || {
        let one = |kind: PropertyKind, words: &'static str| Item::new(t(words), change(Change::NewProperty(id, kind.clone()))).icon(icon_of(&kind));
        let mut v = vec![one(PropertyKind::Text, "Text"), one(PropertyKind::Boolean, "True or false"), one(PropertyKind::Swap, "Swapped instance")];
        if parts::is_set(d, id) {
            v.insert(0, one(PropertyKind::Variant, "Variant"))
        }
        v
    };
    section(ui, "Properties", |ui| small_menu(ui, k, Icon::Plus, "Add a property", Pick::NewProperty, kinds), |ui| {
        if s.props.is_empty() {
            note(ui, t("Say what can change in each instance."))
        }
        for (i, p) in s.props.iter().enumerate() {
            ui.stack(("property", i), bx().fill_w().h(28.0), |ui| {
                let pick = Pick::Property(i);
                let m = open(k, pick);
                ui.row("line", bx().w(ui_width(k)).h(28.0).mid().gap(8.0).pad_xy(6.0, 0.0).round(6.0).bg(if is_open(k, pick) { FIELD } else { Ink::CLEAR }).hover(FIELD).float(Float::At(-6.0, 0.0)), |ui| {
                    ui.icon(icon_of(&p.kind), 14.0, INK_MUTED);
                    ui.text(p.name.clone(), txt(13.0));
                    ui.text(told(k, id, &s, p), txt(13.0).color(INK_FAINT).fill());
                    if ui.hot() {
                        ui.small_button("drop", Icon::Minus, false, change(Change::DropProperty(id, p.id.clone()))).tip(t("Delete the property"), "");
                    }
                })
                .on_click(m);
                if is_open(k, pick) {
                    ui.popover("card", Float::BesideLeft(14.0), bx().w(264.0), CLOSE, |ui| card(ui, k, id, &s, i));
                }
            });
        }
        let alike = s.alike();
        if parts::is_set(d, id) && !alike.is_empty() {
            note(ui, t("Some variants have the same values: only the first one can be chosen."))
        }
    });
}
/// How wide the lines that reach over the margins are.
fn ui_width(k: &Kalka) -> f32 {
    k.parts.wide
}

/// Everything about one property.
fn card(ui: &mut U, k: &Kalka, owner: Id, s: &Set, i: usize) {
    let p = &s.props[i];
    let id = p.id.clone();
    popover_head(ui, t("Property"), |ui| {
        let up = i.checked_sub(1);
        if let Some(to) = up {
            small(ui, Icon::ArrowUp, "Move up", change(Change::MoveProperty(owner, id.clone(), to)))
        }
        if i + 1 < s.props.len() {
            small(ui, Icon::ArrowDown, "Move down", change(Change::MoveProperty(owner, id.clone(), i + 1)))
        }
        small(ui, Icon::Trash, "Delete the property", change(Change::DropProperty(owner, id.clone())))
    });
    ui.col("card", bx().fill_w().gap(6.0).pads(14.0, 0.0, 14.0, 14.0), |ui| {
        named(ui, "name", t("Name"), |ui| {
            let id = id.clone();
            ui.value("name", &p.name, Look { prose: true, ..Look::default() }, words(&p.name, move |to| Change::NameProperty(owner, id.clone(), to)));
        });
        let first = {
            let id = id.clone();
            move |to| Change::Default(owner, id.clone(), to)
        };
        match p.kind {
            PropertyKind::Text => named(ui, "default", t("Default"), |ui| {
                ui.value("text", &p.default, Look { prose: true, ..Look::default() }, words(&p.default, first));
            }),
            PropertyKind::Boolean => named(ui, "default", t("Default"), |ui| {
                let on = p.default == "true";
                ui.toggle("on", on, change(first((!on).to_string())));
            }),
            PropertyKind::Swap => named(ui, "default", t("Default"), |ui| chooser::field(ui, k, For::Default(owner, i), by_id(k, &p.default))),
            PropertyKind::Variant => offered(ui, owner, s, p),
            PropertyKind::Slot => rules(ui, k, owner, i, p),
            _ => {}
        }
        if p.kind != PropertyKind::Variant && parts::driven(&k.now().edit.doc, owner, &p.id).is_empty() {
            note(ui, t("Nothing follows it yet: select a layer of the component and link it."))
        }
    });
}
/// The values of a variant property: the first is what an instance starts with.
fn offered(ui: &mut U, set: Id, s: &Set, p: &Property) {
    let all = s.values(&p.id);
    ui.text(t("Values"), txt(12.0).line(22.0).color(INK_MUTED));
    for (i, v) in all.iter().enumerate() {
        ui.row(("v", i), bx().fill_w().h(28.0).mid().gap(2.0), |ui| {
            let (id, was) = (p.id.clone(), v.clone());
            ui.value("value", v, Look { prose: true, ..Look::default() }, words(v, move |to| Change::NameValue(set, id.clone(), was.clone(), to)));
            if i > 0 {
                small(ui, Icon::ArrowUp, "Move up", change(Change::MoveValue(set, p.id.clone(), i, i - 1)))
            }
            if all.len() > 1 {
                small(ui, Icon::Minus, "Delete the value", change(Change::DropValue(set, p.id.clone(), v.clone())))
            }
        });
    }
    let id = p.id.clone();
    ui.value(("new", all.len()), "", Look { prose: true, hint: t("Add a value"), ..Look::default() }, move |e| match e {
        Edit::Done(v) if !v.trim().is_empty() => change(Change::NewValue(set, id.clone(), v)),
        _ => msg(super::Msg::Typing),
    });
}
/// How many layers a slot takes, and which.
fn rules(ui: &mut U, k: &Kalka, owner: Id, i: usize, p: &Property) {
    let r = parts::slot_rules(p);
    let count = |ui: &mut U, words: &'static str, now: u32, set: fn(&mut parts::SlotRules, u32)| {
        named(ui, words, t(words), |ui| {
            let (r, id) = (r.clone(), p.id.clone());
            let shown = if now > 0 { now.to_string() } else { String::new() };
            ui.value("n", &shown, Look { hint: t("No limit"), ..Look::default() }, move |e| {
                let to = match e {
                    Edit::Done(s) => s.trim().parse::<u32>().unwrap_or(0),
                    Edit::Step(by) => now.saturating_add_signed(by as i32),
                    _ => return msg(super::Msg::Typing),
                };
                if to == now {
                    return msg(super::Msg::Typing);
                }
                let mut r = r.clone();
                set(&mut r, to);
                change(Change::Rules(owner, id.clone(), r))
            });
        })
    };
    count(ui, "At least", r.least, |r, n| r.least = n);
    count(ui, "At most", r.most, |r, n| r.most = n);
    ui.text(t("Preferred components"), txt(12.0).line(22.0).color(INK_MUTED));
    for (n, c) in r.preferred.iter().enumerate() {
        ui.row(("liked", n), bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
            let c = by_id(k, c);
            ui.text(c.map_or_else(|| t("Deleted component").into(), |c| k.now().edit.doc.layer_name(c)), txt(13.0).fill());
            let mut r = r.clone();
            r.preferred.remove(n);
            small(ui, Icon::Minus, "Remove", change(Change::Rules(owner, p.id.clone(), r)))
        });
    }
    chooser::field(ui, k, For::Preferred(owner, i), None);
    let mut only = r.clone();
    only.preferred_only ^= true;
    ui.check("only", t("Only the preferred ones"), r.preferred_only, change(Change::Rules(owner, p.id.clone(), only)));
}

/// What one variant is worth.
fn variant<'a>(ui: &mut U<'a>, k: &'a Kalka, set: Id, id: Id) {
    let d = &k.now().edit.doc;
    let s = Set::of(d, set);
    let now = parts::variant_values(d, id);
    section(ui, "Variant", |ui| small(ui, Icon::Component, "Select the whole set", msg(super::Msg::Show(set))), |ui| {
        for (i, p) in s.props.iter().enumerate().filter(|p| p.1.kind == PropertyKind::Variant) {
            let v = now.get(&p.name).cloned().unwrap_or_default();
            named(ui, ("of", i), &p.name, |ui| {
                let pick = Pick::Values(id, i);
                ui.stack("value", bx().fill_w().h(28.0).justify(Align::End), |ui| {
                    let q = p.id.clone();
                    let to = move |to| Change::Variant(id, q.clone(), to);
                    ui.value("v", &v, Look { prose: true, ..Look::default() }, words(&v, to.clone()));
                    let m = open(k, pick);
                    ui.row("more", bx().size(26.0, 28.0).center(), |ui| {
                        ui.icon(Icon::ChevronDown, 12.0, if ui.hot() { INK } else { INK_FAINT });
                    })
                    .on_press(move |_| m.clone());
                    if is_open(k, pick) {
                        let items = s.values(&p.id).into_iter().map(|o| Item::new(&o, change(to(o.clone()))).on(o == v)).collect();
                        ui.menu("menu", Float::UnderRight(4.0), 160.0, items, CLOSE)
                    }
                });
            })
        }
    });
}

/// What one should know to use a component.
fn describe<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id) {
    let d = &k.now().edit.doc;
    if parts::set_of(d, id).is_some() {
        return;
    }
    let was = parts::note(d, id);
    section(ui, "Description", |_| {}, |ui| {
        ui.col("box", bx().fill_w().pad_xy(10.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            let f = kalka_ui::Field::new(txt(13.0).line(18.0)).multi().hint(t("When to use it, and how")).at(bx().fill_w().min_h(18.0));
            ui.field(("note", id), &was, f).on_commit(move |s| if s == was { msg(super::Msg::Typing) } else { change(Change::Describe(id, s)) }).on_key(Key::Esc, Mods::NONE, msg(super::Msg::Typing));
        });
    });
}

// ---- a layer of a component

/// Which properties of the component decide something of a layer in it.
fn driven<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id) {
    let d = &k.now().edit.doc;
    let Some(c) = parts::component_around(d, id) else { return };
    let known = parts::properties(d, c);
    let nested = parts::is_instance(d, id);
    section(ui, "Component property", |_| {}, |ui| {
        let mut one = |what: Drives, words: &'static str, kind: PropertyKind| {
            let now = parts::driven_by(d, id, what);
            let shown = now.as_ref().and_then(|n| known.iter().find(|p| p.id == *n)).map_or(t("None").to_string(), |p| p.name.clone());
            named(ui, words, t(words), |ui| {
                choice(ui, k, Pick::Link(what), &shown, || {
                    let mut v: Vec<Item<crate::Msg>> = known.iter().filter(|p| p.kind == kind).map(|p| Item::new(&p.name, change(Change::Drive(id, what, Some(p.id.clone())))).icon(icon_of(&p.kind)).on(now.as_ref() == Some(&p.id))).collect();
                    if !v.is_empty() {
                        v.push(Item::LINE)
                    }
                    v.push(Item::new(t("New property"), change(Change::Expose(id, what))).icon(Icon::Plus));
                    if now.is_some() {
                        v.push(Item::new(t("Unlink"), change(Change::Drive(id, what, None))).icon(Icon::Unlink))
                    }
                    v
                })
            })
        };
        if d.is_text_layer(id) {
            one(Drives::Text, "Text", PropertyKind::Text)
        }
        if nested {
            one(Drives::Swap, "Instance", PropertyKind::Swap)
        }
        one(Drives::Visible, "Visible", PropertyKind::Boolean);
        if nested && parts::can_expose(d, id) {
            let on = parts::is_exposed(d, id);
            ui.check("expose", t("Offer its properties in each instance"), on, change(Change::ExposeInstance(id, !on)));
        }
        if let Some(p) = parts::slot_of(d, id).and_then(|s| known.iter().find(|p| p.id == s)) {
            named(ui, "slot", t("Slot"), |ui| {
                ui.text(p.name.clone(), txt(13.0).fill());
            })
        } else if parts::can_be_slot(d, id) {
            ui.row("make", bx().h(26.0).center().gap(6.0).pad_xy(9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.icon(Icon::Dashed, 12.0, INK_MUTED);
                ui.text(t("Create slot"), txt(12.0).medium().color(INK_LABEL));
            })
            .on_click(do_it(Deed::Slot));
        }
    });
}
