// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What one does with components and instances. These only change what a layer says; the instances
//! follow by themselves when the step ends.
use crate::fields::{self, SHOWS, STANDS_FOR, TEXT, VISIBLE};
use crate::keeper::{put_list, set_words};
use crate::overrides::{self, LIST, Override, kind_of, overrides};
use crate::property::{self, ASSIGNED, Drives, PropertyKind, REFERENCES};
use crate::slot;
use crate::step;
use crate::tree::{at_path, component_name, component_of, default_variant, fits, instance_around, is_component, is_instance, kalka_id, link, linked, path_in, stands_for, type_of, uses};
use kalka_doc::{Attr, Doc, Id, Kind, NONE, name};
use kalka_style::props;
use serde_json::Value;
use std::collections::HashMap;

/// Makes a layer a component where it stands. A text, a picture or an instance has to be wrapped first.
pub fn make_component(d: &mut Doc, id: Id) -> bool {
    let fit = d.is_layer(id) && !is_component(d, id) && crate::tree::instance_of(d, id).is_none() && type_of(d, id) != "component-set" && !d.is_text_layer(id) && !kalka_doc::is_void(d.node(id).tag()) && d.node(id).tag() != "svg";
    if fit {
        step(d, "Create component", |d| {
            name_layer(d, id);
            d.set_attr(id, name::KALKA_TYPE, "component")
        })
    }
    fit
}

/// Gives a layer an id when a page written by hand has none for it: it is what its copies name. The
/// pieces of a drawing and the words of a text are no layers of their own; what a joined shape is made of is.
pub(crate) fn name_layer(d: &mut Doc, id: Id) {
    if d.is_layer(id) && !d.has_attr(id, name::KALKA_ID) && !is_piece(d, id) {
        let new = d.fresh_id();
        d.set_attr(id, name::KALKA_ID, &new)
    }
}
/// Whether a node without an id is only a part of a drawing or of a sentence.
pub(crate) fn is_piece(d: &Doc, id: Id) -> bool {
    !d.is_layer(id) || d.node(id).tag() == "br" || d.up(id).skip(1).any(|i| d.node(i).tag() == "svg") || d.parent(id).is_some_and(|p| d.children(p).any(|k| d.node(k).kind() == Kind::Text && !d.node(k).text().trim().is_empty()))
}

/// A copy of a layer that follows it, with all it holds; nowhere yet.
pub(crate) fn new_copy(d: &mut Doc, source: Id) -> Id {
    for id in d.walk(source).collect::<Vec<_>>() {
        name_layer(d, id)
    }
    d.copy_with(source, &mut |d, from, attrs| {
        let id = kalka_id(d, from);
        if id.is_empty() {
            return;
        }
        for a in attrs.iter_mut().filter(|a| a.name == name::KALKA_TYPE && &*a.value == "component") {
            a.value = "instance".into()
        }
        // What the source is to its own component is not the copy's; but which properties drive it is.
        let mut m = props::read(d, from);
        m.retain(|k, _| !fields::is_ours(k) || k == REFERENCES || k == "style");
        m.insert(SHOWS.into(), id.into());
        let value = props::text(m).into();
        match attrs.iter_mut().find(|a| a.name == name::KALKA_PROPS) {
            Some(a) => a.value = value,
            None => attrs.push(Attr { name: name::KALKA_PROPS, value }),
        }
    })
}

/// A new instance of a component, nowhere yet.
pub fn make_instance(d: &mut Doc, component: Id) -> Option<Id> {
    if !is_component(d, component) {
        return None;
    }
    let new = new_copy(d, component);
    let name = component_name(d, component);
    d.set_attr(new, name::KALKA_NAME, &name);
    d.remove_attr(new, name::HIDDEN);
    d.remove_attr(new, name::KALKA_LOCKED);
    let mut css = fields::without(d.attr(new, name::STYLE), fields::is_place);
    // What it places inside itself is measured from it, in a layout too.
    if kalka_style::flow::is_counted_from(kalka_style::Said::of(d), new) {
        css = kalka_doc::set_decl(&css, "position", "relative")
    }
    d.set_attr(new, name::STYLE, &css);
    Some(new)
}

