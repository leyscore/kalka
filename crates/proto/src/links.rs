// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What leads where on a page: its screens, its flows, and the links between them.
use crate::model::{self, Do, every};
use kalka_parts::{component_of, is_component, is_instance, set_of, source_of, variants};
use kalka_doc::{Change, Cursor, Doc, Id, name};
use kalka_style::props::{self, text_of};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};

/// A way through the prototype: the screen it starts at, with a name.
#[derive(Clone, PartialEq, Debug)]
pub struct Flow {
    pub at: Id,
    pub name: String,
    pub about: String,
    /// Flows are in the order of these.
    key: String,
}

const FLOW: &str = "prototypeStartingPoint";

pub fn flow_at(d: &Doc, at: Id) -> Option<Flow> {
    let v = props::member(d, at, FLOW)?;
    let m = v.as_object()?;
    let text = |k| text_of(m, k).to_string();
    Some(Flow { at, name: text("name"), about: text("description"), key: text("position") })
}
/// The page's flows, in their order.
pub fn flows(d: &Doc, page: usize) -> Vec<Flow> {
    let mut all: Vec<Flow> = d.pages().get(page).into_iter().flat_map(|p| d.layers(p.body)).filter_map(|k| flow_at(d, k)).collect();
    all.sort_by(|a, b| a.key.cmp(&b.key));
    all
}
pub fn set_flow(d: &mut Doc, f: &Flow) {
    props::set(d, f.at, [(FLOW, Some(json!({"description": f.about, "name": f.name, "position": f.key})))])
}
pub fn remove_flow(d: &mut Doc, at: Id) {
    props::set(d, at, [(FLOW, None)])
}
/// Starts a flow at a screen, after the others.
pub fn add_flow(d: &mut Doc, page: usize, at: Id) {
    let all = flows(d, page);
    let key = after(all.last().map_or("", |f| &f.key));
    // One was perhaps taken away between two others.
    let name = (all.len() + 1..).map(|n| format!("Flow {n}")).find(|n| all.iter().all(|f| f.name != *n));
    set_flow(d, &Flow { at, name: name.unwrap_or_default(), about: String::new(), key })
}
/// A short key that sorts after another, of the characters from `!` to `~`.
fn after(key: &str) -> String {
    const LOW: u32 = ' ' as u32;
    const HIGH: u32 = '~' as u32 + 1;
    let mut out = String::new();
    let mut from = key.chars();
    loop {
        let at = from.next().map_or(LOW, |c| (c as u32).clamp(LOW, HIGH));
        if HIGH - at > 1 {
            out.extend(char::from_u32((at + HIGH) / 2));
            return out;
        }
        out.extend(char::from_u32(at))
    }
}

/// The page's own frames: what an interaction can go to.
pub fn screens(d: &Doc, page: usize) -> Vec<Id> {
    d.pages().get(page).into_iter().flat_map(|p| d.layers(p.body)).filter(|k| !d.is_text_layer(*k)).collect()
}
/// The screen this one is a copy of, for another width.
pub fn source(d: &Doc, screen: Id) -> Option<String> {
    props::member(d, screen, "responsiveSource")?.as_str().filter(|s| !s.is_empty()).map(str::to_string)
}
/// The layer an action of `from` is about. One of a component names a layer of that component: in an instance, it is
/// the one that stands for it there.
pub fn aim(d: &Doc, from: Id, to: &str) -> Option<Id> {
    let t = d.by_kalka_id(to)?;
    if d.artboard_of(t) == d.artboard_of(from) {
        return Some(t);
    }
    // A copy of a copy: as deep as components are put in one another.
    let is_it = |i: Id| std::iter::successors(source_of(d, i), |s| source_of(d, *s)).take(8).any(|s| s == t);
    let inside = d.up(from).filter(|i| is_instance(d, *i)).find_map(|i| d.walk(i).find(|k| is_it(*k)));
    Some(inside.unwrap_or(t))
}
/// Where a link of the screen `from` that leads to `to` really goes: a screen made for a phone leads to the
/// phone's version of the other.
pub fn same_width(d: &Doc, page: usize, from: Id, to: Id) -> Id {
    if source(d, from).is_none() {
        return to;
    }
    let id = |s| d.attr(s, name::KALKA_ID).to_string();
    let main = source(d, to).unwrap_or_else(|| id(to));
    let width = d.style(from, "width");
    let same = screens(d, page).into_iter().find(|s| d.style(*s, "width") == width && (id(*s) == main || source(d, *s).as_ref() == Some(&main)));
    same.unwrap_or(to)
}
/// The visible screens as a person reads them, row by row, without the copies for other widths.
pub fn in_order(d: &Doc, page: usize) -> Vec<Id> {
    /// Frames this far apart are still on one row.
    const ROW: f32 = 160.0;
    let mut all: Vec<Id> = screens(d, page).into_iter().filter(|k| !d.has_attr(*k, name::HIDDEN) && source(d, *k).is_none()).collect();
    all.sort_by(|a, b| d.place(*a).1.total_cmp(&d.place(*b).1));
    let mut out = vec![];
    while let Some(first) = all.first() {
        let top = d.place(*first).1;
        let n = all.iter().take_while(|k| d.place(**k).1 - top <= ROW).count();
        let mut row: Vec<Id> = all.drain(..n).collect();
        row.sort_by(|a, b| d.place(*a).0.total_cmp(&d.place(*b).0));
        out.extend(row)
    }
    out
}

