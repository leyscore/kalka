// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The texts of a selection that hold data, and which item of a list each is of.
use crate::kind::{Kind, kind_of, waits, words};
use kalka_doc::{Doc, Id, name, px};
use std::collections::HashMap;

/// A text to fill.
pub(crate) struct Slot {
    /// The layer, or one node of its words when each tells something else.
    pub id: Id,
    pub text: String,
    pub kind: Option<Kind>,
    /// The person, the product or the article it tells of.
    pub record: usize,
    /// The item it is in, by its place in [`Slots::items`].
    pub item: Option<usize>,
    size: f32,
}
#[derive(Default)]
pub(crate) struct Slots {
    pub all: Vec<Slot>,
    pub items: Vec<Item>,
    records: usize,
}
#[derive(Clone, Copy)]
pub(crate) struct Item {
    pub id: Id,
    /// Its place in its list, and which list.
    place: usize,
    list: usize,
    in_menu: bool,
}

pub(crate) fn is_hidden(d: &Doc, id: Id) -> bool {
    d.has_attr(id, name::HIDDEN) || d.look(id, "display") == "none"
}
pub(crate) fn is_locked(d: &Doc, id: Id) -> bool {
    d.up(id).any(|i| d.has_attr(i, name::KALKA_LOCKED))
}
/// What the person called it.
pub(crate) fn given(d: &Doc, id: Id) -> &str {
    d.attr(id, name::KALKA_NAME)
}
/// What it is and what it holds, to tell those that look alike.
pub(crate) fn shape(d: &Doc, id: Id) -> String {
    let one = |i| if d.is_text_layer(i) { "words" } else { d.node(i).tag() };
    d.layers(id).fold(one(id).to_string(), |s, c| s + " " + one(c))
}
/// The layers in one that look alike, two at least: the items of a list, of a grid, of a table. Hidden ones too
/// when `all` are asked for.
pub(crate) fn lists(d: &Doc, id: Id, all: bool) -> Vec<Vec<Id>> {
    let mut out: Vec<(String, Vec<Id>)> = vec![];
    let mut place: HashMap<String, usize> = HashMap::new();
    for c in d.layers(id).filter(|c| !d.is_text_layer(*c) && d.layers(*c).next().is_some() && (all || !is_hidden(d, *c))) {
        let s = shape(d, c);
        let i = *place.entry(s.clone()).or_insert_with(|| {
            out.push((s, vec![]));
            out.len() - 1
        });
        out[i].1.push(c)
    }
    out.into_iter().map(|a| a.1).filter(|g| g.len() > 1).collect()
}
pub(crate) fn texts(d: &Doc, id: Id) -> Vec<Id> {
    let mut out = vec![];
    fn into(d: &Doc, id: Id, out: &mut Vec<Id>) {
        if is_hidden(d, id) {
        } else if d.is_text_layer(id) {
            out.push(id)
        } else {
            d.layers(id).for_each(|c| into(d, c, out))
        }
    }
    into(d, id, &mut out);
    out
}
/// The words of a button say what it does, those of a label what a field is for.
fn is_label(d: &Doc, id: Id) -> bool {
    matches!(d.node(id).tag(), "button" | "label" | "th" | "legend" | "option") || d.attr(id, kalka_doc::Name::of("role")) == "button"
}
/// The first row of a table made of plain layers: words that name what is under them.
fn is_head(d: &Doc, id: Id) -> bool {
    let all = texts(d, id);
    all.len() > 1 && all.iter().all(|t| waits(&d.text_of(*t)).is_some() || kind_of(&d.text_of(*t), "").is_none()) && all.iter().filter(|t| waits(&d.text_of(**t)).is_some()).count() * 2 >= all.len()
}
fn is_menu(d: &Doc, id: Id) -> bool {
    d.up(id).any(|i| {
        let n = given(d, i).to_lowercase();
        d.node(i).tag() == "nav" || n.split(|c: char| !c.is_alphanumeric()).any(|w| matches!(w, "nav" | "navigation" | "navbar" | "menu" | "sidebar" | "tabs" | "tab" | "footer" | "breadcrumb"))
    })
}

