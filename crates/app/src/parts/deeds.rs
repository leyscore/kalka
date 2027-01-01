// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the menus do with components.
use crate::bell::Tone;
use super::{Piece, books};
use crate::{Kalka, Tab, t};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id, name, px, px_text};
use kalka_edit::Editor;
use kalka_jsx::component;
use kalka_parts as parts;
use kalka_parts::code::{coded_around, is_coded};
use kalka_parts::{component_of, is_component, is_instance, is_set, set_of};
use kalka_ui::Rect;

/// A command on the layers selected.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Deed {
    Create,
    /// One of each layer.
    CreateMany,
    CreateSet,
    AddVariant,
    Instance,
    Slot,
    GoToMain,
    ResetAll,
    Push,
    Restore,
    Detach,
    /// Shows the code that draws the component, beside the canvas.
    EditCode,
    /// Has code draw it from now on, or its layers again.
    ToCode,
    DropCode,
    /// Opens the window of the libraries.
    Libraries,
    /// Opens the panel of versions to name the one of now.
    NameVersion,
    /// Variables, styles and components of what the screens are drawn with, on a page of their own.
    MakeSystem,
}

/// Around the variants of a set, and between them.
const ROOM: f32 = 20.0;
const APART: f32 = 16.0;
/// Between a component and what is put beside it.
const ASIDE: f32 = 40.0;

/// Whether a layer can become a component, in a frame of its own if it has to.
fn may_become(d: &Doc, id: Id) -> bool {
    d.is_layer(id) && !is_component(d, id) && !is_set(d, id) && !parts::is_closed(d, id) && parts::component_around(d, id).is_none() && !d.has_attr(id, name::KALKA_LOCKED)
}
/// The main component of an instance is gone.
fn is_orphan(d: &Doc, id: Id) -> bool {
    is_instance(d, id) && component_of(d, id).is_none()
}

/// The instance a layer is, or is in, when its component is here to take what was changed on it.
pub(super) fn copy_of(d: &Doc, id: Id) -> Option<Id> {
    let i = if is_instance(d, id) { id } else { parts::instance_of(d, id)? };
    component_of(d, i).filter(|c| !parts::is_borrowed(d, *c)).map(|_| i)
}

pub(crate) fn can(k: &Kalka, deed: Deed) -> bool {
    let (d, all) = (&k.now().edit.doc, k.now().edit.picked());
    let one = k.now().edit.one();
    match deed {
        Deed::Create => !all.is_empty() && all.iter().all(|i| may_become(d, *i)),
        Deed::CreateMany => all.len() > 1 && all.iter().all(|i| may_become(d, *i)),
        Deed::CreateSet => all.len() > 1 && all.iter().all(|i| may_become(d, *i) || is_component(d, *i) && set_of(d, *i).is_none()),
        Deed::AddVariant => one.is_some_and(|i| is_set(d, i) || is_component(d, i) && !is_coded(d, i)),
        Deed::EditCode => one.is_some_and(|i| super::coded_of(d, i).is_some()),
        Deed::ToCode => one.is_some_and(|i| is_component(d, i) && set_of(d, i).is_none() && !is_coded(d, i) && !parts::is_borrowed(d, i)),
        Deed::DropCode => one.is_some_and(|i| is_coded(d, i) && !parts::is_borrowed(d, i)),
        Deed::Instance => one.is_some_and(|i| is_component(d, i) || is_set(d, i)),
        Deed::Slot => one.is_some_and(|i| parts::can_be_slot(d, i) && coded_around(d, i).is_none()),
        Deed::GoToMain => one.is_some_and(|i| is_instance(d, i) && component_of(d, i).is_some()),
        Deed::ResetAll => all.iter().any(|i| is_instance(d, *i) && !is_orphan(d, *i) && parts::has_changes(d, *i)),
        Deed::Push => one.and_then(|i| copy_of(d, i)).is_some_and(|i| if component_of(d, i).is_some_and(|c| is_coded(d, c)) { parts::looks_changed(d, i) } else { parts::has_changes(d, i) }),
        Deed::Restore => one.is_some_and(|i| is_orphan(d, i)),
        Deed::Detach => all.iter().any(|i| is_instance(d, *i)),
        Deed::Libraries | Deed::NameVersion => true,
        Deed::MakeSystem => d.layers(k.now().edit.body()).next().is_some(),
    }
}

