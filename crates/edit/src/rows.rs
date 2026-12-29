// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The lines of a text that are more than lines: items of a list, and paragraphs with a space between them.
//!
//! Such a text holds `<p>`, `<ul>` and `<ol>`; any other holds its words and line breaks alone. To change
//! its lines, they are all put one after the other in the layer, changed, then put back in their lists.
use crate::Editor;
use crate::dress::mend;
use crate::words::{Piece, byte, drop_blanks, drops_blanks, put, read, white_space};
use kalka_doc::{Change, Doc, Id, Kind, NONE, name, px, px_text};
use kalka_style::props::{self, restyle};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum List {
    Bullets,
    Numbers,
}
impl List {
    fn tag(self) -> &'static str {
        if self == List::Numbers { "ol" } else { "ul" }
    }
    /// What stands before the items of a list in `deep` others.
    fn mark(self, deep: usize) -> &'static str {
        match self {
            List::Bullets => ["disc", "circle", "square"][deep % 3],
            List::Numbers => ["decimal", "lower-alpha", "lower-roman"][deep % 3],
        }
    }
}
/// How deep lists go in each other.
const DEEPEST: usize = 5;

/// A paragraph, or an item of a list and how deep it is, from 1.
type Line = Option<(List, usize)>;
#[derive(Clone, Copy, Debug)]
struct Row {
    node: Id,
    line: Line,
}

pub(crate) fn is_row(d: &Doc, id: Id) -> bool {
    matches!(d.node(id).tag(), "p" | "li")
}
fn is_list(d: &Doc, id: Id) -> bool {
    matches!(d.node(id).tag(), "ul" | "ol")
}
/// Its lines are elements.
pub(crate) fn has_rows(d: &Doc, id: Id) -> bool {
    d.children(id).any(|c| is_row(d, c) || is_list(d, c))
}
/// The lines of a text whose lines are elements.
fn rows(d: &Doc, id: Id) -> Vec<Row> {
    let mut out = vec![];
    for node in d.walk(id).skip(1).filter(|n| is_row(d, *n)) {
        let around = || d.up(node).skip(1).take_while(|u| *u != id).filter(|u| is_list(d, *u));
        let list = around().next().map(|l| (if d.node(l).tag() == "ol" { List::Numbers } else { List::Bullets }, around().count()));
        // An item may only hold a deeper list.
        if !d.children(node).any(|c| is_list(d, c)) || d.children(node).any(|c| !is_list(d, c) && !is_blank(d, c)) {
            out.push(Row { node, line: list })
        }
    }
    out
}
fn is_blank(d: &Doc, id: Id) -> bool {
    d.node(id).kind() == Kind::Text && d.node(id).text().trim().is_empty()
}

/// The space under a paragraph, before its first line, and under an item.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Gaps {
    under: f32,
    before: f32,
    item: f32,
}
fn gaps(d: &Doc, id: Id) -> Gaps {
    let own = props::read(d, id);
    // Where the layer does not say it, its first lines do.
    let said = |key: &str, f: &dyn Fn(Id) -> Option<f32>| match own.get(key) {
        Some(v) => props::num_of(Some(v), 0.0),
        None => d.walk(id).skip(1).filter(|i| is_row(d, *i)).find_map(f).unwrap_or(0.0),
    };
    let under = |i: Id| {
        let all: Vec<&str> = d.style(i, "margin").split_whitespace().collect();
        px(if d.style(i, "margin-bottom").is_empty() { all.get(2).or(all.first()).copied()? } else { d.style(i, "margin-bottom") })
    };
    Gaps {
        under: said("paragraphSpacing", &|i| under(i).filter(|_| d.node(i).tag() == "p")),
        before: said("paragraphIndent", &|i| px(d.style(i, "text-indent"))),
        item: said("listSpacing", &|i| under(i).filter(|_| d.node(i).tag() == "li")),
    }
}