/// Puts an instance of a component, or of the default variant of a set, in a layer.
pub fn insert_instance(d: &mut Doc, component: Id, parent: Id, before: Id) -> Option<Id> {
    let c = default_variant(d, component)?;
    if !fits(d, c, parent) {
        return None;
    }
    step(d, "Add instance", |d| {
        let new = make_instance(d, c)?;
        d.insert(new, parent, before);
        Some(new)
    })
}

/// Whether an instance may show a component without that one ending up inside itself.
pub fn can_show(d: &Doc, instance: Id, component: Id) -> bool {
    is_component(d, component) && d.up(instance).skip(1).all(|p| !is_component(d, p) || !uses(d, component, p))
}

/// Whether a component may have an instance of another in it.
pub fn can_hold(d: &Doc, component: Id, other: Id) -> bool {
    component != other && !uses(d, other, component)
}

/// Has `to` take one field of `from`.
fn copy_field(d: &mut Doc, from: Id, to: Id, field: &str) {
    if field == TEXT {
        let kids: Vec<Id> = d.children(from).collect();
        if let [one] = kids[..]
            && d.node(one).kind() == Kind::Text
        {
            let words = d.node(one).text().to_string();
            if d.text_of(to) != words {
                set_words(d, to, &words);
            }
            return;
        }
        for k in d.children(to).collect::<Vec<_>>() {
            d.remove(k)
        }
        for k in kids {
            let new = d.copy(k);
            d.insert(new, to, NONE)
        }
        return;
    }
    if let Some(n) = fields::attr_of(field) {
        match d.node(from).attr(n).map(String::from) {
            Some(v) => d.set_attr(to, n, &v),
            None => d.remove_attr(to, n),
        }
        return;
    }
    let of = |s: &str| -> Vec<(String, String)> { kalka_doc::decls(s).filter(|p| fields::of_css(p.0).iter().any(|f| f == field)).map(|p| (p.0.into(), p.1.into())).collect() };
    let mine = of(d.attr(from, name::STYLE));
    let gone = of(d.attr(to, name::STYLE)).into_iter().filter(|p| mine.iter().all(|m| m.0 != p.0)).map(|p| (p.0, String::new()));
    let css: Vec<(String, String)> = gone.chain(mine.iter().cloned()).collect();
    if !css.is_empty() {
        let css: Vec<(&str, &str)> = css.iter().map(|p| (&*p.0, &*p.1)).collect();
        d.set_styles(to, &css)
    }
    let (theirs, mut its) = (props::read(d, from), props::read(d, to));
    if !fields::is_ours(field) && theirs.get(field) != its.get(field) {
        match theirs.get(field) {
            Some(v) => its.insert(field.into(), v.clone()),
            None => its.remove(field),
        };
        if its.is_empty() { d.remove_attr(to, name::KALKA_PROPS) } else { d.set_attr(to, name::KALKA_PROPS, &props::text(its)) }
    }
}

fn instances_within(d: &Doc, id: Id) -> Vec<Id> {
    d.walk(id).filter(|i| is_instance(d, *i)).collect()
}

/// Has an instance show another component. What it changed stays on the layers that both components
/// call by the same names.
pub fn swap(d: &mut Doc, instance: Id, component: Id) -> bool {
    if !is_instance(d, instance) || !can_show(d, instance, component) || component_of(d, instance) == Some(component) {
        return false;
    }
    step(d, "Swap instance", |d| swap_with(d, instance, component, &mut |d| d.follow()))
}

