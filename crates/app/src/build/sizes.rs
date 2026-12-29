// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page of a site at the size of a tablet or of a phone. There is one page: its own rules make it fit, and what
//! is changed while it is seen on a phone is for phones alone.
//!
//! The style a layer has is the one it has at the size on screen, so every tool of the editor works as it always
//! does. Beside it are kept its style on a computer ([`BASE`]) and what the other sizes have otherwise. Going from
//! one size to another is a step like the others: undoing something shows it at the size it was done at.
use crate::sizes::Size as Screen;
use kalka_doc::{Did, Doc, Follower, Id, Name, decls, name};
use kalka_sites::model::Size;
use std::collections::HashSet;

/// The artboard: the size on screen, then how wide it was.
const AT: &str = "data-kalka-size";
/// The style of a layer on a computer, while it looks otherwise at the size on screen.
const BASE: &str = "data-kalka-base";
const OWN: [(Size, &str); 2] = [(Size::Tablet, "data-kalka-tablet"), (Size::Phone, "data-kalka-phone")];
/// The value of what a size has not, though a computer has it.
const NONE_OF_IT: &str = "-";
/// What going to another size is called among the steps.
pub const STEP: &str = "Another size of screen";

type Values = Vec<(String, String)>;

/// How wide a page was drawn, when it was for a phone or a tablet alone: what is changed on it is for all the sizes.
pub fn drawn(d: &Doc) -> Option<f32> {
    let by = Name::of(kalka_export::site::DRAWN);
    d.walk(board(d)?).take(12).find_map(|i| d.node(i).attr(by)?.parse().ok()).filter(|w| (200.0..=1000.0).contains(w))
}
/// The size a page is first seen at: the one it was drawn for.
pub fn first(d: &Doc) -> Size {
    match drawn(d) {
        Some(w) if w <= 600.0 => Size::Phone,
        Some(_) => Size::Tablet,
        None => Size::All,
    }
}
/// How wide a page is seen. Each tool calls tablet a range of its own: 768 is in all of them.
pub fn width(d: &Doc, s: Size) -> Option<f32> {
    match s {
        Size::Tablet | Size::Phone if s == first(d) => drawn(d),
        Size::All => None,
        Size::Tablet => Some(768.0),
        Size::Phone => Some(390.0),
    }
}
pub fn screen(s: Size) -> Screen {
    match s {
        Size::All => Screen::Computer,
        Size::Tablet => Screen::Tablet,
        Size::Phone => Screen::Phone,
    }
}
pub fn size(s: Screen) -> Size {
    match s {
        Screen::Computer => Size::All,
        Screen::Tablet => Size::Tablet,
        Screen::Phone => Size::Phone,
    }
}

fn said<'a>(d: &'a Doc, id: Id, n: &str) -> Option<&'a str> {
    d.node(id).attr(Name::of(n))
}
fn say(d: &mut Doc, id: Id, n: &str, v: Option<&str>) {
    match v {
        Some(v) if said(d, id, n) != Some(v) => d.set_attr(id, Name::of(n), v),
        None if said(d, id, n).is_some() => d.remove_attr(id, Name::of(n)),
        _ => {}
    }
}
fn board(d: &Doc) -> Option<Id> {
    d.layers(d.pages().first()?.body).next()
}
/// The size a page is seen at.
pub fn at(d: &Doc) -> Size {
    board(d).map_or(Size::All, |b| at_of(d, b))
}
fn at_of(d: &Doc, board: Id) -> Size {
    match said(d, board, AT).and_then(|s| s.split(' ').next()) {
        Some("tablet") => Size::Tablet,
        Some("phone") => Size::Phone,
        _ => Size::All,
    }
}

/// What a style has otherwise than another, without the colours of the site: they are the same at all sizes.
fn otherwise(base: &str, now: &str) -> Values {
    super::changes::otherwise(base, now).into_iter().filter(|v| !v.0.starts_with("--")).collect()
}
/// A style with these values over it.
fn with(base: &str, own: &Values) -> String {
    let mut out = base.to_string();
    for (n, v) in own {
        out = kalka_doc::set_decl(&out, n, v)
    }
    out
}
fn written(own: &Values) -> Option<String> {
    let all: Vec<String> = own.iter().map(|(n, v)| format!("{n}: {}", if v.is_empty() { NONE_OF_IT } else { v })).collect();
    (!all.is_empty()).then(|| all.join("; "))
}
fn read(s: &str) -> Values {
    decls(s).map(|d| (d.0.to_string(), if d.1 == NONE_OF_IT { String::new() } else { d.1.to_string() })).collect()
}

