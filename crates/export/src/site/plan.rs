// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which artboards are the pages of a site, at which addresses, and which are the same page on a phone.
use crate::html::Web;
use crate::look::Paper;
use crate::markup::slug;
use crate::{Read, Root};
use kalka_doc::{Doc, Id, name};
use kalka_parts::{is_component, is_instance};
use kalka_proto::clicks::{Goes, clicks};
use kalka_proto::links;
use kalka_style::value;

/// Windows no wider than this are phones.
pub(super) const PHONE: u32 = 767;
/// The least an artboard measures to be a page, and the most for one drawn for a phone.
const PAGE: f32 = 320.0;
const NARROW: f32 = 600.0;
/// What a page says that was drawn at one narrow width alone: how wide, for Build to show it as it was drawn.
pub const DRAWN: &str = "data-drawn-at";
/// The most an artboard drawn for a phone or for a tablet held upright measures.
const HELD: f32 = 1000.0;

pub(crate) struct Board {
    pub root: Root,
    pub name: String,
    pub route: String,
    /// The same page drawn apart for phones, with layers of its own.
    pub phone: Option<Root>,
}

/// The artboards of a page that a site is made of, in the order people read them. `size` is where each is.
pub fn roots_of(d: &Doc, page: usize, rect: &dyn Fn(Id) -> Option<[f32; 4]>) -> Vec<Root> {
    let large = |id: Id| rect(id).filter(|r| r[2] >= PAGE && r[3] >= PAGE).map(|rect| Root { id, rect });
    let first = links::in_order(d, page).into_iter().filter(|i| !is_component(d, *i) && !is_instance(d, *i)).filter_map(large);
    let mut out: Vec<Root> = vec![];
    for r in first {
        out.push(r);
        // Its other widths come with it, whatever they measure.
        out.extend(kalka_widths::screens(d, r.id).into_iter().skip(1).filter(|s| !d.has_attr(*s, name::HIDDEN)).filter_map(|id| Some(Root { id, rect: rect(id)? })))
    }
    out
}

/// `Home` when a name says it is the first page of a site.
fn is_home(name: &str) -> bool {
    matches!(slug(name).as_str(), "home" | "homepage" | "home-page" | "index" | "accueil" | "page-d-accueil" | "landing" | "landing-page" | "startseite" | "inicio" | "pagina-principal" | "strona-glowna")
}
/// Whether a name is another's with only words for a phone after it.
fn is_phone_of(name: &str, wide: &str) -> bool {
    let (name, wide) = (slug(name), slug(wide));
    let Some(more) = name.strip_prefix(&wide).filter(|_| !wide.is_empty()) else { return false };
    (more.is_empty() || more.starts_with('-')) && more.split('-').all(|w| matches!(w, "" | "mobile" | "phone" | "iphone" | "android" | "smartphone" | "telephone" | "mobil" | "movil" | "handy" | "sm" | "xs" | "small") || w.bytes().all(|c| c.is_ascii_digit()))
}

/// A page of the site that artboards make.
#[derive(Clone, Debug, PartialEq)]
pub struct Planned {
    pub id: Id,
    pub name: String,
    /// Its address, without its first `/`: none for the first page.
    pub route: String,
}
impl Planned {
    /// What a tab says of it when nobody said otherwise.
    pub fn title(&self, site: &str) -> String {
        super::title_of(&self.name, &self.route, site)
    }
}
/// The pages of the site before it is written, those of phones left to the page they are of.
pub fn pages_of(d: &Doc, roots: &[Root]) -> Vec<Planned> {
    boards(d, roots).into_iter().map(|b| Planned { id: b.root.id, name: b.name, route: b.route }).collect()
}

pub(crate) fn boards(d: &Doc, roots: &[Root]) -> Vec<Board> {
    let whole: Vec<Root> = roots.iter().filter(|r| links::source(d, r.id).is_none_or(|s| !roots.iter().any(|o| d.attr(o.id, name::KALKA_ID) == s))).copied().collect();
    let mut out: Vec<Board> = vec![];
    let mut phones = vec![];
    for r in &whole {
        let name = d.layer_name(r.id);
        let narrow = r.rect[2] <= NARROW;
        if narrow && whole.iter().any(|w| w.rect[2] > NARROW && is_phone_of(&name, &d.layer_name(w.id))) {
            phones.push((*r, name))
        } else {
            out.push(Board { root: *r, name, route: String::new(), phone: None })
        }
    }
    for (r, name) in phones {
        // The longest name wins: `About us mobile` is not `About`'s.
        let of = out.iter_mut().filter(|b| b.phone.is_none() && b.root.rect[2] > NARROW && is_phone_of(&name, &b.name)).max_by_key(|b| b.name.len());
        match of {
            Some(b) => b.phone = Some(r),
            None => out.push(Board { root: r, name, route: String::new(), phone: None }),
        }
    }
    let home = out.iter().position(|b| is_home(&b.name)).unwrap_or(0);
    if home < out.len() {
        let b = out.remove(home);
        out.insert(0, b)
    }
    let mut taken = std::collections::HashSet::from([String::new()]);
    for (n, b) in out.iter_mut().enumerate().skip(1) {
        let mut base = slug(&b.name);
        // A class cannot start with a digit, an address can.
        if base.starts_with('n') && base[1..].starts_with(|c: char| c.is_ascii_digit()) && b.name.trim_start().starts_with(|c: char| c.is_ascii_digit()) {
            base.remove(0);
        }
        // Names that mean something else in the folders of pages.
        if base.is_empty() || matches!(base.as_str(), "index" | "route" | "layout") {
            base = format!("page-{}", n + 1)
        }
        b.route = (1..).map(|i| if i == 1 { base.clone() } else { format!("{base}-{i}") }).find(|r| taken.insert(r.clone())).unwrap_or(base)
    }
    out
}