/// Puts the lines one after the other in the layer, out of their lists.
fn lift(d: &mut Doc, id: Id) -> Vec<Row> {
    let all = rows(d, id);
    for r in &all {
        d.move_to(r.node, id, NONE);
    }
    let lists: Vec<Id> = all.iter().flat_map(|r| d.children(r.node)).chain(d.children(id)).filter(|c| !is_row(d, *c) && (is_list(d, *c) || d.parent(*c) == Some(id))).collect();
    for l in lists {
        d.remove(l)
    }
    all
}
/// Makes elements of the lines of a text that has only words and line breaks.
fn part_lines(d: &mut Doc, id: Id) -> Vec<Row> {
    if drops_blanks(&white_space(d, id)) {
        drop_blanks(d, id, [0; 2]);
    }
    // What is in a `<p>` or a heading ends where a paragraph starts.
    if d.node(id).tag_name() == name::P {
        if d.look(id, "margin").is_empty() {
            restyle(d, id, &[("margin", "1em 0")])
        }
        d.set_tag(id, "div")
    }
    if d.attr(id, name::KALKA_TYPE) != "text" {
        d.set_attr(id, name::KALKA_TYPE, "text")
    }
    let row = d.create("p");
    let words: Vec<Id> = d.children(id).collect();
    d.insert(row, id, NONE);
    for w in words {
        d.move_to(w, row, NONE);
    }
    let mut all = vec![Row { node: row, line: None }];
    let breaks: Vec<usize> = read(d, id).0.chars().enumerate().filter(|c| c.1 == '\n').map(|c| c.0).collect();
    for at in breaks.into_iter().rev() {
        split(d, id, &mut all, at)
    }
    all
}
/// Has the line go on in another one after the line break at a place, which goes.
fn split(d: &mut Doc, id: Id, all: &mut Vec<Row>, at: usize) {
    let (_, pieces) = read(d, id);
    let Some(p) = pieces.iter().find(|p| p.from <= at && at < p.to && !is_row(d, p.node)) else { return };
    let Some(holder) = d.up(p.node).find(|u| is_row(d, *u)) else { return };
    let Some(i) = all.iter().position(|r| r.node == holder) else { return };
    let chain: Vec<Id> = d.up(p.node).take_while(|u| *u != holder).collect();
    let new = d.create(d.node(holder).tag());
    let next = d.next(holder).unwrap_or(NONE);
    d.insert(new, id, next);
    if !p.is_break {
        let words = d.node(p.node).text().to_string();
        let b = byte(&words, at - p.from);
        let rest = d.create_text(&words[b + 1..]);
        let (up, next) = (d.parent(p.node).unwrap_or(holder), d.next(p.node).unwrap_or(NONE));
        d.insert(rest, up, next);
        d.set_text(p.node, &words[..b])
    }
    // What follows goes, in elements like those it was in.
    let mut into = new;
    for c in chain.iter().rev() {
        while let Some(k) = d.next(*c) {
            d.move_to(k, into, NONE);
        }
        if *c != p.node {
            let like = d.create(d.node(*c).tag());
            for a in d.node(*c).attrs().to_vec().into_iter().filter(|a| a.name != name::KALKA_ID) {
                d.set_attr(like, a.name, &a.value)
            }
            let first = d.children(into).next().unwrap_or(NONE);
            d.insert(like, into, first);
            into = like
        }
    }
    if p.is_break || d.node(p.node).text().is_empty() {
        trim(d, p.node, holder)
    }
    all.insert(i + 1, Row { node: new, line: all[i].line });
    clear(d, new)
}
/// Takes a node out, and those around it that held nothing else.
fn trim(d: &mut Doc, node: Id, holder: Id) {
    let mut gone = node;
    while let Some(up) = d.parent(gone).filter(|u| *u != holder && d.children(*u).count() == 1) {
        gone = up
    }
    d.remove(gone)
}
/// Takes out what holds no words, but line breaks.
fn clear(d: &mut Doc, row: Id) {
    let empty: Vec<Id> = d.walk(row).skip(1).filter(|i| d.children(*i).next().is_none() && d.node(*i).text().is_empty() && d.node(*i).tag_name() != name::BR).collect();
    for e in empty {
        if d.is_inside(e, row) {
            trim(d, e, row)
        }
    }
}