/// The style of a layer on a computer, whatever the size on screen.
pub fn base(d: &Doc, id: Id) -> String {
    let now = d.attr(id, name::STYLE);
    let Some(base) = said(d, id, BASE) else { return now.into() };
    let mut out = base.to_string();
    for (n, v) in super::changes::otherwise(base, now).iter().filter(|v| v.0.starts_with("--")) {
        out = kalka_doc::set_decl(&out, n, v)
    }
    out
}
/// What a layer has otherwise at a size.
pub fn own(d: &Doc, id: Id, size: Size) -> Values {
    if size == Size::All {
        return vec![];
    }
    if size == at(d) {
        return said(d, id, BASE).map_or(vec![], |b| otherwise(b, d.attr(id, name::STYLE)));
    }
    OWN.iter().find(|o| o.0 == size).and_then(|o| said(d, id, o.1)).map_or(vec![], read)
}
/// What a layer has otherwise at the size on screen, with what a computer has.
pub fn own_here(d: &Doc, id: Id) -> Values {
    let base = base(d, id);
    let of = |p: &str| decls(&base).filter(|x| x.0 == p).last().map_or(String::new(), |x| x.1.to_string());
    own(d, id, at(d)).into_iter().map(|(p, _)| (p.clone(), of(&p))).collect()
}
/// These are again as on a computer.
pub fn same_again(d: &mut Doc, id: Id, some: &[String]) {
    let size = at(d);
    let none: Values = some.iter().map(|p| (p.clone(), String::new())).collect();
    d.without_last(|d| {
        d.begin("Same as on a computer");
        set_own(d, id, size, &none);
        d.commit()
    })
}
/// Gives a layer other values of its own at a size; an empty one takes back what was said.
pub fn set_own(d: &mut Doc, id: Id, size: Size, new: &[(String, String)]) {
    let mut all = own(d, id, size);
    all.retain(|a| !new.iter().any(|n| n.0 == a.0));
    all.extend(new.iter().filter(|n| !n.1.is_empty()).cloned());
    put(d, id, size, &all)
}
/// Gives a layer what it has at a size, whole.
pub fn put(d: &mut Doc, id: Id, size: Size, all: &Values) {
    if size == at(d) {
        let b = base(d, id);
        let to = with(&b, all);
        say(d, id, BASE, Some(&*b).filter(|_| to != b));
        d.set_css(id, &to)
    } else if let Some(o) = OWN.iter().find(|o| o.0 == size) {
        say(d, id, o.1, written(all).as_deref())
    }
}
/// Gives a layer values it has at all the sizes that have none of their own.
pub fn set_base(d: &mut Doc, id: Id, new: &[(String, String)]) {
    let (here, was) = (at(d), base(d, id));
    let own = own(d, id, here);
    let to = with(&was, &new.to_vec());
    let now = with(&to, &own);
    say(d, id, BASE, Some(&*to).filter(|_| now != to));
    d.set_css(id, &now)
}

/// Shows a page at a size. It is a step of its own.
pub fn show(d: &mut Doc, to: Size) {
    let Some(b) = board(d) else { return };
    let from = at_of(d, b);
    if from == to {
        return;
    }
    d.without_last(|d| {
        d.begin(STEP);
        let names: Vec<&str> = OWN.iter().map(|o| o.1).chain([BASE]).collect();
        let touched: Vec<Id> = d.walk(b).skip(1).filter(|i| names.iter().any(|n| said(d, *i, n).is_some())).collect();
        for id in touched {
            let (base, left, new) = (base(d, id), own(d, id, from), own(d, id, to));
            let now = with(&base, &new);
            for (s, n) in OWN {
                if s == from {
                    say(d, id, n, written(&left).as_deref())
                } else if s == to {
                    say(d, id, n, None)
                }
            }
            say(d, id, BASE, Some(&*base).filter(|_| now != base));
            d.set_css(id, &now)
        }
        let wide = match said(d, b, AT).and_then(|s| Some(s.split_once(' ')?.1.to_string())) {
            Some(w) => w,
            None => d.style(b, "width").to_string(),
        };
        match width(d, to) {
            Some(w) => {
                say(d, b, AT, Some(&format!("{} {wide}", if to == Size::Tablet { "tablet" } else { "phone" })));
                d.set_style(b, "width", &format!("{w}px"))
            }
            None => {
                say(d, b, AT, None);
                d.set_style(b, "width", &wide)
            }
        }
    })
}
/// The sizes something was given a look of its own at.
pub fn used(d: &Doc) -> Vec<Size> {
    let Some(b) = board(d) else { return vec![] };
    let here = at_of(d, b);
    let mut out = vec![];
    for id in d.walk(b).skip(1) {
        for (s, n) in OWN {
            if !out.contains(&s) && said(d, id, if s == here { BASE } else { n }).is_some() {
                out.push(s)
            }
        }
    }
    out
}