/// What the pages, and what opens over them, do in a browser: how they follow its window, and where their layers lead.
pub(crate) fn web(d: &Doc, boards: &[Board], written: &[Id], url: &dyn Fn(&str) -> String) -> Web {
    let mut w = Web::default();
    let none: Read = &|_| None;
    let page = d.page_of(boards[0].root.id).unwrap_or(0);
    let paper = Paper::new(d, none, page, &[]);
    for b in boards {
        w.others.extend(b.phone);
        let mut own = vec![b.root.id];
        // From the widest: each says what it changes to the one before.
        let mut wider = b.root.rect[2];
        for s in kalka_widths::screens(d, b.root.id).into_iter().skip(1).filter(|s| !d.has_attr(*s, name::HIDDEN)) {
            let Some(wide) = value::px(&d.look(s, "width")).filter(|w| *w < wider) else { continue };
            let from = (if wide <= NARROW { PHONE as f32 } else if wide <= 1024.0 { 1199.0 } else { wide }).min(wider - 1.0).max(wide);
            wider = wide;
            for (layer, twin) in twins(d, b.root.id, s) {
                w.narrow.entry(layer).or_default().push((from as u32, twin))
            }
            w.others.push(Root { id: s, rect: [0.0, 0.0, wide, 0.0] });
            own.push(s)
        }
        let alone = own.len() == 1 && b.phone.is_none();
        for id in own.into_iter().chain(b.phone.map(|p| p.id)) {
            let loose = |c: Id| matches!(paper.look(c).get("position"), "absolute" | "fixed");
            let mut kids = d.layers(id).peekable();
            if kids.peek().is_none() || !kids.all(loose) {
                w.fluid.insert(id);
            }
            // With nothing drawn for wider windows, nobody said what it is there. With something, it follows them up to
            // it, unless what it holds is as wide as it was drawn whatever the window.
            let wide = value::px(&d.look(id, "width")).unwrap_or(0.0);
            let stiff = || d.walk(id).skip(1).any(|c| loose(c) && !d.text_of(c).trim().is_empty() || value::px(paper.look(c).get("width")).is_some_and(|w| w > wide * 0.6));
            if wide > 0.0 && wide <= HELD && (alone || stiff()) {
                w.held.insert(id);
                if alone {
                    w.attrs.entry(id).or_default().push((DRAWN.into(), wide.round().to_string()))
                }
            }
            // Words placed by hand do not follow a window.
            let most = wide * 0.6;
            if d.walk(id).skip(1).any(|c| loose(c) && !d.text_of(c).trim().is_empty() || value::px(paper.look(c).get("width")).is_some_and(|w| w > most && w > 400.0)) {
                w.rigid.insert(id);
            }
        }
    }
    let route = |s: Id| boards.iter().find(|b| b.root.id == s || b.phone.is_some_and(|p| p.id == s)).map(|b| url(&b.route));
    for c in clicks(d, written) {
        let to = match c.goes {
            Goes::Screen(s) => route(s),
            Goes::Url(u) => Some(u),
            Goes::Back => None,
        };
        // A link holds no other thing to click, and is in none.
        let clicked = |i: Id| i != c.layer && matches!(d.node(i).tag(), "a" | "button" | "input" | "select" | "textarea" | "summary");
        let inside = d.up(c.layer).skip(1).any(|u| w.links.contains_key(&u) || clicked(u));
        if let Some(to) = to.filter(|_| c.layer != c.screen && !inside && !d.walk(c.layer).any(clicked)) {
            w.links.insert(c.layer, to);
        }
    }
    w
}
/// The layers of an artboard with what they are on another of its widths.
fn twins(d: &Doc, first: Id, other: Id) -> Vec<(Id, Id)> {
    let by: std::collections::HashMap<&str, Id> = d.walk(first).filter(|i| d.is_layer(*i) || *i == first).map(|i| (d.attr(i, name::KALKA_ID), i)).filter(|x| !x.0.is_empty()).collect();
    d.walk(other).filter_map(|t| Some((*by.get(links::source(d, t)?.as_str())?, t))).collect()
}