/// Puts the lines in their lists, with the spaces the layer asks for. Without any of these, they are words
/// and line breaks again.
fn lay(d: &mut Doc, id: Id, all: &[Row]) {
    let g = gaps(d, id);
    let has_lists = all.iter().any(|r| r.line.is_some());
    if !has_lists && (all.len() < 2 || g.under == 0.0 && g.before == 0.0) {
        return join_lines(d, id, all);
    }
    // The lists the next item may be of.
    let mut open: Vec<(Id, List)> = vec![];
    for (i, r) in all.iter().enumerate() {
        clear(d, r.node);
        if d.children(r.node).next().is_none() {
            // Nothing would keep it open.
            let line = d.create("br");
            d.remove_attr(line, name::KALKA_ID);
            d.insert(line, r.node, NONE)
        }
        let is_last = all.get(i + 1).is_none_or(|n| r.line.is_some() && n.line.is_none());
        let under = if i + 1 == all.len() { "0".into() } else { format!("0 0 {}", px_text(g.under)) };
        let under = if g.under == 0.0 { "0".into() } else { under };
        let Some((list, deep)) = r.line else {
            open.clear();
            d.set_tag(r.node, "p");
            let before = if g.before == 0.0 { String::new() } else { px_text(g.before) };
            restyle(d, r.node, &[("margin", under), ("margin-bottom", String::new()), ("list-style-type", String::new()), ("text-indent", before)]);
            d.move_to(r.node, id, NONE);
            continue;
        };
        open.truncate(deep);
        if open.len() == deep && open.last().is_some_and(|o| o.1 != list) {
            open.pop();
        }
        while open.len() < deep {
            let ul = d.create(list.tag());
            let within = match open.last() {
                // A deeper list is in the item before it.
                Some((up, _)) => match d.children(*up).last() {
                    Some(item) => item,
                    None => {
                        let item = d.create("li");
                        d.insert(item, *up, NONE);
                        item
                    }
                },
                None => id,
            };
            d.insert(ul, within, NONE);
            // Its space is under its last item in the layer; one in an item stands as far from it as items do.
            let margin = if open.is_empty() || g.item == 0.0 { "0".into() } else { format!("{} 0 0", px_text(g.item)) };
            restyle(d, ul, &[("margin", margin.as_str()), ("padding-inline-start", "1.5em"), ("list-style-type", list.mark(open.len()))]);
            open.push((ul, list))
        }
        d.set_tag(r.node, "li");
        let item = if is_last || g.item == 0.0 { String::new() } else { px_text(g.item) };
        let before = if g.before == 0.0 { "" } else { "0" };
        restyle(d, r.node, &[("margin", String::new()), ("list-style-type", list.mark(deep - 1).into()), ("text-indent", before.into()), ("margin-bottom", item)]);
        let up = open[deep - 1].0;
        d.move_to(r.node, up, NONE);
        if is_last {
            restyle(d, open[0].0, &[("margin", under)])
        }
    }
    mend(d, id)
}
fn join_lines(d: &mut Doc, id: Id, all: &[Row]) {
    let kept = !drops_blanks(&white_space(d, id));
    for (i, r) in all.iter().enumerate() {
        // The one that kept an empty line open.
        let only: Vec<Id> = d.children(r.node).collect();
        if let [one] = only[..] && d.node(one).tag_name() == name::BR {
            d.remove(one)
        }
        if i > 0 {
            let line = if kept { d.create_text("\n") } else { d.create("br") };
            if !kept {
                d.remove_attr(line, name::KALKA_ID)
            }
            d.insert(line, id, r.node)
        }
        for c in d.children(r.node).collect::<Vec<_>>() {
            d.move_to(c, id, r.node);
        }
        d.remove(r.node)
    }
    if d.children(id).next().is_none() {
        let none = d.create_text("");
        d.insert(none, id, NONE)
    }
    mend(d, id)
}