/// Keeps the style of a computer beside the one that is changed at another size.
pub struct Keeper;
impl Follower for Keeper {
    fn follow(&mut self, d: &mut Doc) {
        let Some(b) = board(d).filter(|b| at_of(d, *b) != Size::All && drawn(d).is_none()) else { return };
        let (mut styled, mut came, mut gone) = (vec![], HashSet::new(), HashSet::new());
        for x in d.did(|_| true) {
            match x {
                Did::Attr { node, name: name::STYLE, old, .. } => styled.push((node, old)),
                Did::Inserted { node, .. } => _ = came.insert(node),
                Did::Removed { node, .. } => _ = gone.insert(node),
                _ => {}
            }
        }
        for (id, old) in styled {
            // What is new is new everywhere, and a word of a text is text: all the sizes have it.
            let new = d.up(id).any(|i| came.contains(&i) && !gone.contains(&i));
            let words = d.up(id).skip(1).any(|i| d.is_text_layer(i));
            if id == b || !d.is_layer(id) || !d.is_inside(id, b) || new || words {
                continue;
            }
            let now = d.attr(id, name::STYLE).to_string();
            let base = said(d, id, BASE).map_or_else(|| old.as_deref().unwrap_or("").to_string(), String::from);
            say(d, id, BASE, Some(&*base).filter(|_| !otherwise(&base, &now).is_empty()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> (Doc, Id, Id) {
        let mut d = kalka_files::blank();
        let b = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 1440.0, 900.0));
        d.read_nodes("<div><h1 style=\"color: red; padding: 8px\">Bread</h1><p>From <b>seven</b></p></div>", b);
        d.start_history();
        d.set_last_follower(Box::new(Keeper));
        let all: Vec<Id> = d.walk(board(&d).unwrap()).filter(|i| d.is_layer(*i)).collect();
        (d, all[2], all[3])
    }
    fn values(v: &[(&str, &str)]) -> Values {
        v.iter().map(|v| (v.0.into(), v.1.into())).collect()
    }
    fn change(d: &mut Doc, id: Id, n: &str, v: &str) {
        d.begin("Change");
        d.set_style(id, n, v);
        d.commit()
    }

    #[test]
    fn what_is_changed_on_a_phone_is_for_phones() {
        let (mut d, title, p) = page();
        change(&mut d, p, "color", "blue");
        show(&mut d, Size::Phone);
        assert_eq!((at(&d), d.style(board(&d).unwrap(), "width")), (Size::Phone, "390px"));
        change(&mut d, title, "color", "green");
        change(&mut d, title, "padding", "");
        assert_eq!((d.style(title, "color"), &*base(&d, title)), ("green", "color: red; padding: 8px"));
        let own_there = values(&[("color", "green"), ("padding", "")]);
        assert_eq!((own(&d, title, Size::Phone), own(&d, title, Size::Tablet), own(&d, p, Size::Phone)), (own_there.clone(), vec![], vec![]));
        show(&mut d, Size::Tablet);
        assert_eq!((d.attr(title, name::STYLE), own(&d, title, Size::Phone), used(&d)), ("color: red; padding: 8px", own_there.clone(), vec![Size::Phone]));
        change(&mut d, title, "color", "black");
        show(&mut d, Size::All);
        assert_eq!((d.attr(title, name::STYLE), d.style(board(&d).unwrap(), "width")), ("color: red; padding: 8px", "1440px"));
        // On a computer, it is for all the sizes that say nothing of it.
        change(&mut d, title, "color", "gold");
        change(&mut d, title, "margin", "4px");
        show(&mut d, Size::Phone);
        assert_eq!((d.style(title, "color"), d.style(title, "margin"), d.style(title, "padding")), ("green", "4px", ""));
        // The same as on a computer again: nothing of its own is left.
        change(&mut d, title, "color", "gold");
        change(&mut d, title, "padding", "8px");
        assert_eq!((own(&d, title, Size::Phone), said(&d, title, BASE)), (vec![], None));
    }

    #[test]
    fn a_change_is_taken_back_at_any_size() {
        let (mut d, title, _) = page();
        show(&mut d, Size::Phone);
        change(&mut d, title, "color", "green");
        d.without_last(|d| {
            d.begin("Undo");
            set_base(d, title, &values(&[("color", "pink"), ("margin", "2px")]));
        });
        assert_eq!((d.style(title, "color"), d.style(title, "margin"), &*base(&d, title)), ("green", "2px", "color: pink; padding: 8px; margin: 2px"));
        d.without_last(|d| {
            d.begin("Undo");
            set_own(d, title, Size::Phone, &values(&[("color", "")]))
        });
        assert_eq!((d.style(title, "color"), said(&d, title, BASE)), ("pink", None));
        d.without_last(|d| {
            d.begin("Undo");
            set_own(d, title, Size::Tablet, &values(&[("color", "blue")]))
        });
        show(&mut d, Size::Tablet);
        assert_eq!(d.style(title, "color"), "blue");
        // One step for the size, and what was before it comes back.
        assert_eq!(d.last_label(), Some(STEP));
        d.undo();
        assert_eq!((at(&d), d.style(title, "color")), (Size::Phone, "pink"))
    }

    #[test]
    fn what_is_new_and_the_words_are_for_all_the_sizes() {
        let (mut d, title, p) = page();
        show(&mut d, Size::Phone);
        d.begin("Paste");
        let new = d.copy(title);
        d.insert(new, d.parent(title).unwrap(), kalka_doc::NONE);
        d.set_style(new, "color", "green");
        d.commit();
        let bold = d.children(p).find(|c| d.node(*c).tag() == "b").unwrap();
        change(&mut d, bold, "color", "green");
        assert!(used(&d).is_empty());
        show(&mut d, Size::All);
        assert_eq!((d.style(new, "color"), d.style(bold, "color")), ("green", "green"))
    }
}
