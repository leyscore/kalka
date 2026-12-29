// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! One screen drawn at several widths: a computer's, a tablet's, a phone's.
//!
//! The widest artboard is the first of its group. The others are artboards too, and each of their layers
//! names the one it is on the first (`responsiveSource`, in the file). Which layers there are is the same
//! at every width. How one looks follows the next wider artboard, value by value, until it is given a
//! value of its own.
//!
//! [`watch`] is all an open document needs: from then on each step ends with the other widths brought
//! along, and one undo takes back both.
mod follow;
mod layers;
mod pass;

pub use layers::name_layers;
use kalka_doc::{Doc, Id, NONE, decls, name};
use kalka_parts::is_place;
use kalka_style::{props, value};
use std::borrow::Cow;

/// The member of `data-kalka-props` that names the layer of the first artboard.
const SOURCE: &str = "responsiveSource";
/// The space between two artboards of a group.
const APART: f32 = 120.0;

/// Has the widths of the screens of a document follow each other from now on. For every document opened.
pub fn watch(d: &mut Doc) {
    d.set_last_follower(Box::new(follow::Keeper::default()))
}

/// Whether a layer is another or somewhere in it.
pub(crate) fn is_in(d: &Doc, id: Id, above: Id) -> bool {
    id == above || d.is_inside(id, above)
}
/// The id a layer names, as it is in the file.
pub(crate) fn named(d: &Doc, id: Id) -> Option<Cow<'_, str>> {
    let s = d.attr(id, name::KALKA_PROPS);
    let at = s.find(SOURCE)?;
    // Read for each layer of a screen when a step ends, so at a glance where that is enough.
    let quick = s[at + SOURCE.len()..].strip_prefix("\":\"").and_then(|v| v.split_once('"')).filter(|v| !v.0.contains('\\'));
    match quick {
        Some((v, _)) => Some(v.into()),
        None => props::member(d, id, SOURCE)?.as_str().map(|s| s.to_string().into()),
    }
    .filter(|s: &Cow<str>| !s.is_empty())
}
/// The layer of the first artboard that one of another width is.
pub(crate) fn source(d: &Doc, id: Id, first: Id) -> Option<Id> {
    d.by_kalka_id(&named(d, id)?).filter(|s| is_in(d, *s, first))
}
/// How wide an artboard says it is.
fn width(d: &Doc, screen: Id) -> f32 {
    value::px(&d.look(screen, "width")).unwrap_or(0.0)
}

/// The first artboard of the group a layer is in: its own when there is no group.
pub fn first_screen(d: &Doc, id: Id) -> Option<Id> {
    let top = d.artboard_of(id)?;
    match named(d, top) {
        Some(s) => d.by_kalka_id(&s).filter(|s| d.is_artboard(*s)),
        None => Some(top),
    }
}
/// The artboards of a group, from the widest: the first, then those of its page that name it.
pub fn screens(d: &Doc, first: Id) -> Vec<Id> {
    let mut out = vec![first];
    let id = d.attr(first, name::KALKA_ID);
    if let Some(body) = d.parent(first).filter(|_| !id.is_empty()) {
        out.extend(d.layers(body).filter(|k| *k != first && named(d, *k).is_some_and(|s| s == id)))
    }
    out[1..].sort_by(|a, b| width(d, *b).total_cmp(&width(d, *a)));
    out
}
/// The layer that `id` is on another artboard of its group.
pub fn twin(d: &Doc, id: Id, screen: Id) -> Option<Id> {
    let first = first_screen(d, id)?;
    let source = if is_in(d, id, first) { id } else { source(d, id, first)? };
    if screen == first {
        return Some(source);
    }
    let own = d.attr(source, name::KALKA_ID);
    d.walk(screen).find(|k| named(d, *k).is_some_and(|s| s == own))
}
/// The layer whose look one follows: itself, one width up. `None` for a layer of no group, or of the first.
pub fn wider(d: &Doc, id: Id) -> Option<Id> {
    let all = screens(d, first_screen(d, id)?);
    let at = all.iter().position(|s| is_in(d, id, *s))?;
    twin(d, id, all[at.checked_sub(1)?])
}

/// Whether a property says where a screen is or how big, which each says for itself.
pub(crate) fn is_own(d: &Doc, id: Id, prop: &str) -> bool {
    d.is_artboard(id) && (is_place(prop) || matches!(prop, "width" | "height" | "min-height"))
}