/// Of the frames selected, or else of all those of the page.
fn make_system(k: &mut Kalka) {
    k.pop = None;
    let t = k.now_mut();
    t.edit.end_typing();
    let d = &t.edit.doc;
    let mut screens: Vec<Id> = vec![];
    for p in t.edit.picked() {
        if let Some(b) = d.up(*p).find(|i| d.is_artboard(*i))
            && !screens.contains(&b)
        {
            screens.push(b)
        }
    }
    if screens.is_empty() {
        screens = d.layers(t.edit.body()).collect()
    }
    let laid = t.canvas.as_ref().map(super::lint::Laid::of).unwrap_or_default();
    let called = t.name();
    t.edit.unpick();
    let made = kalka_lint::make_system(&mut t.edit.doc, &screens, &called, &|i| laid.place(i));
    match made {
        None => k.notice = Some(crate::t("These frames already follow the variables and the styles of the document").into()),
        Some(m) => {
            if k.sees_variables() {
                k.panel = Some(crate::rail::Panel::Layers)
            }
            k.now_mut().show_page(m.page);
            k.now_mut().edit.pick([m.frame]);
            k.say_so(Tone::Done, crate::words::say("Design system ready. Colors: {0}, text sizes: {1}, components: {2}", &[&m.colors, &m.sizes, &m.components]))
        }
    }
}

pub(crate) fn run(k: &mut Kalka, deed: Deed) {
    if !can(k, deed) {
        return;
    }
    if deed == Deed::Libraries {
        k.panel = Some(crate::rail::Panel::Assets);
        return books::look_again(k);
    }
    if deed == Deed::MakeSystem {
        return make_system(k);
    }
    if deed == Deed::NameVersion {
        return super::versions::ask_name(k);
    }
    if deed == Deed::EditCode {
        k.panel = Some(crate::rail::Panel::Code);
        k.fold_handoff();
        return k.own.prefs.set(|p| p.code = "jsx".into());
    }
    let tab = k.now_mut();
    match deed {
        Deed::ToCode => {
            if let Some(c) = tab.edit.one() {
                match component::from_layers(&mut tab.edit.doc, c) {
                    Ok(()) => return run(k, Deed::EditCode),
                    Err(p) => k.notice = Some(component::told(&p)),
                }
            }
            return;
        }
        Deed::DropCode => {
            if let Some(c) = tab.edit.one() {
                parts::code::put_code(&mut tab.edit.doc, c, None, &[], &[], Default::default())
            }
            return;
        }
        Deed::GoToMain => {
            let d = &tab.edit.doc;
            if let Some(c) = tab.edit.one().and_then(|i| component_of(d, i)) {
                show(k, c)
            }
            return;
        }
        Deed::Push => {
            let one = tab.edit.one();
            let d = &mut tab.edit.doc;
            let Some((i, c)) = one.and_then(|i| copy_of(d, i)).and_then(|i| Some((i, component_of(d, i)?))) else { return };
            let done = if is_coded(d, c) { component::push(d, i) } else { parts::push_to_component(d, i) };
            if done {
                let name = parts::component_name(d, c);
                crate::bell::done(k, crate::words::say("Applied to {0}, wherever it is used", &[&name]))
            }
            return;
        }
        Deed::Instance => {
            let d = &tab.edit.doc;
            let Some(c) = tab.edit.one().and_then(|i| parts::default_variant(d, i)) else { return };
            let around = set_of(d, c).unwrap_or(c);
            let Some((r, own)) = tab.canvas.as_ref().and_then(|s| Some((s.rect_of(d, around)?, s.rect_of(d, c)?))) else { return };
            return insert(k, Piece::Own(c), Some((r.right() + ASIDE + own.w / 2.0, r.y + own.h / 2.0)));
        }
        _ => {}
    }
    let missed = tab.with_sight(|e, s| match deed {
        Deed::Create => create(e, s),
        Deed::CreateMany => one_step(e, "Create components", |e| {
            let mut made = vec![];
            for id in e.picked().to_vec() {
                e.pick([id]);
                create(e, s);
                made.extend(e.one())
            }
            e.pick(made)
        }),
        Deed::CreateSet => one_step(e, "Combine as variants", |e| {
            let mut made = vec![];
            for id in e.picked().to_vec() {
                e.pick([id]);
                if !is_component(&e.doc, id) {
                    create(e, s)
                }
                made.extend(e.one())
            }
            e.pick(made);
            e.frame_selection(s);
            if let Some(set) = e.one() {
                parts::combine(&mut e.doc, set);
                dress_set(&mut e.doc, set)
            }
        }),
        Deed::AddVariant => add_variant(e, s),
        Deed::Slot => {
            if let Some(i) = e.one() {
                parts::make_slot(&mut e.doc, i);
            }
        }
        Deed::ResetAll => one_step(e, "Reset instance", |e| {
            for i in e.picked().to_vec() {
                parts::reset(&mut e.doc, i);
            }
        }),
        Deed::Restore => one_step(e, "Restore component", |e| {
            let Some(i) = e.one() else { return };
            let Some(new) = parts::restore_component(&mut e.doc, i) else { return };
            let r = s.rect_of(&e.doc, i).unwrap_or_default();
            // On the canvas, where nothing is.
            let right = s.bounds().map_or(r.right(), |b| b.right());
            e.put_new(s, new, &Rect::new(right + 2.0 * ASIDE, r.y, r.w, r.h));
            e.pick([new])
        }),
        Deed::Detach => one_step(e, "Detach instance", |e| {
            for i in e.picked().to_vec() {
                parts::detach(&mut e.doc, i);
            }
        }),
        Deed::GoToMain | Deed::Push | Deed::Instance | Deed::EditCode | Deed::ToCode | Deed::DropCode | Deed::Libraries | Deed::NameVersion | Deed::MakeSystem => {}
    });
    tab.look = missed.is_some() && deed == Deed::Restore
}