/// The same inside a step; `sync` has instances follow what was done so far.
pub(crate) fn swap_with(d: &mut Doc, instance: Id, component: Id, sync: &mut dyn FnMut(&mut Doc)) -> bool {
    let was = component_of(d, instance);
    if was == Some(component) || !can_show(d, instance, component) {
        return false;
    }
    let me = kalka_id(d, instance).to_string();
    let outer = instance_around(d, instance);
    if let Some(o) = outer {
        let mut list = overrides(d, o);
        let old = link(d, instance).unwrap_or_default().into_owned();
        overrides::add(&mut list, &me, STANDS_FOR, old.into());
        overrides::add(&mut list, &me, SHOWS, Value::Bool(true));
        put_list(d, o, &list)
    }
    // What was changed, in the instances inside too, with the names that lead to it.
    struct Changed {
        node: Id,
        path: Vec<String>,
        field: String,
        shown: Option<Id>,
    }
    let mut changed = vec![];
    for i in instances_within(d, instance) {
        for o in overrides(d, i).into_iter().filter(|o| o.field != STANDS_FOR && o.node != me) {
            let Some(node) = d.by_kalka_id(&o.node) else { continue };
            if let Some(path) = path_in(d, node, instance).filter(|p| !p.is_empty()) {
                changed.push(Changed { node, path, shown: (o.field == SHOWS).then(|| component_of(d, node)).flatten(), field: o.field })
            }
        }
    }
    let parked = slot::park(d, instance);
    let named_after = outer.is_none() && was.is_some_and(|c| component_name(d, c) == d.layer_name(instance));
    let mine: Vec<Override> = overrides(d, instance).into_iter().filter(|o| o.node == me).collect();
    name_layer(d, component);
    let to = kalka_id(d, component).to_string();
    props::set(d, instance, [(SHOWS, Some(to.into())), (LIST, overrides::written(&mine, &me))]);
    if named_after {
        let name = component_name(d, component);
        d.set_attr(instance, name::KALKA_NAME, &name)
    }
    sync(d);
    for c in changed {
        let Some(now) = at_path(d, instance, &c.path) else { continue };
        if c.field == SHOWS {
            if let Some(to) = c.shown.filter(|_| is_instance(d, now)) {
                swap_with(d, now, to, sync);
            }
        } else {
            copy_field(d, c.node, now, &c.field)
        }
    }
    slot::unpark(d, instance, parked);
    true
}

/// Makes an instance plain layers, as it shows, and with it the instances it sits in.
pub fn detach(d: &mut Doc, instance: Id) -> bool {
    if !is_instance(d, instance) {
        return false;
    }
    step(d, "Detach instance", |d| {
        let mut at = Some(instance);
        while let Some(i) = at {
            at = instance_around(d, i);
            for k in d.layers(i).collect::<Vec<_>>() {
                pass_down(d, i, k);
            }
            let held: Vec<Id> = d.layers(i).collect();
            for k in held {
                release(d, k)
            }
            d.remove_attr(i, name::KALKA_TYPE);
            props::set(d, i, [SHOWS, LIST, ASSIGNED].map(|k| (k, None)))
        }
    });
    true
}

/// Gives the instances in `top` what an instance around them changed there. Gives the changes that
/// are of layers elsewhere.
pub(crate) fn pass_down(d: &mut Doc, instance: Id, top: Id) -> Vec<Override> {
    let mut left = vec![];
    for o in overrides(d, instance) {
        let Some(n) = d.by_kalka_id(&o.node).filter(|n| *n == top || d.is_inside(*n, top)) else {
            left.push(o);
            continue;
        };
        let nearest = d.up(n).take_while(|i| *i != instance).find(|i| is_instance(d, *i));
        let swap = o.field == STANDS_FOR || o.field == SHOWS;
        // A swap of one that sits in another stays noted there.
        let to = if swap { instance_around(d, n).filter(|i| *i != instance) } else { nearest };
        if let Some(to) = to {
            let mut list = overrides(d, to);
            if overrides::add(&mut list, &o.node, &o.field, o.value) {
                put_list(d, to, &list)
            }
        }
    }
    left
}

/// Frees a layer and all it holds from what they copied. The instances among them copy their
/// components directly.
pub(crate) fn release(d: &mut Doc, id: Id) {
    free(d, id);
    if !is_instance(d, id) {
        for k in d.layers(id).collect::<Vec<_>>() {
            release(d, k)
        }
    }
}
/// The same for one layer.
pub(crate) fn free(d: &mut Doc, id: Id) {
    if !is_instance(d, id) {
        if link(d, id).is_some() {
            props::set(d, id, [(SHOWS, None)])
        }
        crate::code::settle(d, id);
        return;
    }
    crate::code::settle(d, id);
    for _ in 0..crate::tree::DEEP {
        let Some(s) = linked(d, id).filter(|s| is_instance(d, *s) && *s != id) else { return };
        take_changes(d, s, id);
        link_past(d, id)
    }
}

