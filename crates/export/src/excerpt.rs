// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The part of a document that an export needs, to work on away from the window.
use crate::Root;
use kalka_doc::{Doc, Id, Kind, Name, Page, Sheet};
use std::collections::HashMap;
use std::sync::Arc;

/// Made in a moment on the window's thread, opened on another.
pub struct Excerpt {
    sheets: Vec<Sheet>,
    /// What it says beside its pages. The variables are there, and interactions read and set them.
    texts: Vec<(String, Arc<str>)>,
    pages: Vec<Part>,
}
/// What there is of a page. Layers are told by how many elements come before them in `html`: not all have an
/// identity of their own.
struct Part {
    page: Page,
    html: String,
    /// What the page itself says, such as its theme.
    dress: Vec<(Name, String)>,
    /// The artboards, with where they are.
    places: Vec<(usize, (f32, f32))>,
    /// Which of the layers asked for each one is, first.
    roots: Vec<(usize, usize, [f32; 4])>,
}
fn elements(d: &Doc, from: impl Iterator<Item = Id>) -> impl Iterator<Item = Id> {
    from.flat_map(|i| d.walk(i)).filter(|i| d.node(*i).kind() == Kind::Element)
}

impl Excerpt {
    /// Layers, with the artboards around them: what they look like may depend on those.
    pub fn of(d: &Doc, roots: &[Root]) -> Option<Excerpt> {
        let mut by: Vec<(usize, Vec<(usize, Root)>)> = vec![];
        for (n, r) in roots.iter().enumerate() {
            let page = d.page_of(r.id)?;
            match by.iter_mut().find(|p| p.0 == page) {
                Some(p) => p.1.push((n, *r)),
                None => by.push((page, vec![(n, *r)])),
            }
        }
        let sources = sources(d, roots);
        for page in sources.iter().filter_map(|b| d.page_of(*b)) {
            if by.iter().all(|p| p.0 != page) {
                by.push((page, vec![]))
            }
        }
        let pages: Vec<Part> = by.iter().map(|(p, roots)| Part::of(d, *p, roots, &sources)).collect();
        (!pages.is_empty()).then(|| Excerpt { sheets: d.shown_sheets().to_vec(), texts: d.text_files().map(|(n, t)| (n.into(), t.clone())).collect(), pages })
    }
    /// The document it was, with only that in it, and the layers there.
    pub fn open(&self) -> (Doc, Vec<Root>) {
        let mut d = Doc::new();
        for s in &self.sheets {
            d.read_sheet(&s.file, &s.css)
        }
        for (n, t) in &self.texts {
            d.read_text_file(n, t)
        }
        let mut roots: Vec<(usize, Root)> = self.pages.iter().flat_map(|p| p.open(&mut d)).collect();
        roots.sort_by_key(|r| r.0);
        (d, roots.into_iter().map(|r| r.1).collect())
    }
}
/// The artboards of the components these layers show, and of those they show in turn: an instance that becomes another
/// variant needs the variant, which is drawn elsewhere.
fn sources(d: &Doc, roots: &[Root]) -> Vec<Id> {
    let mut out: Vec<Id> = vec![];
    let mut left: Vec<Id> = roots.iter().filter_map(|r| d.artboard_of(r.id)).collect();
    while let Some(b) = left.pop() {
        for c in elements(d, std::iter::once(b)).filter(|i| kalka_parts::is_instance(d, *i)).filter_map(|i| kalka_parts::component_of(d, i)) {
            if let Some(of) = d.artboard_of(c).filter(|of| !out.contains(of)) {
                out.push(of);
                left.push(of)
            }
        }
    }
    out
}
impl Part {
    /// The artboards of `roots`, and those of `sources` that are on this page.
    fn of(d: &Doc, nth_page: usize, roots: &[(usize, Root)], sources: &[Id]) -> Part {
        let page = &d.pages()[nth_page];
        let mut boards: Vec<Id> = roots.iter().filter_map(|r| d.artboard_of(r.1.id)).chain(sources.iter().copied().filter(|b| d.page_of(*b) == Some(nth_page))).collect();
        boards.sort_unstable();
        boards.dedup();
        // Styles that stand among the artboards count for all of them.
        let parts: Vec<Id> = d.children(page.body).filter(|c| d.node(*c).kind() == Kind::Raw || boards.binary_search(c).is_ok()).collect();
        let nth: HashMap<Id, usize> = elements(d, parts.iter().copied()).enumerate().map(|(n, i)| (i, n)).collect();
        Part {
            html: parts.iter().map(|c| d.outer_html(*c)).collect(),
            page: page.clone(),
            dress: d.node(page.body).attrs().iter().map(|a| (a.name, a.value.to_string())).collect(),
            places: boards.iter().filter_map(|b| Some((*nth.get(b)?, d.place(*b)))).collect(),
            roots: roots.iter().filter_map(|(n, r)| Some((*n, *nth.get(&r.id)?, r.rect))).collect(),
        }
    }
    fn open(&self, d: &mut Doc) -> Vec<(usize, Root)> {
        let (body, _) = d.read_page(&self.html);
        for (n, v) in &self.dress {
            d.set_attr(body, *n, v)
        }
        d.read_in_page(Page { body, ..self.page.clone() });
        let all: Vec<Id> = elements(d, d.children(body)).collect();
        for (n, (x, y)) in &self.places {
            if let Some(b) = all.get(*n) {
                d.set_place(*b, *x, *y)
            }
        }
        self.roots.iter().filter_map(|(at, n, rect)| Some((*at, Root { id: *all.get(*n)?, rect: *rect }))).collect()
    }
}