impl Slots {
    pub fn of(d: &Doc, picked: &[Id]) -> Slots {
        let mut out = Slots::default();
        let roots: Vec<Id> = picked.iter().copied().filter(|i| d.has(*i) && d.is_layer(*i) && !d.up(*i).skip(1).any(|u| picked.contains(&u))).collect();
        for (i, id) in roots.iter().copied().enumerate() {
            // Cards filled one by one differ by their place beside the others.
            let alike = || {
                let own = shape(d, id);
                d.parent(id).map_or(0, |p| d.layers(p).take_while(|c| *c != id).filter(|c| shape(d, *c) == own).count())
            };
            let record = if roots.len() > 1 { i } else { alike() };
            // The first item of a list shows the first hard case.
            out.records = out.records.max(record + 1).next_multiple_of(3);
            let (first, before) = (out.all.len(), out.items.len());
            out.visit(d, id, record, None);
            // A card is an item of its own; a screen or a list is not.
            if out.items.len() == before && !d.is_artboard(id) {
                out.items.push(Item { id, place: record, list: usize::MAX, in_menu: is_menu(d, id) });
                for s in &mut out.all[first..] {
                    s.item = Some(before)
                }
            }
        }
        out.leave_order();
        out.name_roles();
        for s in &mut out.all {
            if s.item.is_none() && s.kind.is_some_and(Kind::is_of_items) {
                s.kind = None
            }
        }
        out
    }
    fn visit(&mut self, d: &Doc, id: Id, record: usize, item: Option<usize>) {
        if is_hidden(d, id) || is_label(d, id) {
            return;
        }
        if d.is_text_layer(id) {
            let mut around = d.up(id);
            let size = around.find_map(|i| px(&d.look(i, "font-size"))).unwrap_or(match d.node(id).tag() {
                "h1" => 32.0,
                "h2" => 24.0,
                "h3" => 19.0,
                _ => 16.0,
            });
            let bold = matches!(d.node(id).tag(), "h4" | "h5" | "h6" | "strong") || matches!(&*d.look(id, "font-weight"), "500" | "600" | "700" | "800" | "900" | "bold");
            // Of two texts of a size, the bold one is the name.
            let size = size + if bold { 0.5 } else { 0.0 };
            // A price and the one struck beside it, or a name and a day, can be parts of one sentence.
            let parts: Vec<(Id, &str)> = d.walk(id).filter(|i| d.node(*i).kind() == kalka_doc::Kind::Text).map(|i| (i, d.node(i).text().trim())).filter(|p| !p.1.is_empty()).collect();
            let kinds: Vec<Option<Kind>> = parts.iter().map(|p| kind_of(p.1, "")).collect();
            if parts.len() > 1 && kinds.iter().all(Option::is_some) {
                return self.all.extend(parts.into_iter().zip(kinds).map(|((id, text), kind)| Slot { id, text: text.into(), kind, record, item, size }));
            }
            let text = d.text_of(id);
            // The clock every drawn phone shows is of the phone, not of what the screen tells.
            let is_of_phone = item.is_none() && matches!(text.trim(), "9:41" | "09:41");
            let kind = kind_of(&text, given(d, id)).filter(|_| !is_of_phone);
            return self.all.push(Slot { id, text: text.trim().into(), kind, record, item, size });
        }
        // The outermost item a text is in says whose it is.
        let mut own: HashMap<Id, usize> = HashMap::new();
        if item.is_none() {
            for (list, g) in lists(d, id, false).into_iter().enumerate() {
                let is_form = |i: &Id| d.walk(*i).any(|c| matches!(d.node(c).tag(), "input" | "textarea" | "select"));
                if g.iter().any(is_form) {
                    continue;
                }
                let head = is_head(d, g[0]) && !g[1..].iter().all(|i| is_head(d, *i));
                if head {
                    own.insert(g[0], usize::MAX);
                }
                for (place, i) in g.into_iter().skip(head as usize).enumerate() {
                    own.insert(i, self.items.len());
                    self.items.push(Item { id: i, place, list: id as usize * 64 + list, in_menu: is_menu(d, i) })
                }
            }
        }
        // A list begins again at the first record: the same person is in each list of a screen, as in life.
        // Words beside a field say what it is for.
        let is_field = d.layers(id).any(|c| matches!(d.node(c).tag(), "input" | "textarea" | "select"));
        for c in d.layers(id).filter(|c| !is_field || !d.is_text_layer(*c)).collect::<Vec<_>>() {
            match own.get(&c) {
                Some(&usize::MAX) => {}
                Some(&i) => {
                    let r = self.records.max(record);
                    self.records = r + 1;
                    self.visit(d, c, r, Some(i))
                }
                None => self.visit(d, c, record, item),
            }
        }
    }
    /// 1, 2, 3 in the items of a list give their order.
    fn leave_order(&mut self) {
        let mut met: HashMap<usize, usize> = HashMap::new();
        let place = |s: &Slot, items: &[Item]| s.item.map(|i| items[i]).filter(|i| s.kind == Some(Kind::Count) && s.text.parse() == Ok(i.place + 1)).map(|i| i.list);
        for s in &self.all {
            if let Some(l) = place(s, &self.items) {
                *met.entry(l).or_default() += 1
            }
        }
        for i in 0..self.all.len() {
            if let Some(l) = place(&self.all[i], &self.items)
                && met[&l] > 1
                && self.items.iter().filter(|i| i.list == l).count() <= met[&l]
            {
                self.all[i].kind = None
            }
        }
    }
    /// The names of items and what is told of them, where nothing says it.
    fn name_roles(&mut self) {
        let mut of: Vec<Vec<usize>> = vec![vec![]; self.items.len()];
        for (i, s) in self.all.iter().enumerate() {
            if let Some(item) = s.item {
                of[item].push(i)
            }
        }
        for (item, of) in of.iter().enumerate() {
            if self.items[item].in_menu {
                for i in of {
                    if self.all[*i].kind.is_some_and(Kind::is_of_items) {
                        self.all[*i].kind = None
                    }
                }
                continue;
            }
            let has = |all: &[Slot], k: Kind| of.iter().any(|i| all[*i].kind == Some(k));
            if !has(&self.all, Kind::Title) {
                let short = |s: &Slot| s.kind.is_none() && (1..7).contains(&words(&s.text));
                let best = of.iter().copied().filter(|i| short(&self.all[*i])).fold(None, |b: Option<usize>, i| if b.is_none_or(|b| self.all[i].size > self.all[b].size) { Some(i) } else { b });
                if let Some(b) = best {
                    let size = self.all[b].size;
                    let is_top = of.iter().all(|i| self.all[*i].size <= size);
                    let others = of.iter().any(|i| self.all[*i].size < size);
                    // Words alone in an item may as well be those of a menu, unless they are several.
                    if is_top && (others || of.len() == 1 && words(&self.all[b].text) > 1) {
                        self.all[b].kind = Some(Kind::Title)
                    }
                }
            }
            for i in of {
                let s = &mut self.all[*i];
                if s.kind.is_none() && words(&s.text) >= 7 {
                    s.kind = Some(Kind::About)
                }
            }
        }
    }
}