/// The most layers offered to scroll to.
const TARGETS: usize = 200;

/// Where an action of a kind on a layer can go.
pub fn targets(d: &Doc, page: usize, id: Id, kind: Do) -> Vec<Id> {
    match kind {
        // The other looks of the component it is in, itself perhaps.
        Do::ChangeTo => {
            let set = d.up(id).find_map(|i| if is_component(d, i) { set_of(d, i) } else { component_of(d, i).filter(|_| is_instance(d, i)).and_then(|c| set_of(d, c)) });
            set.map_or(vec![], |s| variants(d, s))
        }
        Do::ScrollTo => d.artboard_of(id).into_iter().flat_map(|top| d.walk(top).skip(1)).filter(|i| d.is_layer(*i)).take(TARGETS).collect(),
        _ => {
            let own = d.artboard_of(id);
            screens(d, page).into_iter().filter(|s| kind != Do::Navigate || Some(*s) != own).collect()
        }
    }
}
/// The names of layers; those that share one are numbered, so that a list tells them apart.
pub fn names(d: &Doc, ids: &[Id]) -> Vec<String> {
    let all: Vec<String> = ids.iter().map(|i| d.layer_name(*i)).collect();
    let mut seen: HashMap<&str, (usize, usize)> = HashMap::new();
    for n in &all {
        seen.entry(n).or_default().0 += 1
    }
    let number = |n: &String| {
        let s = seen.get_mut(n.as_str()).expect("each name was counted");
        s.1 += 1;
        if s.0 > 1 { format!("{n} ({})", s.1) } else { n.clone() }
    };
    all.iter().map(number).collect()
}

/// One arrow, from a layer to where one of its actions goes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Link {
    pub from: Id,
    pub to: Id,
    /// Which interaction of the layer, and which of its actions, those of conditionals included.
    pub reaction: usize,
    pub action: usize,
    pub kind: Do,
}

struct Lead {
    to: String,
    reaction: usize,
    action: usize,
    kind: Do,
}
fn leads(d: &Doc, id: Id) -> Vec<Lead> {
    let mut out = vec![];
    for (reaction, r) in model::read(d, id).iter().enumerate() {
        for (action, a) in every(&r.actions).into_iter().enumerate() {
            if let Some(kind) = a.kind.filter(|k| k.goes() && !a.to.is_empty()) {
                out.push(Lead { to: a.to.clone(), reaction, action, kind })
            }
        }
    }
    out
}
fn link(d: &Doc, from: Id, l: &Lead) -> Option<Link> {
    Some(Link { from, to: d.by_kalka_id(&l.to)?, reaction: l.reaction, action: l.action, kind: l.kind })
}
/// Every link of a layer and of what it holds.
pub fn links(d: &Doc, id: Id) -> Vec<Link> {
    d.walk(id).flat_map(|i| leads(d, i).into_iter().filter_map(move |l| link(d, i, &l)).collect::<Vec<_>>()).collect()
}

/// The links of the document, kept as it changes: only the layers that changed are read again.
#[derive(Default)]
pub struct Web {
    seen: Option<Cursor>,
    page: usize,
    by: BTreeMap<Id, Vec<Lead>>,
    /// Those of the page.
    pub links: Vec<Link>,
}
impl Web {
    /// Says whether something may have changed.
    pub fn follow(&mut self, d: &Doc, page: usize) -> bool {
        let now = d.cursor();
        if self.seen == Some(now) && self.page == page {
            return false;
        }
        let mut stale = self.page != page;
        match self.seen {
            Some(c) => {
                for change in d.changes_since(c) {
                    match *change {
                        Change::Attr(id, name::KALKA_PROPS) => stale |= self.read(d, id),
                        // An id given late, or a layer hidden, may be what a link waits for.
                        Change::Attr(_, name::KALKA_ID) | Change::Pages | Change::Removed { .. } => stale = true,
                        Change::Inserted { node, .. } => {
                            for i in d.walk(node) {
                                self.read(d, i);
                            }
                            stale = true
                        }
                        Change::All => {
                            self.start(d);
                            stale = true
                        }
                        _ => {}
                    }
                }
            }
            None => {
                self.start(d);
                stale = true
            }
        }
        (self.seen, self.page) = (Some(now), page);
        if stale {
            self.links = self.by.iter().filter(|(id, _)| d.page_of(**id) == Some(page)).flat_map(|(id, all)| all.iter().filter_map(|l| link(d, *id, l))).collect()
        }
        stale
    }
    fn start(&mut self, d: &Doc) {
        self.by.clear();
        for p in d.pages() {
            for i in d.walk(p.body) {
                self.read(d, i);
            }
        }
    }
    /// Says whether the layer has or had links.
    fn read(&mut self, d: &Doc, id: Id) -> bool {
        let all = leads(d, id);
        if all.is_empty() {
            return self.by.remove(&id).is_some();
        }
        self.by.insert(id, all);
        true
    }
}

/// The name files give a layer; it gets one when it has none.
pub fn id_of(d: &mut Doc, id: Id) -> String {
    let has = d.attr(id, name::KALKA_ID);
    if !has.is_empty() {
        return has.into();
    }
    let new = d.fresh_id();
    d.set_attr(id, name::KALKA_ID, &new);
    new
}

/// What the page is shown on, a member of its `<body>`.
pub(crate) fn of_page(d: &Doc, page: usize, key: &str) -> Option<Value> {
    props::member(d, d.pages().get(page)?.body, key)
}