/// Gives an instance that is about to stop following another what that one changed and it did not.
fn take_changes(d: &mut Doc, from: Id, to: Id) {
    let mut given = props::read(d, to).remove(ASSIGNED).and_then(|v| if let Value::Object(m) = v { Some(m) } else { None }).unwrap_or_default();
    if let Some(Value::Object(theirs)) = props::member(d, from, ASSIGNED) {
        for (k, v) in theirs {
            given.entry(k).or_insert(v);
        }
        props::set(d, to, [(ASSIGNED, Some(Value::Object(given)))])
    }
    let theirs = overrides(d, from);
    if theirs.is_empty() {
        return;
    }
    let (own, me) = (kalka_id(d, from).to_string(), kalka_id(d, to).to_string());
    let copies: HashMap<String, String> = d.walk(to).skip(1).filter_map(|k| Some((stands_for(d, k)?.into_owned(), kalka_id(d, k).to_string()))).collect();
    let mut list = overrides(d, to);
    for o in theirs {
        let node = if o.node == own { Some(&me) } else { copies.get(&o.node) };
        if let Some(n) = node {
            overrides::add(&mut list, n, &o.field, o.value);
        }
    }
    put_list(d, to, &list)
}

/// Points an instance and what it holds at what their sources copy, one level further.
fn link_past(d: &mut Doc, instance: Id) {
    let past = |d: &Doc, id: &str| d.by_kalka_id(id).and_then(|s| Some(link(d, s)?.into_owned()));
    let mut todo = vec![instance];
    while let Some(id) = todo.pop() {
        if let Some(to) = link(d, id).and_then(|l| past(d, &l)) {
            props::set(d, id, [(SHOWS, Some(to.into()))])
        }
        if d.attr(id, name::KALKA_PROPS).contains(STANDS_FOR) {
            let mut list = overrides(d, id);
            for o in list.iter_mut().filter(|o| o.field == STANDS_FOR) {
                if let Some(to) = o.value.as_str().and_then(|s| past(d, s)) {
                    o.value = to.into()
                }
            }
            put_list(d, id, &list)
        }
        let kids: Vec<Id> = d.layers(id).collect();
        if slot::is_filled(d, id) {
            // The one it copied had filled the slot: what is there is its own now.
            for k in kids {
                release(d, k)
            }
        } else {
            todo.extend(kids)
        }
    }
}

/// Has an instance that was swapped in another show what the component has there again.
fn unswap(d: &mut Doc, instance: Id, o: &Override) {
    // It may have been moved out since.
    if let Some(k) = d.by_kalka_id(&o.node).filter(|k| d.is_inside(*k, instance)) {
        props::set(d, k, [(SHOWS, Some(o.value.clone()))])
    }
}

/// Takes back all that an instance changed, those inside it included.
pub fn reset(d: &mut Doc, instance: Id) -> bool {
    if !is_instance(d, instance) || component_of(d, instance).is_none() {
        return false;
    }
    step(d, "Reset instance", |d| {
        for i in instances_within(d, instance) {
            if d.page_of(i).is_none() {
                // It was in a slot that was given back.
                continue;
            }
            for (frame, _) in slot::slots_in(d, i) {
                if slot::is_filled(d, frame) {
                    slot::give_back(d, frame)
                }
            }
            for o in overrides(d, i).iter().filter(|o| o.field == STANDS_FOR) {
                unswap(d, i, o)
            }
            props::set(d, i, [(LIST, None), (ASSIGNED, None)])
        }
    });
    true
}

/// Takes back one of [`crate::CHANGE_KINDS`] of what an instance changed.
pub fn reset_kind(d: &mut Doc, instance: Id, kind: &str) -> bool {
    let Some(c) = component_of(d, instance).filter(|_| is_instance(d, instance)) else { return false };
    step(d, "Reset instance", |d| {
        let (gone, kept): (Vec<_>, Vec<_>) = overrides(d, instance).into_iter().partition(|o| kind_of(&o.field) == kind);
        for o in gone.iter().filter(|o| o.field == STANDS_FOR) {
            unswap(d, instance, o)
        }
        // A value given to a property is such a change too.
        let of = match kind {
            "text" => Some(PropertyKind::Text),
            "visibility" => Some(PropertyKind::Boolean),
            "swap" => Some(PropertyKind::Swap),
            _ => None,
        };
        for p in property::properties(d, c) {
            if Some(&p.kind) == of.as_ref() {
                slot::assign(d, instance, &p.id, None)
            }
        }
        put_list(d, instance, &kept)
    });
    true
}

