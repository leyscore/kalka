// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Arrows from one screen of a page to another, which say how a site or an app fits together. They are notes:
//! no layer, no click follows them, and no export has them. A page keeps its own, by the ids of its screens.
//! `about` reads and writes them; here is which screens they can link, and what is done to them.
use crate::about::{self, Arrow};
use kalka_doc::{Doc, Id, name};

/// A section only gathers screens: it is none.
pub fn is_section(d: &Doc, id: Id) -> bool {
    match d.attr(id, name::KALKA_TYPE) {
        "" => d.node(id).tag() == "section",
        k => k == "section",
    }
}
/// What arrows can link on a page, in its order: what stands on the canvas, and in sections, which only gather
/// screens.
pub fn screens(d: &Doc, page: usize) -> Vec<Id> {
    fn gather(d: &Doc, at: Id, out: &mut Vec<Id>) {
        for l in d.layers(at) {
            if is_section(d, l) { gather(d, l, out) } else { out.push(l) }
        }
    }
    let mut out = vec![];
    if let Some(p) = d.pages().get(page) {
        gather(d, p.body, &mut out)
    }
    out
}
/// The screen a layer is in, itself included.
pub fn screen_of(d: &Doc, id: Id) -> Option<Id> {
    let of_page = d.page_of(id)?;
    let all = screens(d, of_page);
    d.up(id).find(|i| all.contains(i))
}

/// The arrows of a page whose two screens are on it, with these screens. That of a deleted screen is there again
/// once the deletion is undone.
pub fn arrows(d: &Doc, page: usize) -> Vec<(Arrow, Id, Id)> {
    let all = d.pages().get(page).map(|p| about::arrows(d, p.body)).unwrap_or_default();
    if all.is_empty() {
        return vec![];
    }
    let here = screens(d, page);
    let screen = |id: &str| d.by_kalka_id(id).filter(|i| here.contains(i));
    all.into_iter().filter_map(|a| Some((screen(&a.from)?, screen(&a.to)?)).filter(|(f, t)| f != t).map(|(f, t)| (a, f, t))).collect()
}
/// Gives a page these arrows and no other. The caller makes it a step.
fn put(d: &mut Doc, page: usize, all: &[Arrow]) {
    if let Some(body) = d.pages().get(page).map(|p| p.body) {
        about::set_arrows(d, body, all)
    }
}
fn of(d: &Doc, page: usize) -> Vec<Arrow> {
    arrows(d, page).into_iter().map(|a| a.0).collect()
}
/// Arrows go by the ids of screens, which one made here may not have yet.
fn named(d: &mut Doc, id: Id) {
    if d.attr(id, name::KALKA_ID).is_empty() {
        let new = d.fresh_id();
        d.set_attr(id, name::KALKA_ID, &new)
    }
}

/// Links two screens of a page; gives the arrow's id. Two screens have one arrow each way: linked again, theirs
/// takes the label, if there is one.
pub fn link(d: &mut Doc, page: usize, from: Id, to: Id, label: &str) -> Option<String> {
    let here = screens(d, page);
    if from == to || !here.contains(&from) || !here.contains(&to) {
        return None;
    }
    named(d, from);
    named(d, to);
    let new = about::arrow(d, from, to, label);
    let mut all = of(d, page);
    let id = match all.iter_mut().find(|a| a.from == new.from && a.to == new.to) {
        Some(a) => {
            if !label.trim().is_empty() {
                a.label = new.label
            }
            a.id.clone()
        }
        None => {
            all.push(new);
            all[all.len() - 1].id.clone()
        }
    };
    put(d, page, &all);
    Some(id)
}
pub fn set_label(d: &mut Doc, page: usize, id: &str, label: &str) {
    let mut all = of(d, page);
    if let Some(a) = all.iter_mut().find(|a| a.id == id) {
        a.label = label.into();
        put(d, page, &all)
    }
}
/// Puts an arrow in the place of the one that has its id: its look, its way, its ends. It stays as it was when
/// one of its screens is not on the page, or when another arrow already goes from one to the other.
pub fn set(d: &mut Doc, page: usize, to: Arrow) -> bool {
    let mut all = of(d, page);
    let here = |id: &str| d.by_kalka_id(id).is_some_and(|i| screens(d, page).contains(&i));
    if to.from == to.to || !here(&to.from) || !here(&to.to) || all.iter().any(|a| a.id != to.id && a.from == to.from && a.to == to.to) {
        return false;
    }
    let Some(a) = all.iter_mut().find(|a| a.id == to.id) else { return false };
    *a = to;
    put(d, page, &all);
    true
}
/// The id a screen has in the file, given now if it has none.
pub fn id_of(d: &mut Doc, screen: Id) -> String {
    named(d, screen);
    d.attr(screen, name::KALKA_ID).into()
}
pub fn remove(d: &mut Doc, page: usize, id: &str) {
    let mut all = of(d, page);
    all.retain(|a| a.id != id);
    put(d, page, &all)
}
pub fn clear(d: &mut Doc, page: usize) {
    put(d, page, &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site() -> (Doc, Vec<Id>) {
        let mut d = kalka_files::blank();
        let v = ["Home", "Pricing", "Sign in"].iter().enumerate().map(|(i, n)| kalka_files::add_artboard(&mut d, 0, n, (i as f32 * 500.0, 0.0, 400.0, 300.0))).collect();
        d.start_history();
        (d, v)
    }

    #[test]
    fn two_screens_have_one_arrow_each_way() {
        let (mut d, v) = site();
        let a = link(&mut d, 0, v[0], v[1], " See\n prices ").unwrap();
        assert_eq!(link(&mut d, 0, v[0], v[1], ""), Some(a.clone()));
        link(&mut d, 0, v[1], v[0], "");
        assert_eq!(link(&mut d, 0, v[1], v[1], ""), None);
        let all = arrows(&d, 0);
        assert_eq!((all.len(), all[0].0.label.as_str(), all[1].1), (2, "See prices", v[1]));
        remove(&mut d, 0, &a);
        assert_eq!(arrows(&d, 0).len(), 1);
        clear(&mut d, 0);
        assert!(arrows(&d, 0).is_empty())
    }

    #[test]
    fn an_arrow_goes_to_another_screen() {
        let (mut d, v) = site();
        link(&mut d, 0, v[0], v[1], "In");
        link(&mut d, 0, v[1], v[0], "");
        let a = arrows(&d, 0)[0].0.clone();
        assert!(!set(&mut d, 0, a.clone().turned()));
        let third = id_of(&mut d, v[2]);
        assert!(set(&mut d, 0, Arrow { to: third, dashed: true, ..a }));
        let all = arrows(&d, 0);
        assert_eq!((all.len(), all[0].2, all[0].0.dashed, &*all[0].0.label), (2, v[2], true, "In"))
    }

    #[test]
    fn an_arrow_comes_back_with_its_screen() {
        let (mut d, v) = site();
        link(&mut d, 0, v[0], v[2], "In");
        d.start_history();
        d.begin("Delete");
        d.remove(v[2]);
        d.commit();
        assert!(arrows(&d, 0).is_empty());
        d.undo();
        assert_eq!(arrows(&d, 0).len(), 1);
    }
}