fn one_step(e: &mut Editor, label: &str, f: impl FnOnce(&mut Editor)) {
    e.doc.begin(label);
    f(e);
    e.doc.commit()
}

/// Makes the selection a component: the layer itself, or a frame around what cannot be one.
fn create(e: &mut Editor, s: &Canvas) {
    let own = !e.doc.is_editing();
    if own {
        e.doc.begin("Create component")
    }
    let one = e.one();
    let done = one.is_some_and(|i| parts::make_component(&mut e.doc, i));
    if !done {
        let called = one.map(|i| e.doc.layer_name(i));
        e.frame_selection(s);
        if let Some(i) = e.one().filter(|i| Some(*i) != one) {
            if let Some(n) = called {
                e.doc.set_attr(i, name::KALKA_NAME, &n)
            }
            parts::make_component(&mut e.doc, i);
        }
    }
    if own {
        e.doc.commit()
    }
}

/// Gives a set just made room around its variants, and its outline.
fn dress_set(d: &mut Doc, set: Id) {
    let size = |d: &Doc, n: &str| px(d.style(set, n));
    let (Some(w), Some(h)) = (size(d, "width"), size(d, "height")) else { return };
    for v in d.layers(set).collect::<Vec<_>>() {
        let at = |n: &str| px(d.style(v, n)).unwrap_or(0.0) + ROOM;
        let (x, y) = (at("left"), at("top"));
        d.set_styles(v, &[("left", px_text(x)), ("top", px_text(y))])
    }
    d.set_styles(set, &[("width", px_text(w + 2.0 * ROOM)), ("height", px_text(h + 2.0 * ROOM)), ("border-radius", "5px".into()), ("outline", "1px dashed #9747ff".into()), ("outline-offset", "-1px".into())]);
    // What was made a component stays where it was seen.
    if d.is_artboard(set) {
        let (x, y) = d.place(set);
        d.set_place(set, x - ROOM, y - ROOM)
    } else if d.style(set, "position") == "absolute" {
        let at = |n: &str| px(d.style(set, n)).unwrap_or(0.0) - ROOM;
        let (x, y) = (at("left"), at("top"));
        d.set_styles(set, &[("left", px_text(x)), ("top", px_text(y))])
    }
}

/// One more variant like the one selected, or like the last of the set.
fn add_variant(e: &mut Editor, s: &Canvas) {
    let Some(id) = e.one() else { return };
    let from = if is_set(&e.doc, id) { parts::variants(&e.doc, id).last().copied() } else { Some(id) };
    let Some(from) = from else { return };
    let size = s.rect_of(&e.doc, from).unwrap_or_default();
    let foot = set_of(&e.doc, from).map(|set| {
        let top = s.rect_of(&e.doc, set).unwrap_or_default().y;
        parts::variants(&e.doc, set).into_iter().filter_map(|v| s.rect_of(&e.doc, v)).map(|r| r.bottom() - top).fold(0.0, f32::max)
    });
    one_step(e, "Add variant", |e| {
        let set = match set_of(&e.doc, from) {
            Some(set) => set,
            None => {
                e.pick([from]);
                e.frame_selection(s);
                let Some(set) = e.one().filter(|i| *i != from) else { return };
                parts::start_set(&mut e.doc, set, from);
                dress_set(&mut e.doc, set);
                set
            }
        };
        let new = e.doc.copy(from);
        let next = e.doc.next(from).unwrap_or(kalka_doc::NONE);
        e.doc.insert(new, set, next);
        if e.doc.style(new, "position") == "absolute" {
            let top = foot.unwrap_or(ROOM + size.h) + APART;
            e.doc.set_style(new, "top", &px_text(top));
            if px(e.doc.style(set, "height")).is_some_and(|h| h < top + size.h + ROOM) {
                e.doc.set_style(set, "height", &px_text(top + size.h + ROOM))
            }
        }
        parts::name_new_variant(&mut e.doc, set, new);
        e.pick([new])
    })
}