/// Gives a component what one of its instances changed; its other instances follow.
pub fn push_to_component(d: &mut Doc, instance: Id) -> bool {
    let Some(main) = linked(d, instance).filter(|c| is_instance(d, instance) && is_component(d, *c) && !crate::code::is_coded(d, *c)) else { return false };
    let list = overrides(d, instance);
    let source = |d: &Doc, o: &Override| -> Option<(Id, Id)> {
        let copy = d.by_kalka_id(&o.node)?;
        let source = d.by_kalka_id(&stands_for(d, copy)?)?;
        (source == main || d.is_inside(source, main)).then_some((copy, source))
    };
    let (push, kept): (Vec<_>, Vec<_>) = list.into_iter().partition(|o| source(d, o).is_some());
    if push.is_empty() {
        return false;
    }
    step(d, "Push changes to component", |d| {
        for o in push.iter().filter(|o| o.field != STANDS_FOR) {
            let Some((copy, source)) = source(d, o) else { continue };
            if o.field == SHOWS {
                if let Some(c) = component_of(d, copy) {
                    swap_with(d, source, c, &mut |_| {});
                }
                let id = kalka_id(d, source).to_string();
                props::set(d, copy, [(SHOWS, Some(id.into()))]);
                continue;
            }
            copy_field(d, copy, source, &o.field);
            // A property that decides it has a new default.
            let drives = match &*o.field {
                TEXT => Drives::Text,
                VISIBLE => Drives::Visible,
                _ => continue,
            };
            if let Some(p) = property::driven_by(d, source, drives)
                && let Some((owner, _)) = slot::definer(d, instance, &p)
            {
                let now = property::shown(d, copy, drives);
                property::set_default(d, owner, &p, &now);
                slot::assign(d, instance, &p, None)
            }
        }
        put_list(d, instance, &kept)
    });
    true
}

/// Makes the component of an instance again when it was deleted: a copy of what the instance shows,
/// whose layers take the ids the deleted ones had, so that every instance follows it as before. It is
/// nowhere yet.
pub fn restore_component(d: &mut Doc, instance: Id) -> Option<Id> {
    if !is_instance(d, instance) || link(d, instance).is_none() || linked(d, instance).is_some() {
        return None;
    }
    // The deleted layers are known until the file is closed: they say what the instances in them showed.
    let old: HashMap<String, Id> = (0..d.len() as Id).filter(|i| d.is_layer(*i) && !kalka_id(d, *i).is_empty() && d.page_of(*i).is_none()).map(|i| (kalka_id(d, i).to_string(), i)).collect();
    let new = d.copy(instance);
    let pairs: Vec<(Id, Id)> = d.walk(instance).zip(d.walk(new)).filter(|p| d.is_layer(p.0)).collect();
    for (from, to) in pairs {
        let gone = stands_for(d, from).map(|s| s.into_owned());
        let was = gone.as_ref().and_then(|g| old.get(g)).copied();
        let of_old = |k: &'static str| (k, was.and_then(|w| props::member(d, w, k)));
        let known = [of_old(SHOWS), of_old(LIST), of_old(ASSIGNED), of_old(property::DEFINED), of_old("componentPropertyValues"), of_old(crate::code::CODE)];
        let shows = known[0].1.is_some();
        props::set(d, to, known);
        if let Some(g) = &gone {
            d.set_attr(to, name::KALKA_ID, g)
        }
        if to != new && is_instance(d, to) && !shows {
            d.remove_attr(to, name::KALKA_TYPE)
        }
    }
    d.set_attr(new, name::KALKA_TYPE, "component");
    let css = fields::without(d.attr(new, name::STYLE), |p| matches!(p, "left" | "top" | "position"));
    d.set_attr(new, name::STYLE, &css);
    // What the instance changed is the component's now.
    props::set(d, instance, [(LIST, None), (ASSIGNED, None)]);
    Some(new)
}