/// Something a layer says otherwise than the one it follows.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Own {
    Style(String),
    /// An attribute: `hidden`, `class`, `data-kalka-locked`.
    Attr(name::Name),
    /// What the file keeps of it beside its style: a brush, an effect CSS has no word for.
    Kept(String),
    /// Its words, or its drawing.
    Inside,
}

/// What a layer says of itself, where it no longer follows the next wider one.
pub fn own_values(d: &Doc, id: Id) -> Vec<Own> {
    let Some(from) = wider(d, id) else { return vec![] };
    let mut out: Vec<Own> = vec![];
    for (p, _) in decls(d.attr(id, name::STYLE)).chain(decls(d.attr(from, name::STYLE))) {
        let p = Own::Style(p.into());
        if let Own::Style(n) = &p
            && d.style(id, n) != d.style(from, n)
            && !is_own(d, id, n)
            && !out.contains(&p)
        {
            out.push(p)
        }
    }
    out.extend([name::HIDDEN, name::CLASS, name::KALKA_LOCKED].into_iter().filter(|n| d.node(id).attr(*n) != d.node(from).attr(*n)).map(Own::Attr));
    let (mine, theirs) = (props::read(d, id), props::read(d, from));
    let kept = mine.keys().chain(theirs.keys().filter(|k| !mine.contains_key(*k))).filter(|k| !pass::is_apart(k) && mine.get(*k) != theirs.get(*k));
    out.extend(kept.map(|k| Own::Kept(k.clone())));
    if pass::is_value(d, id) && pass::inside(d, &Default::default(), id) != pass::inside(d, &Default::default(), from) {
        out.push(Own::Inside)
    }
    out
}

/// Gives a layer the look it would follow back. `false` when it has nothing of its own.
pub fn reset(d: &mut Doc, id: Id) -> bool {
    let own = own_values(d, id);
    reset_some(d, id, &own)
}
/// The same for a few of its [`own_values`].
pub fn reset_some(d: &mut Doc, id: Id, some: &[Own]) -> bool {
    let Some(from) = wider(d, id).filter(|_| !some.is_empty()) else { return false };
    step(d, "Reset to wider screen", |d| {
        for o in some {
            match o {
                Own::Style(p) => {
                    let v = d.style(from, p).to_string();
                    d.set_style(id, p, &v)
                }
                Own::Attr(n) => pass::put(d, id, *n, d.node(from).attr(*n).map(String::from).as_deref()),
                Own::Kept(k) => {
                    let v = props::member(d, from, k);
                    props::set(d, id, [(k.as_str(), v)])
                }
                Own::Inside => pass::refill(d, from, id),
            }
        }
    });
    true
}

/// Adds a narrower copy of an artboard, right of its group, which starts as the next wider one is.
/// `None` when the artboard is no wider, is such a copy itself, or has one of this width.
pub fn add_screen(d: &mut Doc, first: Id, w: f32, name: &str) -> Option<Id> {
    if !d.is_artboard(first) || d.is_text_layer(first) || named(d, first).is_some() {
        return None;
    }
    let all = screens(d, first);
    let from = *all.iter().rfind(|s| width(d, **s) > w)?;
    if all.iter().any(|s| (width(d, *s) - w).abs() < 0.5) {
        return None;
    }
    let (_, y) = d.place(first);
    let right = all.iter().map(|s| d.place(*s).0 + width(d, *s)).fold(f32::MIN, f32::max);
    Some(step(d, "Add breakpoint", |d| {
        let new = layers::copy(d, from);
        layers::pair(d, new, from, first, &mut |_, _| {});
        d.set_attr(new, name::KALKA_NAME, name);
        d.set_style(new, "width", &value::to_px(w));
        let body = d.parent(first).unwrap_or(NONE);
        d.insert(new, body, NONE);
        d.set_place(new, right + APART, y);
        new
    }))
}

/// Does something as one step of undo, or as a part of the step that is open.
fn step<T>(d: &mut Doc, label: &str, f: impl FnOnce(&mut Doc) -> T) -> T {
    let own = !d.is_editing();
    if own {
        d.begin(label)
    }
    let out = f(d);
    if own {
        d.commit()
    }
    out
}