/// Puts words in place of those from `a` to `b`, in a text whose lines are elements. New lines are what the
/// one they start from is.
pub(crate) fn replace(d: &mut Doc, id: Id, a: usize, b: usize, words: &str) {
    let (_, pieces) = read(d, id);
    let row_at = |at: usize| pieces.iter().rfind(|p| is_row(d, p.node) && p.to <= at).map(|p| p.node);
    let same = !words.contains('\n') && row_at(a) == row_at(b);
    let mut all = if same { rows(d, id) } else { lift(d, id) };
    let mut b = b;
    if !same {
        // The lines between are one, with the words of the first.
        for p in pieces.iter().filter(|p: &&Piece| is_row(d, p.node) && a <= p.from && p.from < b).collect::<Vec<_>>() {
            let Some(i) = all.iter().position(|r| r.node == p.node).filter(|i| *i > 0) else { continue };
            let into = all[i - 1].node;
            for r in [into, p.node] {
                keep_open(d, r, false)
            }
            for c in d.children(p.node).collect::<Vec<_>>() {
                d.move_to(c, into, NONE);
            }
            d.remove(p.node);
            all.remove(i);
            b -= 1
        }
    }
    // An empty line has nothing to put words in.
    let (_, pieces) = read(d, id);
    let at = pieces.iter().filter(|p| is_row(d, p.node) && p.to <= a).count();
    if !words.is_empty() && let Some(r) = all.get(at).filter(|r| is_empty(d, r.node)) {
        let node = r.node;
        keep_open(d, node, false);
        if own(d, node).is_empty() {
            let (t, first) = (d.create_text(""), d.children(node).next().unwrap_or(NONE));
            d.insert(t, node, first)
        }
    }
    put(d, id, a, b, words);
    if same {
        for r in &all {
            if own(d, r.node).is_empty() {
                keep_open(d, r.node, true)
            }
        }
        return;
    }
    let breaks: Vec<usize> = words.chars().enumerate().filter(|c| c.1 == '\n').map(|c| a + c.0).collect();
    for at in breaks.into_iter().rev() {
        split(d, id, &mut all, at)
    }
    lay(d, id, &all)
}
/// What an item holds, but the lists in it.
fn own(d: &Doc, row: Id) -> Vec<Id> {
    d.children(row).filter(|c| !is_list(d, *c)).collect()
}
fn is_empty(d: &Doc, row: Id) -> bool {
    match own(d, row)[..] {
        [] => true,
        [one] => d.node(one).tag_name() == name::BR,
        _ => false,
    }
}
/// Puts the line break that keeps an empty line open, or takes it out.
fn keep_open(d: &mut Doc, row: Id, on: bool) {
    if on {
        let (line, first) = (d.create("br"), d.children(row).next().unwrap_or(NONE));
        d.remove_attr(line, name::KALKA_ID);
        d.insert(line, row, first)
    } else if is_empty(d, row) {
        for c in own(d, row) {
            d.remove(c)
        }
    }
}

/// Lays the lines out again where the spaces between them changed, in a step that is still open.
pub(crate) fn tend(d: &mut Doc, changes: &[Change]) {
    let mut all: Vec<Id> = changes.iter().filter_map(|c| if let Change::Attr(id, name::KALKA_PROPS) = *c { Some(id) } else { None }).collect();
    all.sort_unstable();
    all.dedup();
    for id in all {
        if d.page_of(id).is_none() || d.attr(id, name::KALKA_TYPE) != "text" || !d.is_text_layer(id) {
            continue;
        }
        let g = gaps(d, id);
        if has_rows(d, id) {
            let rows = rows(d, id);
            let (first, items) = (rows.first().copied(), rows.windows(2).find(|w| w[0].line.is_some() && w[1].line.is_some()));
            let under = |i: Id, name: &str| px(d.style(i, name).split_whitespace().last().unwrap_or("0")).unwrap_or(0.0);
            let blocks: Vec<Id> = d.children(id).filter(|c| is_row(d, *c) || is_list(d, *c)).collect();
            let as_said = (blocks.len() < 2 || under(blocks[0], "margin") == g.under)
                && first.is_none_or(|r| r.line.is_some() || under(r.node, "text-indent") == g.before)
                && items.is_none_or(|w| under(w[0].node, "margin-bottom") == g.item);
            if !as_said {
                let all = lift(d, id);
                lay(d, id, &all)
            }
        } else if (g.under != 0.0 || g.before != 0.0) && read(d, id).0.contains('\n') {
            let all = part_lines(d, id);
            lay(d, id, &all)
        }
    }
}