/// Puts an instance of a component, or of the default variant of a set, at a point of the canvas; without
/// one, in the frame selected or in the middle of the view.
pub(super) fn insert(k: &mut Kalka, component: Piece, at: Option<(f32, f32)>) {
    // What a library lends was never on a canvas: its picture says how large it is.
    let drawn = books::piece(k, component).and_then(|(d, c)| {
        let c = parts::default_variant(d, c)?;
        let here = if component.book() == 0 { k.now().canvas.as_ref().and_then(|s| s.rect_of(d, c)).map(|r| (r.w, r.h)) } else { None };
        here.or_else(|| k.parts.previews.size(component.book(), c))
    });
    let tab = &mut k.tabs[k.tab];
    let (files, books) = (tab.files.clone(), &k.parts.books);
    let made = |d: &mut Doc| {
        let c = match component {
            Piece::Own(c) => Some(c),
            Piece::Lent(b, c) => books.get(b).and_then(|b| books::bring(d, &files, b, c)),
        };
        let c = c.and_then(|c| parts::default_variant(d, c))?;
        parts::make_instance(d, c)
    };
    if !put(tab, made, drawn, at) {
        refuse(k)
    }
}
/// The same with an instance that `make` makes, `size` large.
pub(super) fn insert_made(k: &mut Kalka, make: impl FnOnce(&mut Doc) -> Option<Id>, size: Option<(f32, f32)>) {
    if !put(k.now_mut(), make, size, None) {
        refuse(k)
    }
}
fn refuse(k: &mut Kalka) {
    k.notice = Some(t("This component cannot go there: it would hold itself.").into())
}
/// Whether it could, in one step.
fn put(tab: &mut Tab, make: impl FnOnce(&mut Doc) -> Option<Id>, drawn: Option<(f32, f32)>, at: Option<(f32, f32)>) -> bool {
    let done = tab.with_sight(|e, s| {
        e.doc.begin("Add instance");
        let made = make(&mut e.doc);
        let Some((new, c)) = made.and_then(|n| Some((n, component_of(&e.doc, n)?))) else {
            e.doc.cancel();
            return false;
        };
        let size = drawn.or_else(|| s.rect_of(&e.doc, c).map(|r| (r.w, r.h))).or_else(|| Some((px(e.doc.style(c, "width"))?, px(e.doc.style(c, "height"))?))).unwrap_or((100.0, 100.0));
        let by_itself = at.is_none();
        let at = at.unwrap_or_else(|| {
            let within = e.picked().last().copied().filter(|p| kalka_edit::is_frame(&e.doc, *p) && !is_component(&e.doc, *p) && !is_set(&e.doc, *p) && !is_instance(&e.doc, *p));
            within.and_then(|p| s.rect_of(&e.doc, p)).map_or_else(|| e.camera.to_canvas(e.view.0 / 2.0, e.view.1 / 2.0), |r| r.center())
        });
        let mut r = Rect::new((at.0 - size.0 / 2.0).round(), (at.1 - size.1 / 2.0).round(), size.0, size.1);
        if by_itself {
            // Nobody chose this place: beside a component or a copy that is there, not over it.
            let tops: Vec<Rect> = e.doc.layers(e.body()).filter(|t| is_component(&e.doc, *t) || is_set(&e.doc, *t) || is_instance(&e.doc, *t)).filter_map(|t| s.rect_of(&e.doc, t)).collect();
            while let Some(t) = tops.iter().find(|t| r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h) {
                r.x = (t.x + t.w).round() + 40.0
            }
        }
        e.put_new(s, new, &r);
        // A component never ends up in itself.
        if !e.doc.parent(new).is_some_and(|p| parts::fits(&e.doc, c, p)) {
            e.doc.cancel();
            return false;
        }
        e.doc.commit();
        e.pick([new]);
        true
    });
    done == Some(true)
}

/// Selects a layer of any page and brings it in sight.
pub(super) fn show(k: &mut Kalka, id: Id) {
    let tab: &mut Tab = k.now_mut();
    if let Some(p) = tab.edit.doc.page_of(id) {
        if p != tab.edit.page {
            tab.show_page(p)
        }
        tab.edit.pick([id]);
        tab.look = true
    }
}