impl Editor {
    /// The lines chosen, or all those of a text.
    fn rows_in(&self, id: Id) -> std::ops::RangeInclusive<usize> {
        let words = read(&self.doc, id).0;
        let line = |at: usize| words.chars().take(at).filter(|c| *c == '\n').count();
        if self.typing() == Some(id) {
            let (a, b) = self.chosen();
            line(a)..=line(b)
        } else {
            0..=line(usize::MAX)
        }
    }
    /// All the lines chosen are items of such a list.
    pub fn is_list(&self, list: List) -> bool {
        let texts = self.texts();
        !texts.is_empty()
            && texts.iter().all(|t| {
                let (all, lines) = (rows(&self.doc, *t), self.rows_in(*t));
                has_rows(&self.doc, *t) && all.get(lines).is_some_and(|l| l.iter().all(|r| r.line.is_some_and(|l| l.0 == list)))
            })
    }
    /// Makes items of the lines chosen, or paragraphs again if they all are.
    pub fn flip_list(&mut self, list: List) {
        let off = self.is_list(list);
        self.change_lines(if list == List::Numbers { "Numbered list" } else { "Bulleted list" }, &|l| if off { None } else { Some((list, l.map_or(1, |l| l.1))) });
    }
    /// Puts the items chosen one list deeper, or one less, out of it at last. False when there is no item.
    pub fn nest_items(&mut self, deeper: bool) -> bool {
        let Some(t) = self.typing().filter(|t| has_rows(&self.doc, *t)) else { return false };
        let (all, lines) = (rows(&self.doc, t), self.rows_in(t));
        if !all.get(lines).is_some_and(|l| l.iter().any(|r| r.line.is_some())) {
            return false;
        }
        self.change_lines("Indent", &|l| match l {
            Some((list, deep)) if deeper => Some((list, (deep + 1).min(DEEPEST))),
            Some((list, deep)) if deep > 1 => Some((list, deep - 1)),
            _ => None,
        });
        true
    }
    /// The caret is alone at the start of an item, which may be empty.
    pub(crate) fn starts_item(&self, empty: bool) -> bool {
        let Some(t) = self.typing().filter(|t| has_rows(&self.doc, *t)) else { return false };
        let ((a, b), all) = (self.chosen(), rows(&self.doc, t));
        let words: Vec<char> = read(&self.doc, t).0.chars().collect();
        let starts = a == b && (a == 0 || words.get(a - 1) == Some(&'\n'));
        starts && all.get(*self.rows_in(t).start()).is_some_and(|r| r.line.is_some() && (!empty || is_empty(&self.doc, r.node)))
    }
    fn change_lines(&mut self, label: &str, to: &dyn Fn(Line) -> Line) {
        // A path is one line.
        let texts: Vec<Id> = self.texts().into_iter().filter(|t| self.doc.text_path(*t).is_none()).collect();
        if texts.is_empty() {
            return;
        }
        if self.typing().is_some() {
            // The places are those of the words that show.
            self.keep_blanks(label)
        }
        self.doc.commit();
        self.doc.begin(label);
        for t in texts {
            let lines = self.rows_in(t);
            let mut all = if has_rows(&self.doc, t) { lift(&mut self.doc, t) } else { part_lines(&mut self.doc, t) };
            for r in all.iter_mut().skip(*lines.start()).take(lines.count()) {
                r.line = to(r.line)
            }
            lay(&mut self.doc, t, &all)
        }
        self.doc.commit()
    }
}
